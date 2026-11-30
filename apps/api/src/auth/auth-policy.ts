import {
  authenticationVariables,
  parseServerConfiguration,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';

export type AuthMethod = 'email' | 'facebook' | 'google' | 'phone';
export type AuthPresentation = 'enabled' | 'disabled' | 'hidden';
const allowedPresentation = new Set<AuthPresentation>([
  'enabled',
  'disabled',
  'hidden',
]);

export function localPasswordAvailable(input: EnvironmentInput): boolean {
  const config = parseServerConfiguration(input);
  if (
    config.status !== 'ready' ||
    config.application.environment !== 'local' ||
    config.availability.emergencyWritesOff ||
    input.PUBLIC_REGISTRATION_ALLOWED === 'true' ||
    config.issues.some(
      ({ variable }) =>
        authenticationVariables.some((name) => name === variable) ||
        variable === 'SUPABASE_URL' ||
        variable === 'SUPABASE_PUBLISHABLE_KEY',
    )
  )
    return false;
  const auth = config.authentication;
  return (
    auth.emailAvailable &&
    auth.passwordSigninAvailable &&
    !auth.otpSigninAvailable &&
    !auth.googleAvailable &&
    !auth.phoneAvailable &&
    !auth.phoneConfirmationAvailable
  );
}

export function presentation(
  passwordAvailable: boolean,
  requested: Readonly<Partial<Record<AuthMethod, AuthPresentation>>>,
) {
  const describe = (method: AuthMethod, available: boolean) => {
    const choice = requested[method] ?? (available ? 'enabled' : 'disabled');
    return {
      available,
      presentation:
        !allowedPresentation.has(choice) || choice === 'hidden'
          ? 'hidden'
          : choice === 'enabled' && available
            ? 'enabled'
            : 'disabled',
    };
  };
  return {
    email: describe('email', passwordAvailable),
    facebook: describe('facebook', false),
    google: describe('google', false),
    phone: describe('phone', false),
    publicRegistrationAvailable: false,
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
