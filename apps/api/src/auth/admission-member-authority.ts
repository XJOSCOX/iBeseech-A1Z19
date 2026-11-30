import { randomUUID } from 'node:crypto';
import {
  admitLocalTester,
  withAuthorizedAccountScope,
  type DatabaseConnection,
} from '@ibeseech/database';
import type { ProviderIdentity } from './provider-contract.js';

export interface MemberAuthority {
  eligibleAccount(principal: ProviderIdentity): Promise<string | undefined>;
}

/** Existing identities only. An absent environment ceiling prevents any new
 * admission, even with an enabled synthetic admission policy. */
export class AdmissionMemberAuthority implements MemberAuthority {
  constructor(
    private readonly client: DatabaseConnection['client'],
    private readonly requiredPolicyReferences: () => Promise<readonly string[]>,
    private readonly now = Date.now,
  ) {}

  async eligibleAccount(
    principal: ProviderIdentity,
  ): Promise<string | undefined> {
    const result = await admitLocalTester(
      this.client,
      {
        issuer: principal.issuer,
        subject: principal.subject,
        environment: principal.environment,
        method: principal.method,
        anonymous: false,
        verified: true,
      },
      { operationId: randomUUID(), language: '', evidence: [] },
    );
    if (result.outcome !== 'existing') return;
    const references = [...new Set(await this.requiredPolicyReferences())];
    if (!references.length) return;
    return withAuthorizedAccountScope(
      this.client,
      result.accountId,
      async (tx) => {
        const now = new Date(this.now());
        const account = await tx.account.findFirst({
          where: {
            id: result.accountId,
            lifecycle: 'ACTIVE',
            eligible: true,
            onboardingCompletedAt: { lte: now },
            restrictions: {
              none: {
                startsAt: { lte: now },
                OR: [{ endsAt: null }, { endsAt: { gt: now } }],
              },
            },
          },
          select: {
            id: true,
            receipts: {
              where: { referenceId: { in: references } },
              select: { referenceId: true },
            },
          },
        });
        if (account?.receipts.length === references.length) return account.id;
      },
    );
  }
}
