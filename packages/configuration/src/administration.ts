import { z } from 'zod';
import {
  type ConfigurationAccess,
  decimalInteger,
  type EnvironmentReader,
} from './validation.js';

const ceilings = {
  accessTokenTtlSeconds: 300,
  sessionIdleTimeoutSeconds: 900,
  sessionMaxDurationSeconds: 28800,
} as const;

const reservedPrefixes = new Set([
  'api',
  '_next',
  'assets',
  'auth',
  'favicon',
  'health',
  'help',
  'legal',
  'media',
  'public',
  'static',
  'status',
]);

const privatePath = z.string().refine((value) => {
  if (!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*(?![\s\S])/.test(value))
    return false;
  const segment = value.split('/')[1];
  return segment !== undefined && !reservedPrefixes.has(segment.toLowerCase());
});

export function readAdministration(reader: EnvironmentReader) {
  reader.permittedFlag('ADMIN_GATEWAY_ENABLED', false);

  const readSeconds = (variable: string, ceiling: number) =>
    reader.read(variable, decimalInteger.pipe(z.int().min(1).max(ceiling)), {
      defaultValue: ceiling,
    });

  const accessTokenTtlSeconds = readSeconds(
    'ADMIN_ACCESS_TOKEN_TTL_SECONDS',
    ceilings.accessTokenTtlSeconds,
  );
  const sessionIdleTimeoutSeconds = readSeconds(
    'ADMIN_SESSION_IDLE_TIMEOUT_SECONDS',
    ceilings.sessionIdleTimeoutSeconds,
  );
  const sessionMaxDurationSeconds = readSeconds(
    'ADMIN_SESSION_MAX_DURATION_SECONDS',
    ceilings.sessionMaxDurationSeconds,
  );
  const path = reader.read('ADMIN_GATEWAY_PATH', privatePath, {
    emptyIsMissing: true,
  });

  const consistent =
    accessTokenTtlSeconds !== undefined &&
    sessionIdleTimeoutSeconds !== undefined &&
    sessionMaxDurationSeconds !== undefined &&
    sessionIdleTimeoutSeconds <= sessionMaxDurationSeconds;

  if (
    sessionIdleTimeoutSeconds !== undefined &&
    sessionMaxDurationSeconds !== undefined &&
    sessionIdleTimeoutSeconds > sessionMaxDurationSeconds
  ) {
    reader.addIssue('ADMIN_SESSION_IDLE_TIMEOUT_SECONDS', 'invalid');
  }

  return {
    availability: {
      gatewayAvailable: false as const,
      sessionLimits: consistent
        ? {
            accessTokenTtlSeconds,
            sessionIdleTimeoutSeconds,
            sessionMaxDurationSeconds,
          }
        : undefined,
    },
    privatePath(): ConfigurationAccess<string> {
      return path === undefined
        ? {
            status: 'unavailable',
            issues: [reader.unavailable('ADMIN_GATEWAY_PATH')],
          }
        : { status: 'configured', value: path };
    },
  };
}
