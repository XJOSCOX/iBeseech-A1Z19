import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { parseEnv } from 'node:util';
import {
  httpResourceVariables,
  realtimeVariables,
  authenticationVariables,
  authDeadlineVariables,
  developmentDatabaseStatementTimeoutVariable,
  runtimeAuthenticationVariables,
  ingressDiagnosticsVariables,
  performanceCaptureVariables,
  profileMediaVariables,
  staffGatewayVariables,
  staffRegistrationInputs,
  parseServerConfiguration,
  type HttpResourceLimits,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';

export type ApiConfiguration = Readonly<
  Extract<
    ReturnType<typeof parseServerConfiguration>,
    { status: 'ready' }
  >['application'] & { httpResources: HttpResourceLimits }
>;

export const API_CONFIGURATION = Symbol('API_CONFIGURATION');

function resourceFields(
  provided: EnvironmentInput,
  fallback?: EnvironmentInput,
): EnvironmentInput {
  return Object.fromEntries(
    httpResourceVariables.flatMap((key) => {
      const value = provided[key] ?? fallback?.[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

function applicationFields(input: EnvironmentInput) {
  return {
    APP_NAME: input.APP_NAME,
    APP_ENV: input.APP_ENV,
    PORT: input.PORT,
    LOG_LEVEL: input.LOG_LEVEL,
  };
}

const processOnlyInputs = [
  ...authenticationVariables,
  ...realtimeVariables,
  ...authDeadlineVariables,
  developmentDatabaseStatementTimeoutVariable,
  ...runtimeAuthenticationVariables,
  ...ingressDiagnosticsVariables,
  ...performanceCaptureVariables,
  ...profileMediaVariables,
  ...staffGatewayVariables,
  'PUBLIC_REGISTRATION_ALLOWED',
  'DATING_LOCATION_CATALOG_VERSION',
  'LIMIT_USER',
  'EMERGENCY_WRITES_OFF',
  'EMERGENCY_ADMIN_OFF',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
] as const;

// Only explicit process inputs can arm isolated authentication. Dotenv cannot
// enable authentication or supply runtime custody keys.
function protectedProcessFields(input: EnvironmentInput): EnvironmentInput {
  return Object.fromEntries(
    processOnlyInputs.flatMap((key) => {
      const value = input[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

export function loadApiEnvironment(
  provided: EnvironmentInput,
  localFile = new URL('../../../../.env', import.meta.url),
): EnvironmentInput {
  const allowedFields = (input: EnvironmentInput) => ({
    ...applicationFields(input),
    ...resourceFields(input),
    DATABASE_URL: input.DATABASE_URL,
  });
  const processFields = allowedFields(provided);
  // Local dotenv values cannot opt in to public binding.
  const hostedFields = {
    ...protectedProcessFields(provided),
    ...staffRegistrationInputs(provided),
    HOSTED_LISTENER_ENABLED: provided.HOSTED_LISTENER_ENABLED,
    RENDER: provided.RENDER,
    ...(provided.RENDER_GIT_COMMIT === undefined
      ? {}
      : { RENDER_GIT_COMMIT: provided.RENDER_GIT_COMMIT }),
    ...(provided.RENDER_SERVICE_TYPE === undefined
      ? {}
      : { RENDER_SERVICE_TYPE: provided.RENDER_SERVICE_TYPE }),
    ...(provided.RENDER_EXTERNAL_HOSTNAME === undefined
      ? {}
      : { RENDER_EXTERNAL_HOSTNAME: provided.RENDER_EXTERNAL_HOSTNAME }),
  };
  if (
    (provided.APP_ENV !== undefined && provided.APP_ENV !== 'local') ||
    provided.RENDER === 'true' ||
    provided.HOSTED_LISTENER_ENABLED === 'true'
  ) {
    return { ...processFields, ...hostedFields };
  }
  if (Object.values(processFields).every((value) => value !== undefined)) {
    return { ...processFields, ...hostedFields };
  }
  let local: EnvironmentInput | undefined;
  try {
    local = allowedFields(parseEnv(readFileSync(localFile, 'utf8')));
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      return { ...processFields, ...hostedFields };
    }
  }
  // Filesystem and parser details stay outside the startup diagnostic.
  if (!local) throw new Error('API environment file could not be loaded.');
  return {
    ...hostedFields,
    ...resourceFields(provided, local),
    APP_NAME: processFields.APP_NAME ?? local.APP_NAME,
    APP_ENV: processFields.APP_ENV ?? local.APP_ENV,
    PORT: processFields.PORT ?? local.PORT,
    LOG_LEVEL: processFields.LOG_LEVEL ?? local.LOG_LEVEL,
    DATABASE_URL: processFields.DATABASE_URL ?? local.DATABASE_URL,
  };
}

export function readApiConfiguration(
  input: EnvironmentInput,
): ApiConfiguration {
  const result = parseServerConfiguration({
    ...applicationFields(input),
    ...resourceFields(input),
    HOSTED_LISTENER_ENABLED: input.HOSTED_LISTENER_ENABLED,
    RENDER: input.RENDER,
  });
  if (result.status !== 'ready') {
    throw new Error('API application configuration is invalid.');
  }
  return Object.freeze({
    ...result.application,
    httpResources: result.httpResources,
  });
}
