import {
  authenticationVariables,
  parseServerConfiguration,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';
import type { AuthenticationEnvironment } from './provider-contract.js';

export type AuthenticationConfiguration =
  | { password: false }
  | {
      password: true;
      environment: AuthenticationEnvironment;
      registrationRequested: boolean;
      limit?: number;
    };

export function authConfiguration(
  input: EnvironmentInput,
): AuthenticationConfiguration {
  const config = parseServerConfiguration(input);
  if (
    config.status !== 'ready' ||
    (config.application.environment !== 'local' &&
      config.application.environment !== 'development') ||
    config.availability.emergencyWritesOff ||
    config.issues.some(
      ({ variable }) =>
        authenticationVariables.some(
          (name) => name !== 'PUBLIC_REGISTRATION_ALLOWED' && name === variable,
        ) ||
        variable === 'SUPABASE_URL' ||
        variable === 'SUPABASE_PUBLISHABLE_KEY',
    )
  )
    return { password: false };
  const auth = config.authentication;
  if (
    !auth.emailAvailable ||
    !auth.passwordSigninAvailable ||
    auth.otpSigninAvailable
  )
    return { password: false };
  return {
    password: true,
    environment: config.application.environment,
    registrationRequested: config.registration.publicRegistrationRequested,
    limit: config.registration.environmentMaximum,
  };
}

export function effectiveAvailability(
  password: boolean,
  registration: boolean,
) {
  return {
    email: password,
    facebook: false,
    google: false,
    phone: false,
    publicRegistrationAvailable: registration,
  };
}

export function authEmail(value: unknown): string | undefined {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 254) return;
  const email = value.trim();
  const match = /^([^\s@]+)@([A-Za-z0-9.-]+\.[A-Za-z0-9]+)$/.exec(email);
  if (match) return `${match[1]}@${match[2]?.toLowerCase()}`;
}

/** Review-only creation contract, never used to verify existing credentials. */
export function passwordCreationIssues(password: string, confirmation: string) {
  const issues: string[] = [];
  if ([...password].length < 8) issues.push('minimum_length');
  if (Buffer.byteLength(password, 'utf8') > 72)
    issues.push('provider_byte_limit');
  if (!/\p{Lu}/u.test(password)) issues.push('uppercase_required');
  if (!/\p{Ll}/u.test(password)) issues.push('lowercase_required');
  if (!/\p{N}/u.test(password)) issues.push('number_required');
  if (!/[\p{P}\p{S}]/u.test(password)) issues.push('symbol_required');
  if (password !== confirmation) issues.push('confirmation_mismatch');
  return issues;
}
