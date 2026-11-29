import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import {
  API_CONFIGURATION,
  type ApiConfiguration,
} from './config/api-configuration.js';
import { DatabaseModule } from './database/database.module.js';
import type { DatabaseConnector } from './database/database.service.js';

@Module({})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class AppModule {
  static configure(
    configuration: ApiConfiguration,
    connect: DatabaseConnector,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [DatabaseModule.configure(connect)],
      providers: [{ provide: API_CONFIGURATION, useValue: configuration }],
      exports: [API_CONFIGURATION],
    };
  }
}
