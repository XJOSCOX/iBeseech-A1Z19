import process from 'node:process';
import { getCACertificates } from 'node:tls';
import { openDevelopmentRuntime } from '@ibeseech/database';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import {
  ApiListenerError,
  closeApiApplication,
  startApi,
} from './bootstrap.js';
import { BackendLogger } from './common/logging/backend-logger.js';
import {
  readApiConfiguration,
  type ApiConfiguration,
} from './config/api-configuration.js';
import {
  ApiDatabaseStartupError,
  type DatabaseConnector,
} from './database/database.service.js';
import { HealthService } from './health/health.service.js';
import type { FoundationAdapter } from './common/errors/foundation-adapter.js';

export async function runApiProcess(
  input: EnvironmentInput,
  connect: DatabaseConnector = () => openDevelopmentRuntime(input),
): Promise<void> {
  let configuration: ApiConfiguration;
  try {
    configuration = readApiConfiguration(input);
  } catch {
    reportApiConfigurationFailure();
    return;
  }
  const logger = new BackendLogger(configuration);
  logger.lifecycle('application.configuration.validated');
  if (
    configuration.listenerHost === '0.0.0.0' &&
    !getCACertificates('extra').length
  ) {
    logger.lifecycle('database.certificate_trust.missing');
    process.exitCode = 1;
    return;
  }
  logger.lifecycle('application.started');
  let app: Awaited<ReturnType<typeof startApi>>;
  try {
    app = await startApi(configuration, connect, logger, input);
  } catch (error) {
    if (!(
      error instanceof ApiDatabaseStartupError ||
      error instanceof ApiListenerError
    )) {
      logger.lifecycle('application.startup.failed');
    }
    process.exitCode = 1;
    return;
  }
  const health = app.get(HealthService);
  const adapter = app.getHttpAdapter() as FoundationAdapter;
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    health.beginShutdown();
    adapter.beginShutdown();
    logger.lifecycle('application.shutdown.started');
    // Use the existing connection budget, including the protected auth window.
    // At the deadline terminate the owned process rather than serving with
    // partially closed dependencies. Unacknowledged work remains retryable.
    const deadline = setTimeout(() => {
      logger.lifecycle('application.shutdown.deadline_exceeded');
      process.exit(1);
    }, adapter.connectionTimeoutMs);
    void closeApiApplication(app)
      .then(() => {
        clearTimeout(deadline);
        logger.lifecycle('application.shutdown.completed');
      })
      .catch(() => {
        logger.lifecycle('application.shutdown.failed');
        process.exitCode = 1;
        // Allow normal exit, but keep the deadline armed if a dependency
        // rejected disposal and still owns a live handle.
        deadline.unref();
      })
      .finally(() => {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
      });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  logger.lifecycle('http.listener.started');
}

export function reportApiConfigurationFailure(): void {
  new BackendLogger().lifecycle('application.configuration.failed');
  process.exitCode = 1;
}

export function reportApiStartupFailure(): void {
  new BackendLogger().lifecycle('application.startup.failed');
  process.exitCode = 1;
}
