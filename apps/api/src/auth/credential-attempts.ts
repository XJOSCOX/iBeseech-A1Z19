import { createHmac } from 'node:crypto';
import type { DatabaseConnection } from '@ibeseech/database';
import { ApplicationError } from '../common/errors/application-error.js';

export class CredentialAttempts {
  constructor(
    private readonly database: () => DatabaseConnection['client'],
    private readonly environment: 'local' | 'development',
    private readonly key: Uint8Array,
  ) {}

  async consume(
    operation: 'password' | 'register',
    email: string,
  ): Promise<void> {
    const digest = createHmac('sha256', this.key)
      .update(
        `ibeseech.auth-credential-attempt.v1\0${this.environment}\0${operation}\0${email.toLowerCase()}`,
      )
      .digest('hex');
    let retry: number | undefined;
    try {
      const [result] = await this.database().$queryRaw<{ retry: number }[]>`
        SELECT ibeseech.auth_claim_credential_attempt(${this.environment}::text,
          ${operation}::text, ${digest}::text) AS retry
      `;
      retry = result?.retry;
    } catch {
      // An unknown outcome never authorizes a provider call. Do not retry a
      // claim that may already have committed or expose database diagnostics.
    }
    if (
      typeof retry !== 'number' ||
      !Number.isInteger(retry) ||
      retry < 0 ||
      retry > 60
    )
      throw new ApplicationError('SERVICE_UNAVAILABLE');
    if (retry > 0)
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: retry,
      });
  }
}
