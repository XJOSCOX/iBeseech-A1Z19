import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { FoundationAdapter } from './common/errors/foundation-adapter.js';
import { HttpErrorFilter } from './common/errors/http-error-handler.js';
import {
  API_CONFIGURATION,
  type ApiConfiguration,
} from './config/api-configuration.js';
import {
  ApiDatabaseStartupError,
  DatabaseService,
  type DatabaseConnector,
} from './database/database.service.js';

export async function createApiApplication(
  configuration: ApiConfiguration,
  connect: DatabaseConnector,
): Promise<NestFastifyApplication> {
  const adapter = new FoundationAdapter();
  let app: NestFastifyApplication | undefined;
  let failure: Error;
  try {
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule.configure(configuration, connect),
      adapter,
      { logger: false, abortOnError: false },
    );
    app.useGlobalFilters(new HttpErrorFilter());
    await app.init();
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

export async function startApi(
  configuration: ApiConfiguration,
  connect: DatabaseConnector,
): Promise<NestFastifyApplication> {
  const app = await createApiApplication(configuration, connect);
  try {
    const { port } = app.get<ApiConfiguration>(API_CONFIGURATION);
    // Hosted network binding is enabled only by a later authorized task.
    await app.listen({ port, host: '127.0.0.1' });
    return app;
  } catch {
    await app.close().catch(() => undefined);
    throw new Error('API loopback listener could not start.');
  }
}
