import { z } from 'zod';
export {
  readStaffRegistration,
  staffRegistrationInputs,
  readStaffCapacity,
  staffAuthorizationCodeDigest,
  type StaffRegistrationPolicy,
} from './staff-registration.js';
export {
  signStaffRequest,
  verifyStaffRequest,
  type StaffSigningKey,
} from './staff-signing.js';
import { readAdministration } from './administration.js';
export {
  readFounderApi,
  readStaffApiOrigin,
  staffApiPath,
  staffGatewayVariables,
} from './administration.js';
import { readRealtime } from './realtime.js';
export { realtimeVariables } from './realtime.js';
import { readApplication } from './application.js';
import { readAuthentication } from './authentication.js';
import { readRuntimeAuthentication } from './auth-runtime.js';
import { readAuthDeadlines } from './auth-deadlines.js';
export {
  authDeadlineVariables,
  defaultProviderDeadline,
  type ProviderDeadlines,
  type AuthenticationDeadlines,
} from './auth-deadlines.js';
export {
  runtimeAuthenticationVariables,
  type RuntimeTokenPolicy,
  type RuntimeSessionKeyring,
} from './auth-runtime.js';
import {
  type DatabaseRole,
  readDatabase,
  readDatabaseRuntimeDeadlines,
} from './database.js';
export {
  databaseRuntimeDefaults,
  developmentDatabaseStatementTimeoutVariable,
  type DatabaseRuntimeDeadlines,
} from './database.js';
import { readAvailability } from './feature-flags.js';
import { readHttpResources } from './http-resources.js';
import { readIngressDiagnostics } from './ingress-diagnostics.js';
export { ingressDiagnosticsVariables } from './ingress-diagnostics.js';
export {
  performanceCaptureVariables,
  readPerformanceCapture,
} from './performance-capture.js';
export {
  httpResourceDefaults,
  httpResourceVariables,
  type HttpResourceLimits,
} from './http-resources.js';
import { readSupabase, type SupabaseAccess } from './providers.js';
import { readRegistration } from './registration.js';
import { readProfileMedia } from './profile-media.js';
export { profileMediaVariables } from './profile-media.js';
import { type EnvironmentInput, EnvironmentReader } from './validation.js';

export {
  meetsActivationPrerequisites,
  type ActivationPrerequisites,
} from './feature-flags.js';
export { effectiveRegistrationCapacity } from './registration.js';
export { authenticationVariables } from './authentication.js';
export type {
  ConfigurationAccess,
  ConfigurationIssue,
  EnvironmentInput,
} from './validation.js';

export interface ConfigurationRequirements {
  readonly database?: DatabaseRole;
  readonly supabase?: SupabaseAccess;
}

export function parseServerConfiguration(
  input: EnvironmentInput,
  requirements: ConfigurationRequirements = {},
) {
  const reader = new EnvironmentReader(input);
  const application = readApplication(reader);
  if (application === undefined)
    return { status: 'invalid' as const, issues: reader.issues };

  const httpResources = readHttpResources(reader);
  const environment = application.environment;
  const database = readDatabase(reader, environment, requirements.database);
  const databaseRuntimeDeadlines = readDatabaseRuntimeDeadlines(
    reader,
    environment,
    httpResources.HTTP_HANDLER_TIMEOUT_MS,
  );
  const supabase = readSupabase(reader, environment, requirements.supabase);
  const availability = readAvailability(reader, environment);
  const authentication = readAuthentication(
    reader,
    environment,
    supabase.publishableConfigured,
  );
  const registration = readRegistration(
    reader,
    availability.emergencyWritesOff,
  );
  const administration = readAdministration(
    reader,
    environment,
    environment === 'development' &&
      application.listenerHost === '0.0.0.0' &&
      input.RENDER === 'true' &&
      input.RENDER_SERVICE_TYPE === 'web' &&
      input.RENDER_EXTERNAL_HOSTNAME === 'ibeseech-api-dev.onrender.com',
  );
  const realtime = readRealtime({ ...input, APP_ENV: environment });
  const runtimeAuthentication = readRuntimeAuthentication(reader);
  const authDeadlines = readAuthDeadlines(reader);
  const profileMedia = readProfileMedia(reader, environment);
  const locationCatalog = reader.read(
    'DATING_LOCATION_CATALOG_VERSION',
    z.string().regex(/^[A-Za-z0-9.-]{1,80}$/),
    { emptyIsMissing: true },
  );
  const ingressDiagnostics = readIngressDiagnostics(
    reader,
    environment === 'development' && application.listenerHost === '0.0.0.0',
  );

  if (reader.issues.some((issue) => issue.severity === 'fatal')) {
    return { status: 'invalid' as const, issues: reader.issues };
  }

  return {
    status: 'ready' as const,
    application,
    httpResources,
    databaseRuntimeDeadlines,
    authentication,
    authDeadlines,
    registration,
    administration: administration.availability,
    availability,
    issues: [...reader.issues, ...realtime.issues],
    realtime: {
      enabled: realtime.enabled && !realtime.issues.length,
      limit: realtime.limit,
    },
    ...runtimeAuthentication,
    readIngressDiagnostics: ingressDiagnostics,
    readProfileMedia: profileMedia,
    locationCatalog: availability.emergencyWritesOff
      ? undefined
      : locationCatalog,
    readDatabase: database,
    readSupabasePublishable: supabase.publishable,
    readSupabaseServer: supabase.server,
    readPrivateGatewayPath: administration.privatePath,
    readStaffGateway: administration.staffGateway,
  };
}
