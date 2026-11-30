import type { Prisma, PrismaClient } from '../generated/client/client.js';

// Created by a trusted authentication boundary after validating the provider
// principal. These fields must never be copied from a public request body.
export interface VerifiedAdmissionPrincipal {
  readonly issuer: string;
  readonly subject: string;
  readonly environment: string;
  readonly method: string;
  readonly anonymous: boolean;
  readonly verified: boolean;
}

export interface AdmissionEvidence {
  readonly referenceId: string;
  readonly digest: string;
  readonly kind: 'ACCEPTANCE' | 'ACKNOWLEDGMENT';
}

export interface LocalAdmissionRequest {
  readonly operationId: string;
  readonly environmentMaximum?: number;
  readonly language: string;
  readonly evidence: readonly AdmissionEvidence[];
  readonly provisioningReference?: string;
}

export type AdmissionResult =
  | { outcome: 'admitted' | 'retry' | 'existing'; accountId: string }
  | {
      outcome:
        | 'denied'
        | 'conflict'
        | 'admission-unavailable'
        | 'capacity-reached'
        | 'legal-evidence-invalid';
    };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readLimit(value: number | undefined): bigint | null {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0
    ? BigInt(value)
    : null;
}

/** No controller, provider operation, or member access is established here. */
export async function admitLocalTester(
  client: PrismaClient,
  principal: VerifiedAdmissionPrincipal,
  request: LocalAdmissionRequest,
): Promise<AdmissionResult> {
  if (
    principal.verified !== true ||
    principal.anonymous !== false ||
    principal.environment !== 'local' ||
    principal.method !== 'PASSWORD' ||
    !principal.issuer.trim() ||
    !principal.subject.trim() ||
    !uuid.test(request.operationId) ||
    (request.provisioningReference !== undefined &&
      !uuid.test(request.provisioningReference))
  ) {
    return { outcome: 'denied' };
  }

  return client.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT
        set_config('ibeseech.request_issuer', ${principal.issuer}, true),
        set_config('ibeseech.request_subject', ${principal.subject}, true),
        set_config('ibeseech.request_environment', ${principal.environment}, true),
        set_config('ibeseech.request_method', ${principal.method}, true)`;
      const [result] = await tx.$queryRaw<
        {
          outcome: AdmissionResult['outcome'];
          admitted_account_id: string | null;
        }[]
      >`SELECT * FROM ibeseech.admit_local_tester(
        ${request.operationId}::uuid, ${readLimit(request.environmentMaximum)}::bigint,
        ${request.language}::text, ${JSON.stringify(request.evidence)}::jsonb,
        ${request.provisioningReference ?? null}::uuid
      )`;
      if (!result) throw new Error('Missing admission result.');
      const { outcome, admitted_account_id: accountId } = result;
      switch (outcome) {
        case 'admitted':
        case 'retry':
        case 'existing':
          if (accountId) return { outcome, accountId };
          break;
        case 'denied':
        case 'conflict':
        case 'admission-unavailable':
        case 'capacity-reached':
        case 'legal-evidence-invalid':
          if (!accountId) return { outcome };
      }
      throw new Error('Invalid admission result.');
    },
    { isolationLevel: 'ReadCommitted' },
  );
}

/** The caller supplies an account ID only after server authorization. */
export function withAuthorizedAccountScope<T>(
  client: PrismaClient,
  accountId: string,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  if (!uuid.test(accountId))
    throw new Error('Invalid authorized account scope.');
  return client.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('ibeseech.request_account_id', ${accountId}, true)`;
    return operation(tx);
  });
}
