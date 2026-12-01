import { z } from 'zod';
import { runtimeKey } from './auth-runtime.js';
import {
  staffKeyIdPattern,
  staffClientId,
  type StaffSigningKey,
} from './staff-signing.js';
import {
  type ConfigurationAccess,
  decimalInteger,
  type EnvironmentInput,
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
  'STAFF_API_CLIENT_ID',
  'STAFF_API_SIGNING_KEY_ID',
  'STAFF_API_SIGNING_KEY',
  'STAFF_API_PREVIOUS_KEY_ID',
  'STAFF_API_PREVIOUS_SIGNING_KEY',
  'STAFF_API_BACKEND_URL',
] as const;

const signingKeyId = z.string().regex(staffKeyIdPattern);

const staffApiOrigins = {
  development: 'https://api-dev.ibeseech.com',
  production: 'https://api.ibeseech.com',
} as const;

export function readStaffApiOrigin(environment: unknown, configured: unknown) {
  if (environment !== 'development' && environment !== 'production')
    return undefined;
  const approved = staffApiOrigins[environment];
  return configured === approved ? approved : undefined;
}

export function readFounderApi(input: EnvironmentInput) {
  const origin = readStaffApiOrigin(
    input.STAFF_API_ENVIRONMENT,
    input.STAFF_API_BACKEND_URL,
  );
  const id = signingKeyId.safeParse(input.STAFF_API_SIGNING_KEY_ID);
  const secret = runtimeKey.safeParse(input.STAFF_API_SIGNING_KEY);
  return origin &&
    input.STAFF_API_CLIENT_ID === staffClientId &&
    id.success &&
    secret.success
    ? { origin, signingKey: { id: id.data, secret: secret.data } }
    : undefined;
}

const reservedPrefixes = new Set([
  'account',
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
  const origin = hostedDevelopment
    ? reader.read(
        'STAFF_API_BACKEND_URL',
        z
          .string()
          .refine(
            (value) => readStaffApiOrigin(environment, value) !== undefined,
          ),
        { emptyIsMissing: true },
      )
    : undefined;
  let signingKeys: StaffSigningKey[] | undefined;
  if (hostedDevelopment) {
    const optional = { emptyIsMissing: true };
    const client = reader.read(
      'STAFF_API_CLIENT_ID',
      z.literal(staffClientId),
      optional,
    );
    const id = reader.read('STAFF_API_SIGNING_KEY_ID', signingKeyId, optional);
    const secret = reader.read('STAFF_API_SIGNING_KEY', runtimeKey, optional);
    const previousId = reader.read(
      'STAFF_API_PREVIOUS_KEY_ID',
      signingKeyId,
      optional,
    );
    const previousSecret = reader.read(
      'STAFF_API_PREVIOUS_SIGNING_KEY',
      runtimeKey,
      optional,
    );
    const invalidPrevious = reader.issues.some(
      ({ variable }) =>
        variable === 'STAFF_API_PREVIOUS_KEY_ID' ||
        variable === 'STAFF_API_PREVIOUS_SIGNING_KEY',
    );
    if (client && id && secret && secret !== staffKey && !invalidPrevious) {
      if (!previousId && !previousSecret) signingKeys = [{ id, secret }];
      if (
        previousId &&
        previousSecret &&
        previousId !== id &&
        previousSecret !== secret &&
        previousSecret !== staffKey
      )
        signingKeys = [
          { id, secret },
          { id: previousId, secret: previousSecret },
        ];
    }
  }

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
    (!hostedDevelopment || (signingKeys !== undefined && origin !== undefined));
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
            signingKeys,
            origin,
            tokenSeconds: accessTokenTtlSeconds,
            idleSeconds: sessionIdleTimeoutSeconds,
            lifetimeSeconds: sessionMaxDurationSeconds,
          }
        : undefined;
    },
  };
}
