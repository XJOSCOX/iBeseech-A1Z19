import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import {
  RuntimeDatabaseError,
  type DatabaseConnection,
} from '@ibeseech/database';
import type { BackendLogger } from '../common/logging/backend-logger.js';

export type DatabaseConnector = () => Promise<DatabaseConnection>;

export class ApiDatabaseStartupError extends Error {
  constructor(readonly category: RuntimeDatabaseError['category'] | 'timeout') {
    super(`API database startup failed (${category}).`);
  }
}

export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private initialization?: Promise<void>;
  private shutdown?: Promise<void>;
  private connection?: DatabaseConnection;

  constructor(
    private readonly connect: DatabaseConnector,
    private readonly startupTimeoutMs = 20_000,
    private readonly logger?: BackendLogger,
  ) {}

  onModuleInit(): Promise<void> {
    if (this.shutdown)
      return Promise.reject(new ApiDatabaseStartupError('connection'));
    return (this.initialization ??= this.initialize());
  }

  get client(): DatabaseConnection['client'] {
    if (!this.connection || this.shutdown) {
      throw new Error('API database client is unavailable.');
    }
    return this.connection.client;
  }

  onApplicationShutdown(): Promise<void> {
    return (this.shutdown ??= this.close());
  }

  private async initialize(): Promise<void> {
    this.logger?.lifecycle('database.initialization.started');
    const pending = Promise.resolve().then(this.connect);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failure: ApiDatabaseStartupError;
    try {
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new ApiDatabaseStartupError('timeout')),
          this.startupTimeoutMs,
        );
      });
      this.connection = await Promise.race([pending, deadline]);
      this.logger?.lifecycle('database.connection.established');
      return;
    } catch (error) {
      // A late handle after a timeout still belongs to this service.
      void pending.then((late) => this.release(late)).catch(() => undefined);
      failure =
        error instanceof ApiDatabaseStartupError
          ? error
          : new ApiDatabaseStartupError(
              error instanceof RuntimeDatabaseError
                ? error.category
                : 'connection',
            );
    } finally {
      clearTimeout(timer);
    }
    this.logger?.lifecycle('database.connection.failed', failure.category);
    throw failure;
  }

  private async close(): Promise<void> {
    await this.initialization?.catch(() => undefined);
    const connection = this.connection;
    this.connection = undefined;
    if (connection) await this.release(connection);
  }

  private async release(connection: DatabaseConnection): Promise<void> {
    try {
      await connection.close();
      this.logger?.lifecycle('database.cleanup.completed');
    } catch {
      this.logger?.lifecycle('database.cleanup.failed');
      throw new Error('API database shutdown failed.');
    }
  }
}
