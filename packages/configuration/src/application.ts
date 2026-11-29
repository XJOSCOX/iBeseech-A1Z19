import { z } from 'zod';
import {
  type ApplicationEnvironment,
  type ClientConfiguration,
} from './client.js';
import { decimalInteger, type EnvironmentReader } from './validation.js';

const environmentSchema = z.enum([
  'local',
  'development',
  'staging',
  'production',
]);
const portSchema = decimalInteger.pipe(z.int().min(1).max(65535));
const renderReservedPorts = new Set([18012, 18013, 19099]);
const logLevelSchema = z.enum([
  'trace',
  'debug',
  'info',
  'warn',
  'error',
  'fatal',
  'silent',
]);

export interface ApplicationConfiguration extends ClientConfiguration {
  readonly port: number;
  readonly listenerHost: '127.0.0.1' | '0.0.0.0';
  readonly logLevel: z.infer<typeof logLevelSchema>;
}

export function isRestrictedDevelopment(
  environment: ApplicationEnvironment,
): boolean {
  return environment === 'local' || environment === 'development';
}

export function readApplication(
  reader: EnvironmentReader,
): ApplicationConfiguration | undefined {
  const required = { required: true, severity: 'fatal' } as const;
  const name = reader.read('APP_NAME', z.literal('iBeseech'), required);
  const environment = reader.read('APP_ENV', environmentSchema, required);
  const port = reader.read('PORT', portSchema, required);
  const logLevel = reader.read('LOG_LEVEL', logLevelSchema, {
    severity: 'fatal',
    defaultValue: 'info',
  });
  const hosted = reader.read(
    'HOSTED_LISTENER_ENABLED',
    z.enum(['true', 'false']),
    {
      severity: 'fatal',
      defaultValue: 'false',
    },
  );
  if (hosted === 'true') {
    const render = reader.read('RENDER', z.literal('true'), required);
    if (environment !== 'development') {
      reader.addIssue('HOSTED_LISTENER_ENABLED', 'protected', 'fatal');
    }
    if (render === undefined) return undefined;
    if (port !== undefined && renderReservedPorts.has(port)) {
      reader.addIssue('PORT', 'protected', 'fatal');
    }
  }

  if (
    name === undefined ||
    environment === undefined ||
    port === undefined ||
    logLevel === undefined
  ) {
    return undefined;
  }
  return {
    name,
    environment,
    port,
    logLevel,
    listenerHost: hosted === 'true' ? '0.0.0.0' : '127.0.0.1',
  };
}
