import console from 'node:console';
import process from 'node:process';
import { openDevelopmentRuntime } from '@ibeseech/database';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import { startApi } from './bootstrap.js';
import { readApiConfiguration } from './config/api-configuration.js';
import {
  ApiDatabaseStartupError,
  type DatabaseConnector,
} from './database/database.service.js';

export async function runApiProcess(
  input: EnvironmentInput,
  connect: DatabaseConnector = () => openDevelopmentRuntime(input),
): Promise<void> {
  const configuration = readApiConfiguration(input);
  const app = await startApi(configuration, connect);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void app
      .close()
      .catch(() => {
        console.error('API shutdown failed.');
        process.exitCode = 1;
      })
      .finally(() => {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
      });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  if (['trace', 'debug', 'info'].includes(configuration.logLevel)) {
    console.info('API foundation listening on loopback.');
  }
}

export function reportApiStartupFailure(error: unknown): void {
  console.error(
    error instanceof ApiDatabaseStartupError
      ? error.message
      : 'API startup failed. Check application configuration and the loopback port.',
  );
  process.exitCode = 1;
}
