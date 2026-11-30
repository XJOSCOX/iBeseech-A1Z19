import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import type { BackendLogger } from './common/logging/backend-logger.js';
import {
  API_CONFIGURATION,
  type ApiConfiguration,
} from './config/api-configuration.js';
import { DatabaseModule } from './database/database.module.js';
import type { DatabaseConnector } from './database/database.service.js';
import { HealthModule } from './health/health.module.js';
import {
  AuthController,
  ISOLATED_AUTH,
  type IsolatedAuthenticationOptions,
} from './auth/auth-controller.js';

@Module({})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class AppModule {
  static configure(
    configuration: ApiConfiguration,
    connect: DatabaseConnector,
    logger?: BackendLogger,
    authentication?: IsolatedAuthenticationOptions,
  ): DynamicModule {
    const isolated =
      (configuration.environment === 'local' ||
        configuration.environment === 'development') &&
      configuration.listenerHost === '127.0.0.1' &&
      authentication?.configuration.APP_ENV === configuration.environment
        ? authentication
        : undefined;
    return {
      module: AppModule,
      imports: [
        HealthModule.configure(DatabaseModule.configure(connect, logger)),
      ],
      controllers: isolated ? [AuthController] : [],
      providers: [
        { provide: API_CONFIGURATION, useValue: configuration },
        ...(isolated ? [{ provide: ISOLATED_AUTH, useValue: isolated }] : []),
      ],
      exports: [API_CONFIGURATION],
    };
  }
}
