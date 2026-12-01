import { z } from 'zod';
import { runtimeKey } from './auth-runtime.js';
import {
  type ConfigurationAccess,
  decimalInteger,
  parsedUrl,
  type EnvironmentReader,
} from './validation.js';

const ceilings = {
  accessTokenTtlSeconds: 300,
  sessionIdleTimeoutSeconds: 900,
  sessionMaxDurationSeconds: 28800,
} as const;

export const staffApiPath = '/internal/staff/v1';
export const staffGatewayVariables = [
  'ADMIN_GATEWAY_ENABLED',
  'ADMIN_GATEWAY_PATH',
  'ADMIN_STAFF_DATABASE_URL',
  'ADMIN_STAFF_CRYPTO_KEY',
  'ADMIN_ACCESS_TOKEN_TTL_SECONDS',
  'ADMIN_SESSION_IDLE_TIMEOUT_SECONDS',
  'ADMIN_SESSION_MAX_DURATION_SECONDS',
  'STAFF_API_TRANSPORT_KEY',
] as const;

export function readFounderApi(input: {
  STAFF_API_BACKEND_URL?: string | undefined;
  STAFF_API_TRANSPORT_KEY?: string | undefined;
}) {
  const origin = 'https://api-dev.ibeseech.com';
  const key = runtimeKey.safeParse(input.STAFF_API_TRANSPORT_KEY);
  return input.STAFF_API_BACKEND_URL === origin && key.success
    ? { origin, key: key.data }
    : undefined;
}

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

export function readAdministration(
  reader: EnvironmentReader,
  environment: string,
  hostedDevelopment = false,
) {
  const requested = reader.permittedFlag(
    'ADMIN_GATEWAY_ENABLED',
    environment === 'local' || hostedDevelopment,
  );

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
  const staffDatabaseUrl = reader.read(
    'ADMIN_STAFF_DATABASE_URL',
    z.string().refine((value) => {
      const url = parsedUrl(value);
      if (hostedDevelopment) {
        return (
          !!url &&
          ['postgres:', 'postgresql:'].includes(url.protocol) &&
          /^aws-\d+-us-west-2\.pooler\.supabase\.com$/.test(url.hostname) &&
          /^ibeseech_staff_runtime\.[a-z0-9]+$/.test(url.username) &&
          !!url.password &&
          url.port === '5432' &&
          url.pathname === '/postgres' &&
          !url.hash &&
          [...url.searchParams].length === 1 &&
          url.searchParams.get('sslmode') === 'verify-full'
        );
      }
      return (
        !!url &&
        ['postgres:', 'postgresql:'].includes(url.protocol) &&
        url.hostname === '127.0.0.1' &&
        url.port !== '' &&
        url.username === 'ibeseech_staff_runtime' &&
        !!url.password &&
        /^\/[A-Za-z0-9_-]+$/.test(url.pathname) &&
        !url.search &&
        !url.hash
      );
    }),
    { emptyIsMissing: true },
  );
  const staffKey = reader.read('ADMIN_STAFF_CRYPTO_KEY', runtimeKey, {
    emptyIsMissing: true,
  });
  const transportKey = hostedDevelopment
    ? reader.read('STAFF_API_TRANSPORT_KEY', runtimeKey, {
        emptyIsMissing: true,
      })
    : undefined;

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

  const gatewayAvailable =
    requested === true &&
    consistent &&
    path !== undefined &&
    staffDatabaseUrl !== undefined &&
    staffKey !== undefined &&
    (!hostedDevelopment ||
      (transportKey !== undefined && transportKey !== staffKey));
  return {
    availability: {
      gatewayAvailable,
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
    staffGateway() {
      return gatewayAvailable
        ? {
            path,
            databaseUrl: staffDatabaseUrl,
            key: staffKey,
            transportKey,
            tokenSeconds: accessTokenTtlSeconds,
            idleSeconds: sessionIdleTimeoutSeconds,
            lifetimeSeconds: sessionMaxDurationSeconds,
          }
        : undefined;
    },
  };
}
