import {
  parseServerConfiguration,
  readPerformanceCapture,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  AUTHENTICATION,
  type AuthenticationOptions,
  type IsolatedAuthenticationOptions,
} from './auth/auth-controller.js';
import { RealtimeGateway } from './realtime/gateway.js';
import { RealtimeStore } from './realtime/store.js';
import {
  DEVICE_LOCATION_RETENTION,
  type DeviceLocationRetention,
} from './auth/onboarding-drafts.js';
import { AppModule } from './app.module.js';
import { BackendPerformanceCapture } from './common/logging/performance-capture.js';
import { versionPayload } from './version.js';
import { FoundationAdapter } from './common/errors/foundation-adapter.js';
import { HttpErrorFilter } from './common/errors/http-error-handler.js';
import type { BackendLogger } from './common/logging/backend-logger.js';
import {
  API_CONFIGURATION,
  type ApiConfiguration,
} from './config/api-configuration.js';
import {
  ApiDatabaseStartupError,
  DatabaseService,
  type DatabaseConnector,
} from './database/database.service.js';
import {
  OPERATIONAL_RETENTION,
  type OperationalRetention,
} from './common/operational-retention.js';
import { PROFILE_MEDIA, type ProfileMedia } from './media/profile-media.js';

const realtime = new WeakMap<NestFastifyApplication, RealtimeGateway>();

export async function closeApiApplication(app: NestFastifyApplication) {
  const location = app.get<DeviceLocationRetention>(DEVICE_LOCATION_RETENTION);
  const retention = app.get<OperationalRetention>(OPERATIONAL_RETENTION);
  const media = app.get<ProfileMedia | null>(PROFILE_MEDIA);
  try {
    await realtime.get(app)?.close();
    await app.close();
  } finally {
    // Nest disposes modules sequentially. Waiting in a worker's final hook
    // could prevent the database module from disconnecting its pending query.
    await Promise.allSettled([
      location.waitForPendingMaintenance(),
      retention.waitForPendingMaintenance(),
      media?.waitForPendingMaintenance(),
    ]);
  }
}

export async function createApiApplication(
  configuration: ApiConfiguration,
  connect: DatabaseConnector,
  logger?: BackendLogger,
  authentication?: IsolatedAuthenticationOptions,
  runtimeInput?: EnvironmentInput,
): Promise<NestFastifyApplication> {
  logger?.lifecycle('http.initialization.started');
  const parsed = runtimeInput && parseServerConfiguration(runtimeInput);
  const captureOptions =
    configuration.environment === 'development' &&
    runtimeInput &&
    readPerformanceCapture(runtimeInput);
  const capture =
    captureOptions &&
    logger &&
    new BackendPerformanceCapture(
      captureOptions,
      versionPayload(configuration, runtimeInput ?? {}),
      logger,
    );
  const adapter = new FoundationAdapter(
    logger,
    configuration.listenerHost === '0.0.0.0',
    configuration.httpResources,
    parsed?.status === 'ready' && parsed.authentication.passwordSigninAvailable
      ? parsed.authDeadlines
      : undefined,
    capture || undefined,
  );
  let app: NestFastifyApplication | undefined;
  let failure: Error;
  try {
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule.configure(
        configuration,
        connect,
        logger,
        authentication,
        runtimeInput,
        () => adapter.beginShutdown(),
      ),
      adapter,
      { logger: false, abortOnError: false, rawBody: true },
    );
    app.useGlobalFilters(new HttpErrorFilter());
    await app.init();
    if (parsed?.status === 'ready' && parsed.realtime.enabled) {
      const auth = app.get<AuthenticationOptions>(AUTHENTICATION);
      if (auth.sessions) {
        realtime.set(
          app,
          new RealtimeGateway(
            app.getHttpServer(),
            auth,
            new RealtimeStore(
              app.get(DatabaseService),
              configuration.environment,
            ),
            parsed.realtime.limit,
            configuration.listenerHost === '0.0.0.0',
            undefined,
            logger,
            capture || undefined,
          ),
        );
      }
    }
    return app;
  } catch (error) {
    if (app) {
      try {
        await app.close();
      } catch {
        await adapter.close().catch(() => undefined);
        await app
          .get(DatabaseService, { strict: false })
          .onApplicationShutdown()
          .catch(() => undefined);
      }
    } else {
      await adapter.close().catch(() => undefined);
    }
    failure =
      error instanceof ApiDatabaseStartupError
        ? error
        : new Error('API application initialization failed.');
  }
  throw failure;
}

export class ApiListenerError extends Error {
  constructor() {
    super('API listener could not start.');
  }
}

export async function startApi(
  configuration: ApiConfiguration,
  connect: DatabaseConnector,
  logger?: BackendLogger,
  runtimeInput?: EnvironmentInput,
): Promise<NestFastifyApplication> {
  const app = await createApiApplication(
    configuration,
    connect,
    logger,
    undefined,
    runtimeInput,
  );
  try {
    const { port, listenerHost } = app.get<ApiConfiguration>(API_CONFIGURATION);
    await app.listen({ port, host: listenerHost });
    return app;
  } catch {
    logger?.lifecycle('http.listener.failed');
    await closeApiApplication(app).catch(() => undefined);
    throw new ApiListenerError();
  }
}
