import console from 'node:console';
import process from 'node:process';
import { startApi } from './bootstrap.js';
import {
  loadApiEnvironment,
  readApiConfiguration,
} from './config/api-configuration.js';

async function main(): Promise<void> {
  const configuration = readApiConfiguration(loadApiEnvironment(process.env));
  const app = await startApi(configuration);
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

void main().catch(() => {
  console.error(
    'API startup failed. Check application configuration and the loopback port.',
  );
  process.exitCode = 1;
});
