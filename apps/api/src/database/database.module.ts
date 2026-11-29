import { Module, type DynamicModule } from '@nestjs/common';
import { DatabaseService, type DatabaseConnector } from './database.service.js';

@Module({})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class DatabaseModule {
  static configure(connect: DatabaseConnector): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        {
          provide: DatabaseService,
          useFactory: () => new DatabaseService(connect),
        },
      ],
      exports: [DatabaseService],
    };
  }
}
