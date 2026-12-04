import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import {
  parseServerConfiguration,
  readStaffCapacity,
  readStaffRegistration,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';
import type { BackendLogger } from './common/logging/backend-logger.js';
import {
  API_CONFIGURATION,
  type ApiConfiguration,
} from './config/api-configuration.js';
import { DatabaseModule } from './database/database.module.js';
import {
  DatabaseService,
  type DatabaseConnector,
} from './database/database.service.js';
import {
  OPERATIONAL_RETENTION,
  OperationalRetention,
} from './common/operational-retention.js';
import { HealthModule } from './health/health.module.js';
import { VERSION, VersionController, versionPayload } from './version.js';
import {
  DEVICE_LOCATION_RETENTION,
  DeviceLocationRetention,
  OnboardingDrafts,
} from './auth/onboarding-drafts.js';
import {
  AuthController,
  AUTHENTICATION,
  type IsolatedAuthenticationOptions,
} from './auth/auth-controller.js';

import { authConfiguration } from './auth/auth-policy.js';
import { createRuntimeAuthentication } from './auth/runtime-authentication.js';
import { HttpSupabaseTransport } from './auth/http-supabase-transport.js';
import { PROFILE_MEDIA, ProfileMedia } from './media/profile-media.js';
import { S3MediaStorage } from './media/s3-media-storage.js';
import { StaffGateway } from '@ibeseech/database/staff';
import {
  HostedStaffApi,
  STAFF_API,
  StaffController,
} from './staff/staff-controller.js';
import {
  createIngressDiagnostics,
  INGRESS_DIAGNOSTICS,
  IngressDiagnosticsController,
} from './auth/ingress-diagnostics.js';

const HTTP_SHUTDOWN_ADMISSION = Symbol('HTTP_SHUTDOWN_ADMISSION');

@Module({})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class AppModule {
  static configure(
    configuration: ApiConfiguration,
    connect: DatabaseConnector,
    logger?: BackendLogger,
    authentication?: IsolatedAuthenticationOptions,
    runtimeInput: EnvironmentInput = {},
    stopAcceptingRequests?: () => void,
  ): DynamicModule {
    const isolated =
      (configuration.environment === 'local' ||
        configuration.environment === 'development') &&
      configuration.listenerHost === '127.0.0.1' &&
      authentication?.configuration.APP_ENV === configuration.environment
        ? authentication
        : undefined;
    const database = DatabaseModule.configure(connect, logger);
    const parsed = parseServerConfiguration(runtimeInput);
    const staff =
      configuration.environment === 'development' &&
      parsed.status === 'ready' &&
      !parsed.availability.emergencyWritesOff &&
      !parsed.availability.emergencyAdminOff
        ? parsed.readStaffGateway()
        : undefined;
    let hostedStaff: HostedStaffApi | undefined;
    if (staff?.signingKeys && staff.origin && parsed.status === 'ready') {
      try {
        const provider = parsed.readSupabasePublishable();
        const server = parsed.readSupabaseServer();
        const memberOrigin =
          provider.status === 'configured'
            ? new URL(provider.value.url).origin
            : undefined;
        const memberEmail =
          provider.status === 'configured' &&
          server.status === 'configured' &&
          memberOrigin &&
          /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(memberOrigin)
            ? new HttpSupabaseTransport({
                origin: memberOrigin,
                publishableKey: provider.value.publishableKey,
                secretKey: server.value.secretKey,
                allowLoopback: false,
              })
            : undefined;
        hostedStaff = new HostedStaffApi(
          new StaffGateway({
            ...staff,
            environment: 'development',
            databaseRuntimeDeadlines: parsed.databaseRuntimeDeadlines,
            staffRegistration: readStaffRegistration(runtimeInput),
            staffCapacity: readStaffCapacity(runtimeInput),
            memberEmail:
              memberEmail && memberOrigin
                ? {
                    issuer: memberOrigin + '/auth/v1',
                    lookup: (subject) =>
                      memberEmail.readVerifiedEmail(
                        subject,
                        AbortSignal.timeout(2000),
                      ),
                  }
                : undefined,
            registration: {
              maximum: parsed.registration.environmentMaximum,
              available: parsed.registration.publicRegistrationAvailable,
            },
          }),
          staff.signingKeys,
          staff.origin,
        );
      } catch {
        // A rejected staff database target leaves the separate member API available.
      }
    }
    const mediaOptions =
      parsed.status === 'ready' &&
      !parsed.availability.emergencyWritesOff &&
      parsed.application.environment === configuration.environment
        ? parsed.readProfileMedia?.()
        : undefined;
    const ingressDiagnostics =
      configuration.environment === 'development' &&
      configuration.listenerHost === '0.0.0.0'
        ? createIngressDiagnostics(runtimeInput)
        : undefined;
    return {
      module: AppModule,
      imports: [database, HealthModule.configure(database)],
      controllers: [
        AuthController,
        VersionController,
        ...(hostedStaff ? [StaffController] : []),
        ...(ingressDiagnostics ? [IngressDiagnosticsController] : []),
      ],
      providers: [
        ...(stopAcceptingRequests
          ? [
              {
                provide: HTTP_SHUTDOWN_ADMISSION,
                useValue: { onModuleDestroy: stopAcceptingRequests },
              },
            ]
          : []),
        ...(hostedStaff ? [{ provide: STAFF_API, useValue: hostedStaff }] : []),
        {
          provide: DEVICE_LOCATION_RETENTION,
          inject: [DatabaseService],
          useFactory: (service: DatabaseService) =>
            new DeviceLocationRetention(
              () => service.client,
              logger,
              configuration.httpResources.HTTP_HANDLER_TIMEOUT_MS,
            ),
        },
        {
          provide: OPERATIONAL_RETENTION,
          inject: [DatabaseService],
          useFactory: (service: DatabaseService) =>
            new OperationalRetention(
              () => service.client,
              logger,
              configuration.httpResources.HTTP_HANDLER_TIMEOUT_MS,
            ),
        },
        ...(ingressDiagnostics
          ? [{ provide: INGRESS_DIAGNOSTICS, useValue: ingressDiagnostics }]
          : []),
        { provide: API_CONFIGURATION, useValue: configuration },
        {
          provide: VERSION,
          useValue: versionPayload(configuration, runtimeInput),
        },
        {
          provide: PROFILE_MEDIA,
          inject: [DatabaseService],
          useFactory: (service: DatabaseService) =>
            mediaOptions
              ? new ProfileMedia(
                  () => service.client,
                  new S3MediaStorage(mediaOptions),
                  parsed.status === 'ready'
                    ? parsed.locationCatalog
                    : undefined,
                  logger,
                  configuration.httpResources.HTTP_HANDLER_TIMEOUT_MS,
                )
              : null,
        },
        {
          provide: AUTHENTICATION,
          inject: [DatabaseService, PROFILE_MEDIA],
          useFactory: (
            service: DatabaseService,
            profileMedia: ProfileMedia | null,
          ) =>
            Object.assign(
              isolated
                ? {
                    policy: authConfiguration(isolated.configuration),
                    sessions: isolated.sessions,
                    registration: isolated.registration,
                    onboarding: new OnboardingDrafts(
                      () => service.client,
                      parsed.status === 'ready'
                        ? parsed.locationCatalog
                        : undefined,
                    ),
                  }
                : createRuntimeAuthentication(
                    configuration,
                    runtimeInput,
                    () => service.client,
                    undefined,
                    logger,
                  ),
              { profileMedia: profileMedia ?? undefined },
            ),
        },
      ],
      exports: [API_CONFIGURATION],
    };
  }
}
