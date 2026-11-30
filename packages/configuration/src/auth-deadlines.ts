import { z } from 'zod';
import { decimalInteger, type EnvironmentReader } from './validation.js';

const providerVariables = {
  provisioning: 'AUTH_PROVIDER_PROVISION_TIMEOUT_MS',
  initialPassword: 'AUTH_PROVIDER_INITIAL_PASSWORD_TIMEOUT_MS',
  password: 'AUTH_PROVIDER_PASSWORD_TIMEOUT_MS',
  refresh: 'AUTH_PROVIDER_REFRESH_TIMEOUT_MS',
  jwks: 'AUTH_PROVIDER_JWKS_TIMEOUT_MS',
  revocation: 'AUTH_PROVIDER_REVOCATION_TIMEOUT_MS',
} as const;

export const authDeadlineVariables = Object.values(providerVariables);
export type ProviderDeadlines = {
  readonly [key in keyof typeof providerVariables]: number;
};
export const defaultProviderDeadline = 5_000;
const providerWindow = decimalInteger.pipe(z.int().min(250).max(5_000));

export function readAuthDeadlines(reader: EnvironmentReader) {
  const read = (key: keyof ProviderDeadlines) =>
    reader.read(providerVariables[key], providerWindow, {
      defaultValue: defaultProviderDeadline,
    });
  const provisioning = read('provisioning');
  const initialPassword = read('initialPassword');
  const password = read('password');
  const refresh = read('refresh');
  const jwks = read('jwks');
  const revocation = read('revocation');
  if (
    provisioning === undefined ||
    initialPassword === undefined ||
    password === undefined ||
    refresh === undefined ||
    jwks === undefined ||
    revocation === undefined
  )
    return undefined;
  // Database reservation, authority validation, finalization and safe cleanup
  // have separate bounded work on either side of provider I/O.
  return {
    provider: {
      provisioning,
      initialPassword,
      password,
      refresh,
      jwks,
      revocation,
    },
    passwordHandlerMs: password + jwks + 6_000,
    refreshReservationMs: refresh + jwks + 5_000,
    refreshHandlerMs: refresh + jwks + 8_000,
    signOutHandlerMs: revocation + 6_000,
  };
}

export type AuthenticationDeadlines = NonNullable<
  ReturnType<typeof readAuthDeadlines>
>;
