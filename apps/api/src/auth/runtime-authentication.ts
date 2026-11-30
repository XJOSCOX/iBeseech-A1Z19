import { Buffer } from 'node:buffer';
import {
  parseServerConfiguration,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';
import type { DatabaseConnection } from '@ibeseech/database';
import type { ApiConfiguration } from '../config/api-configuration.js';
import { AdmissionMemberAuthority } from './admission-member-authority.js';
import type { AuthenticationOptions } from './auth-controller.js';
import { authConfiguration } from './auth-policy.js';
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
): AuthenticationOptions {
  // The reviewed T006 release cannot arm an externally bound listener with
  // environment flags alone. A separately reviewed release must authorize it.
  if (
    application.listenerHost !== '127.0.0.1' ||
    input.RENDER === 'true' ||
    input.HOSTED_LISTENER_ENABLED === 'true' ||
    application.environment !== input.APP_ENV
  )
    return disabled;

  const policy = authConfiguration(input);
  const config = parseServerConfiguration(input);
  if (
    !policy.password ||
    config.status !== 'ready' ||
    config.authentication.otpSigninAvailable ||
    config.authentication.googleAvailable ||
    config.authentication.facebookAvailable ||
    config.authentication.phoneAvailable ||
    config.authentication.phoneConfirmationAvailable
  )
    return disabled;
  const connection = config.readSupabasePublishable();
  const token = config.readSupabaseTokenPolicy();
  const ring = config.readAuthenticationKeyring();
  if (
    connection.status !== 'configured' ||
    token.status !== 'configured' ||
    ring.status !== 'configured'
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
      registration.status === 'configured' &&
      ring.value.bindingKey !== undefined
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
    );
    const { active, previous } = ring.value;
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
    let sessions: MemberSessionService | undefined;
    let registrations: RegistrationService | undefined;
    return {
      policy,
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
