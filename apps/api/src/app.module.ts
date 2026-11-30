import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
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
import { HealthModule } from './health/health.module.js';
import {
  AuthController,
  AUTHENTICATION,
  type IsolatedAuthenticationOptions,
} from './auth/auth-controller.js';

import { authConfiguration } from './auth/auth-policy.js';
import { createRuntimeAuthentication } from './auth/runtime-authentication.js';
import {
  createIngressDiagnostics,
  INGRESS_DIAGNOSTICS,
  IngressDiagnosticsController,
} from './auth/ingress-diagnostics.js';

@Module({})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class AppModule {
  static configure(
    configuration: ApiConfiguration,
    connect: DatabaseConnector,
    logger?: BackendLogger,
    authentication?: IsolatedAuthenticationOptions,
    runtimeInput: EnvironmentInput = {},
  ): DynamicModule {
    const isolated =
      (configuration.environment === 'local' ||
        configuration.environment === 'development') &&
      configuration.listenerHost === '127.0.0.1' &&
      authentication?.configuration.APP_ENV === configuration.environment
        ? authentication
        : undefined;
    const database = DatabaseModule.configure(connect, logger);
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
        ...(ingressDiagnostics ? [IngressDiagnosticsController] : []),
      ],
      providers: [
        ...(ingressDiagnostics
          ? [{ provide: INGRESS_DIAGNOSTICS, useValue: ingressDiagnostics }]
          : []),
        { provide: API_CONFIGURATION, useValue: configuration },
        {
          provide: AUTHENTICATION,
          inject: [DatabaseService],
          useFactory: (service: DatabaseService) =>
            isolated
              ? {
                  policy: authConfiguration(isolated.configuration),
                  sessions: isolated.sessions,
                  registration: isolated.registration,
                }
              : createRuntimeAuthentication(
                  configuration,
                  runtimeInput,
                  () => service.client,
                  undefined,
                  logger,
                ),
        },
      ],
      exports: [API_CONFIGURATION],
    };
  }
}
