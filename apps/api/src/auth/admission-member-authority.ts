import type { DatabaseConnection } from '@ibeseech/database';
import type { ProviderIdentity } from './provider-contract.js';

export interface MemberAuthority {
  eligibleAccount(principal: ProviderIdentity): Promise<string | undefined>;
}

export class AdmissionMemberAuthority implements MemberAuthority {
  constructor(private readonly client: DatabaseConnection['client']) {}

  async eligibleAccount(
    principal: ProviderIdentity,
  ): Promise<string | undefined> {
    const [result] = await this.client.$queryRaw<
      { account_id: string | null }[]
    >`
      SELECT ibeseech.find_password_account(
        ${principal.environment}, ${principal.issuer}, ${principal.subject}
      ) AS account_id
    `;
    return result?.account_id ?? undefined;
  }
}
