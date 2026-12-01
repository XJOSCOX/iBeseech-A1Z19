import type { DatabaseConnection } from '@ibeseech/database';
import type { ProviderIdentity } from './provider-contract.js';

export type AccountRouting =
  | 'legal_required'
  | 'onboarding_required'
  | 'ineligible'
  | 'dashboard_ready'
  | 'member_eligible';

interface AccountRoute {
  readonly accountId: string;
  readonly routing: AccountRouting;
}

export interface MemberAuthority {
  eligibleAccount(principal: ProviderIdentity): Promise<string | undefined>;
  routingAccount(
    principal: ProviderIdentity,
  ): Promise<AccountRoute | undefined>;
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

  async routingAccount(
    principal: ProviderIdentity,
  ): Promise<AccountRoute | undefined> {
    const [result] = await this.client.$queryRaw<AccountRoute[]>`
      SELECT account_id AS "accountId", routing FROM ibeseech.password_account_routing(
        ${principal.environment}, ${principal.issuer}, ${principal.subject}
      )
    `;
    switch (result?.routing) {
      case 'legal_required':
      case 'onboarding_required':
      case 'ineligible':
      case 'dashboard_ready':
      case 'member_eligible':
        return result;
    }
  }
}
