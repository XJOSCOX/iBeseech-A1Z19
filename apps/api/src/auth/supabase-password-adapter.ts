import {
  isRecord,
  ProviderFailure,
  uuidPattern,
  type PasswordProvider,
  type ProviderCredentials,
  type RegistrationProvider,
  type RegistrationProviderStage,
  type VerifiedGrant,
} from './provider-contract.js';
import {
  LocalProviderTokenVerifier,
  type LocalTokenPolicy,
} from './provider-token-verifier.js';

export type SupabaseGrant =
  | { grant_type: 'password'; email: string; password: string }
  | { grant_type: 'refresh_token'; refresh_token: string };

// Registration runs after a durable reservation and outside the receipt deadline.
const registrationProviderDeadlineMs = 5_000;

/** Provider I/O is implemented by a fixed-origin transport or an isolated fixture. */
export interface SupabaseTransport {
  grant(
    input: SupabaseGrant,
    signal: AbortSignal,
    reference: string,
  ): Promise<unknown>;
  jwks(signal: AbortSignal): Promise<unknown>;
  provisionPassword(
    input: { email: string; password: string },
    signal: AbortSignal,
    reference: string,
  ): Promise<unknown>;
  revokeLocal(
    accessToken: string,
    signal: AbortSignal,
    reference: string,
  ): Promise<void>;
}

export class SupabasePasswordAdapter
  implements PasswordProvider, RegistrationProvider
{
  private readonly verifier: LocalProviderTokenVerifier;
  private pending = 0;

  constructor(
    policy: LocalTokenPolicy,
    private readonly transport: SupabaseTransport,
    now = Date.now,
    private readonly deadlineMs = 1200,
  ) {
    if (
      !Number.isSafeInteger(deadlineMs) ||
      deadlineMs < 1 ||
      deadlineMs > 1200
    ) {
      throw new Error('Invalid local dependency deadline.');
    }
    this.verifier = new LocalProviderTokenVerifier(
      policy,
      () => this.run((signal) => this.transport.jwks(signal)),
      now,
    );
  }

  private async run<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    deadlineMs = this.deadlineMs,
  ): Promise<T> {
    if (this.pending >= 4) throw new ProviderFailure('unavailable');
    this.pending++;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pending = Promise.resolve()
      .then(() => operation(controller.signal))
      .finally(() => {
        this.pending--;
      });
    try {
      return await Promise.race([
        pending,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new ProviderFailure('timeout'));
            controller.abort();
          }, deadlineMs);
        }),
      ]);
    } catch (error) {
      if (error instanceof ProviderFailure) throw error;
      throw new ProviderFailure('unavailable');
    } finally {
      clearTimeout(timer);
    }
  }

  private async grant(
    input: SupabaseGrant,
    reference: string,
  ): Promise<VerifiedGrant> {
    const reply = await this.run((signal) =>
      this.transport.grant(input, signal, reference),
    );
    if (
      !isRecord(reply) ||
      typeof reply.access_token !== 'string' ||
      typeof reply.refresh_token !== 'string' ||
      reply.refresh_token.length === 0 ||
      reply.refresh_token.length > 8192
    )
      throw new ProviderFailure('unavailable', true);
    let identity: VerifiedGrant['identity'];
    try {
      identity = await this.verifier.verify(reply.access_token);
    } catch (error) {
      throw new ProviderFailure(
        error instanceof ProviderFailure ? error.category : 'unavailable',
        true,
      );
    }
    return {
      identity,
      credentials: {
        accessToken: reply.access_token,
        refreshToken: reply.refresh_token,
      },
    };
  }

  password(email: string, password: string, reference: string) {
    return this.grant({ grant_type: 'password', email, password }, reference);
  }

  async register(
    email: string,
    password: string,
    reference: string,
    onStage?: (stage: RegistrationProviderStage) => void,
  ) {
    // Provisioning and the initial grant each get a fresh bounded I/O window.
    // A successful administrative write alone is not identity proof.
    const reply = await this.run(
      (signal) =>
        this.transport.provisionPassword(
          { email, password },
          signal,
          reference,
        ),
      registrationProviderDeadlineMs,
    );
    if (!isRecord(reply)) throw new ProviderFailure('unavailable', true);
    if (reply.outcome === 'duplicate') return { outcome: 'duplicate' as const };
    if (
      reply.outcome !== 'candidate' ||
      typeof reply.subject !== 'string' ||
      !uuidPattern.test(reply.subject)
    )
      throw new ProviderFailure('unavailable', true);
    try {
      onStage?.('provider-password-grant');
      const grant = await this.run(
        (signal) =>
          this.transport.grant(
            { grant_type: 'password', email, password },
            signal,
            reference,
          ),
        registrationProviderDeadlineMs,
      );
      if (!isRecord(grant) || typeof grant.access_token !== 'string')
        throw new ProviderFailure('unavailable', true);
      const token = grant.access_token;
      onStage?.('provider-token-verification');
      const identity = await this.verifier.verify(token);
      if (reply.subject !== identity.subject) {
        throw new ProviderFailure('denied', true);
      }
      onStage?.('provider-session-revocation');
      await this.run((signal) =>
        this.transport.revokeLocal(token, signal, reference),
      );
      return { outcome: 'verified' as const, identity };
    } catch (error) {
      throw new ProviderFailure(
        error instanceof ProviderFailure ? error.category : 'unavailable',
        true,
        error instanceof ProviderFailure ? error.diagnosticCategory : undefined,
      );
    }
  }

  refresh(refreshToken: string, reference: string) {
    return this.grant(
      {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      },
      reference,
    );
  }

  revoke(credentials: ProviderCredentials, reference: string) {
    return this.run((signal) =>
      this.transport.revokeLocal(credentials.accessToken, signal, reference),
    );
  }
}
