import { Buffer } from 'node:buffer';
import { DiscoveryStartup } from '../discovery/discovery-startup.js';
import { DiscoveryService } from '../discovery/discovery-service.js';
import {
  parseServerConfiguration,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';
import type { DatabaseConnection } from '@ibeseech/database';
import type { BackendLogger } from '../common/logging/backend-logger.js';
import type { ApiConfiguration } from '../config/api-configuration.js';
import { AdmissionMemberAuthority } from './admission-member-authority.js';
import { OnboardingDrafts } from './onboarding-drafts.js';
import type { AuthenticationOptions } from './auth-controller.js';
import { authConfiguration } from './auth-policy.js';
import {
  AuthRequestLimits,
  authClientResolver,
} from './auth-request-limits.js';
import { CredentialAttempts } from './credential-attempts.js';
import { HttpSupabaseTransport } from './http-supabase-transport.js';
import { MemberSessionService } from './member-session-service.js';
import { PostgresSessionStore } from './postgres-session-store.js';
import { RegistrationService } from './registration-service.js';
import { SessionCredentials } from './session-credentials.js';
import { SupabasePasswordAdapter } from './supabase-password-adapter.js';

const disabled: AuthenticationOptions = { policy: { password: false } };
const keyBytes = (value: string) => Buffer.from(value, 'base64url');

export function createRuntimeAuthentication(
  application: ApiConfiguration,
  input: EnvironmentInput,
  database: () => DatabaseConnection['client'],
  fetcher: typeof fetch = fetch,
  logger?: BackendLogger,
): AuthenticationOptions {
  const policy = authConfiguration(input);
  const config = parseServerConfiguration(input);
  if (
    !policy.password ||
    config.status !== 'ready' ||
    !config.authDeadlines ||
    application.environment !== config.application.environment ||
    application.listenerHost !== config.application.listenerHost ||
    config.authentication.otpSigninAvailable ||
    config.authentication.googleAvailable ||
    config.authentication.facebookAvailable ||
    config.authentication.phoneAvailable ||
    config.authentication.phoneConfirmationAvailable
  )
    return disabled;
  const hosted = application.listenerHost === '0.0.0.0';
  if (input.RENDER === 'true' && !hosted) return disabled;
  if (
    config.issues.some(
      ({ variable }) =>
        variable === 'AUTH_TRUSTED_PROXY_CIDRS' ||
        variable === 'AUTH_TRUSTED_INGRESS' ||
        variable === 'AUTH_DEVELOPMENT_SHARED_RATE_LIMIT',
    )
  )
    return disabled;
  const renderEdge = hosted && config.trustedIngress === 'render-free-edge';
  const approvedRenderService =
    hosted &&
    input.RENDER === 'true' &&
    input.RENDER_SERVICE_TYPE === 'web' &&
    input.RENDER_EXTERNAL_HOSTNAME === 'ibeseech-api-dev.onrender.com';
  const sharedDevelopmentBudget = config.developmentSharedRateLimit;
  if (
    (renderEdge && (config.trustedProxyCidrs || !approvedRenderService)) ||
    (sharedDevelopmentBudget &&
      (!approvedRenderService ||
        policy.environment !== 'development' ||
        config.trustedIngress ||
        config.trustedProxyCidrs))
  )
    return disabled;
  const connection = config.readSupabasePublishable();
  const token = config.readSupabaseTokenPolicy();
  const ring = config.readAuthenticationKeyring();
  if (
    connection.status !== 'configured' ||
    token.status !== 'configured' ||
    ring.status !== 'configured' ||
    ring.value.bindingKey === undefined ||
    (hosted &&
      ((!config.trustedProxyCidrs && !renderEdge && !sharedDevelopmentBudget) ||
        token.value.algorithms.length !== 1 ||
        token.value.algorithms[0] !== 'ES256' ||
        token.value.environmentClaim !== 'ibeseech_environment'))
  )
    return disabled;

  const registration = config.readSupabaseServer();
  try {
    if (
      token.value.issuer !==
      new URL(connection.value.url).origin + '/auth/v1'
    )
      return disabled;
    const registrationOptions =
      policy.registrationRequested &&
      policy.limit !== undefined &&
      registration.status === 'configured'
        ? {
            limit: policy.limit,
            secretKey: registration.value.secretKey,
            bindingKey: ring.value.bindingKey,
          }
        : undefined;
    const provider = new SupabasePasswordAdapter(
      {
        ...token.value,
        environment: policy.environment,
        clockSkewSeconds: 30,
        requiredRole: 'authenticated',
      },
      new HttpSupabaseTransport(
        {
          origin: connection.value.url,
          publishableKey: connection.value.publishableKey,
          secretKey: registrationOptions?.secretKey,
          allowLoopback: policy.environment === 'local',
        },
        fetcher,
      ),
      Date.now,
      config.authDeadlines.provider,
    );
    const { active, previous } = ring.value;
    const limits = new AuthRequestLimits(keyBytes(active.digestKey));
    const custody = new SessionCredentials(
      keyBytes(active.digestKey),
      keyBytes(active.custodyKey),
      {
        version: active.version,
        environment: policy.environment,
        previous: previous.map(({ version, digestKey, custodyKey }) => ({
          version,
          digestKey: keyBytes(digestKey),
          custodyKey: keyBytes(custodyKey),
        })),
      },
    );

    // Nest opens the runtime pool during module initialization. Lazy access here
    // creates no additional connection or polling and only occurs after gates.
    const discovery = new DiscoveryService(
      database,
      keyBytes(active.digestKey),
    );
    let sessions: MemberSessionService | undefined;
    let registrations: RegistrationService | undefined;
    return {
      policy,
      realtimeAdmissionMode: sharedDevelopmentBudget
        ? 'development-shared'
        : hosted
          ? 'hosted-trusted'
          : 'local-direct',
      limits,
      credentialAttempts: new CredentialAttempts(
        database,
        policy.environment,
        keyBytes(ring.value.bindingKey),
      ),
      onboarding: new OnboardingDrafts(database, config.locationCatalog),
      discovery,
      startup: new DiscoveryStartup(
        database,
        discovery,
        keyBytes(ring.value.bindingKey),
        config.locationCatalog,
      ),
      ...(sharedDevelopmentBudget
        ? { sharedDevelopmentBudget: true as const }
        : {
            clientAddress: authClientResolver(
              renderEdge
                ? { kind: 'render-free-edge' }
                : config.trustedProxyCidrs && hosted
                  ? { kind: 'proxy', networks: config.trustedProxyCidrs }
                  : { kind: 'local' },
            ),
          }),
      get sessions() {
        if (!sessions) {
          const client = database();
          const store = new PostgresSessionStore(client);
          sessions = new MemberSessionService(
            provider,
            new AdmissionMemberAuthority(client),
            store,
            custody,
            (events) => store.audit(events),
            Date.now,
            policy.environment,
            (operation, accountId) =>
              limits.consume(operation, 'identity', accountId),
            config.authDeadlines?.refreshReservationMs,
          );
        }
        return sessions;
      },
      get registration() {
        if (registrationOptions) {
          registrations ??= new RegistrationService(
            database(),
            provider,
            keyBytes(registrationOptions.bindingKey),
            policy.environment,
            registrationOptions.limit,
            Date.now,
            logger,
          );
        }
        return registrations;
      },
    };
  } catch {
    // Unknown origin, trust, or key problems close authentication independently
    // of backend health. Never expose diagnostics containing configuration.
    return disabled;
  }
}
