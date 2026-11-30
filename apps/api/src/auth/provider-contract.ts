export interface ProviderIdentity {
  readonly issuer: string;
  readonly subject: string;
  readonly providerSessionId: string;
  readonly environment: AuthenticationEnvironment;
  readonly method: 'PASSWORD';
  readonly expiresAt: number;
}

export type AuthenticationEnvironment = 'local' | 'development';

export interface ProviderCredentials {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export interface VerifiedGrant {
  readonly identity: ProviderIdentity;
  readonly credentials: ProviderCredentials;
}

export class ProviderFailure extends Error {
  constructor(
    readonly category: 'denied' | 'unavailable' | 'timeout',
    readonly grantMayExist = false,
  ) {
    super('Authentication provider operation failed.');
  }
}

export interface PasswordProvider {
  password(
    email: string,
    password: string,
    reference: string,
  ): Promise<VerifiedGrant>;
  refresh(refreshToken: string, reference: string): Promise<VerifiedGrant>;
  revoke(credentials: ProviderCredentials, reference: string): Promise<void>;
}

export interface RegistrationProvider {
  register(
    email: string,
    password: string,
    reference: string,
  ): Promise<
    | { outcome: 'verified'; identity: ProviderIdentity }
    | { outcome: 'duplicate' }
  >;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
