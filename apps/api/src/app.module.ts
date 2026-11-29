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

@Module({})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class AppModule {
  static configure(
    configuration: ApiConfiguration,
    connect: DatabaseConnector,
    logger?: BackendLogger,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        HealthModule.configure(DatabaseModule.configure(connect, logger)),
      ],
      providers: [{ provide: API_CONFIGURATION, useValue: configuration }],
      exports: [API_CONFIGURATION],
    };
  }
}
