import { createHmac } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type { DatabaseConnection } from '@ibeseech/database';
import { ApplicationError } from '../common/errors/application-error.js';
import type {
  BackendLogger,
  RegistrationFailureStage,
} from '../common/logging/backend-logger.js';
import { ProviderFailure } from './provider-contract.js';
import type {
  AuthenticationEnvironment,
  ProviderIdentity,
  RegistrationProvider,
} from './provider-contract.js';

interface ReceiptEvidence {
  readonly referenceId: string;
  readonly digest: string;
  readonly kind: 'ACCEPTANCE' | 'ACKNOWLEDGMENT';
}

export interface RegistrationInput {
  readonly operationId: string;
  readonly email: string;
  readonly password: string;
  readonly language: string;
  readonly evidence: readonly ReceiptEvidence[];
}

export class RegistrationService {
  private readonly bindingKey: Buffer;

  constructor(
    private readonly client: DatabaseConnection['client'],
    private readonly provider: RegistrationProvider,
    bindingKey: Uint8Array,
    private readonly environment: AuthenticationEnvironment,
    private readonly limit: number,
    private readonly now = Date.now,
    private readonly logger?: BackendLogger,
  ) {
    if (
      bindingKey.length !== 32 ||
      !bindingKey.some((byte) => byte !== 0) ||
      !Number.isSafeInteger(limit) ||
      limit < 0
    )
      throw new Error('Registration policy is invalid.');
    this.bindingKey = Buffer.from(bindingKey);
  }

  appliesTo(environment: AuthenticationEnvironment, limit: number) {
    return environment === this.environment && limit === this.limit;
  }

  async available() {
    const [row] = await this.client.$queryRaw<{ available: boolean }[]>`
      SELECT ibeseech.registration_room(${this.environment}, ${BigInt(this.limit)}) AS available
    `;
    return row?.available === true;
  }

  async offered() {
    const [row] = await this.client.$queryRaw<{ available: boolean }[]>`
      SELECT ibeseech.registration_policy_open(${this.environment}, ${BigInt(this.limit)}) AS available
    `;
    return row?.available === true;
  }

  async legalRequirements(language: string) {
    if (!(await this.available())) {
      throw new ApplicationError(
        (await this.offered())
          ? 'REGISTRATION_CAPACITY_REACHED'
          : 'REGISTRATION_UNAVAILABLE',
      );
    }
    const policies = await this.client.$queryRaw<
      {
        policyId: string;
        referenceId: string;
        version: string;
        language: string;
        digest: string;
        kind: string;
      }[]
    >`
      SELECT policy_key AS "policyId", reference_id AS "referenceId", version, language, digest, kind
      FROM ibeseech.registration_legal_requirements(${this.environment}, ${BigInt(this.limit)}, ${language})
    `;
    if (!policies.length || policies.length > 16) {
      throw new ApplicationError('REGISTRATION_UNAVAILABLE');
    }
    return {
      language,
      policies: policies.map((policy) => ({ ...policy, required: true })),
    };
  }

  async register(input: RegistrationInput): Promise<void> {
    await (
      await this.start(input)
    ).completion;
  }

  async start(
    input: RegistrationInput,
  ): Promise<{ completion?: Promise<void> }> {
    const evidence = JSON.stringify(
      input.evidence.toSorted((a, b) =>
        a.referenceId.localeCompare(b.referenceId),
      ),
    );
    const binding =
      'v1.' +
      createHmac('sha256', this.bindingKey)
        .update(
          JSON.stringify([
            'ibeseech.registration.v1',
            this.environment,
            input.operationId,
            input.email,
            input.language,
            evidence,
          ]),
        )
        .digest('hex');
    const limit = BigInt(this.limit);
    const [reservation] = await this.client.$queryRaw<{ outcome: string }[]>`
      SELECT ibeseech.reserve_registration(${this.environment}, ${limit}, ${input.operationId}::uuid,
        ${binding}, ${input.language}, ${evidence}::jsonb) AS outcome
    `;
    switch (reservation?.outcome) {
      case 'received':
        return {};
      case 'unavailable':
        throw new ApplicationError('REGISTRATION_UNAVAILABLE');
      case 'capacity':
        throw new ApplicationError('REGISTRATION_CAPACITY_REACHED');
      case 'conflict':
        throw new ApplicationError('CONFLICT');
      case 'legal':
        throw new ApplicationError('VALIDATION_FAILED', {
          validationSection: 'body',
        });
      case 'reserved':
        break;
      default:
        throw new ApplicationError('DEPENDENCY_UNAVAILABLE');
    }
    return { completion: this.finish(input, limit, evidence, binding) };
  }

  private async finish(
    input: RegistrationInput,
    limit: bigint,
    evidence: string,
    binding: string,
  ) {
    const startedAt = performance.now();
    let stage: RegistrationFailureStage = 'provider-provisioning';
    const finish = async (
      disposition: 'verified' | 'duplicate' | 'reconcile',
      identity?: ProviderIdentity,
    ) => {
      stage = 'application-admission';
      const [result] = await this.client.$queryRaw<{ outcome: string }[]>`
        SELECT ibeseech.finish_registration(${this.environment}, ${limit}, ${input.operationId}::uuid,
          ${binding}, ${input.language}, ${evidence}::jsonb, ${disposition},
          ${identity?.issuer ?? null}::text, ${identity?.subject ?? null}::text) AS outcome
      `;
      if (result?.outcome !== 'received')
        throw new ApplicationError('DEPENDENCY_UNAVAILABLE');
    };
    try {
      const result = await this.provider.register(
        input.email,
        input.password,
        input.operationId,
        (providerStage) => {
          stage = providerStage;
        },
      );
      if (result.outcome === 'duplicate') {
        await finish('duplicate');
      } else {
        const identity = result.identity;
        if (
          identity.environment !== this.environment ||
          identity.method !== 'PASSWORD' ||
          !Number.isFinite(identity.expiresAt) ||
          identity.expiresAt <= this.now()
        ) {
          this.logger?.registrationFailed(
            'application-admission',
            'denied',
            performance.now() - startedAt,
          );
          await finish('reconcile');
        } else {
          await finish('verified', identity);
        }
      }
    } catch (error) {
      this.logger?.registrationFailed(
        stage,
        error instanceof ProviderFailure
          ? (error.diagnosticCategory ?? error.category)
          : 'unexpected',
        performance.now() - startedAt,
      );
      // An unavailable database leaves the original durable reservation for
      // expiration/reconciliation. Never replay or delete a provider identity here.
      await finish('reconcile').catch(() => undefined);
    }
  }
}
