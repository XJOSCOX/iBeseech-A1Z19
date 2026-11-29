import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import {
  RuntimeDatabaseError,
  type DatabaseConnection,
} from '@ibeseech/database';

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
      return;
    } catch (error) {
      // A late handle after a timeout still belongs to this service.
      void pending.then((late) => late.close()).catch(() => undefined);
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
    throw failure;
  }

  private async close(): Promise<void> {
    await this.initialization?.catch(() => undefined);
    const connection = this.connection;
    this.connection = undefined;
    try {
      await connection?.close();
    } catch {
      throw new Error('API database shutdown failed.');
    }
  }
}
