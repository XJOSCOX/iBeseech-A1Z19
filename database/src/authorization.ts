import type { Prisma, PrismaClient } from '../generated/client/client.js';

export type PlatformRole = StaffRole | 'member';
type StaffRole = 'founder' | 'administrator' | 'moderator' | 'reviewer';

type Scope =
  | { readonly kind: 'global'; readonly id?: never }
  | {
      readonly kind:
        'region' | 'department' | 'case' | 'operation' | 'resource';
      readonly id: string;
    };

/**
 * Constructed by a trusted staff session service after MFA, never from an HTTP
 * request body or a member session. No issuer exists in the P4 member runtime.
 */
export interface StaffAuthorizationContext {
  readonly environment: 'local' | 'development' | 'staging' | 'production';
  readonly contextId: string;
}

interface ResourceOperation {
  readonly capabilityId: string;
  readonly resourceId: string;
  readonly ownerAccountId?: string;
  readonly effectUntil?: Date;
}

interface GrantTerms {
  readonly targetStaffId: string;
  readonly scope: Scope;
  readonly expiresAt?: Date;
  readonly mayDelegate: boolean;
}

type GrantRequest = GrantTerms &
  (
    | { readonly capabilityId: string; readonly packageVersionId?: never }
    | { readonly packageVersionId: string; readonly capabilityId?: never }
  );

type AccessResult<T> =
  | { readonly outcome: 'denied' }
  | { readonly outcome: 'authorized'; readonly result: T };

export class StaffAuthorizationStore {
  constructor(private readonly client: PrismaClient) {}

  /**
   * Perform the protected database operation immediately in the authorized
   * transaction. Do not perform remote side effects or hold the transaction
   * across requests. A thrown database operation rolls back its authorization
   * audit and data writes together.
   */
  withResource<T>(
    authority: StaffAuthorizationContext,
    request: ResourceOperation,
    operation: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<AccessResult<T>> {
    return this.client.$transaction(
      async (tx) => {
        const [decision] = await tx.$queryRaw<{ allowed: boolean }[]>`
          SELECT ibeseech.authorization_check(
            ${authority.environment}, ${authority.contextId}::uuid, ${request.capabilityId},
            ${request.resourceId}::uuid, ${request.ownerAccountId ?? null}::uuid,
            ${request.effectUntil ?? null}::timestamptz
          ) AS allowed
        `;
        if (decision?.allowed !== true) return { outcome: 'denied' };
        return { outcome: 'authorized', result: await operation(tx) };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async assignRole(
    authority: StaffAuthorizationContext,
    targetStaffId: string,
    role: Exclude<StaffRole, 'founder'>,
    active: boolean,
    roleExpiresAt?: Date,
  ): Promise<boolean> {
    const [status] = await this.client.$queryRaw<{ allowed: boolean }[]>`
      SELECT ibeseech.authorization_assign_role(
        ${authority.environment}, ${authority.contextId}::uuid,
        ${targetStaffId}::uuid, ${role}, ${active}, ${roleExpiresAt ?? null}::timestamptz
      ) AS allowed
    `;
    return status?.allowed === true;
  }

  async issueGrant(
    authority: StaffAuthorizationContext,
    request: GrantRequest,
  ): Promise<string | null> {
    const [result] = await this.client.$queryRaw<{ grant_id: string | null }[]>`
      SELECT ibeseech.authorization_issue_grant(
        ${authority.environment}, ${authority.contextId}::uuid, ${request.targetStaffId}::uuid,
        ${request.capabilityId ?? null}::text, ${request.packageVersionId ?? null}::uuid,
        ${request.scope.kind}, ${request.scope.id ?? null}::uuid,
        ${request.expiresAt ?? null}::timestamptz, ${request.mayDelegate}
      ) AS grant_id
    `;
    return result?.grant_id ?? null;
  }

  async revokeGrant(
    authority: StaffAuthorizationContext,
    grantId: string,
  ): Promise<boolean> {
    const [status] = await this.client.$queryRaw<{ allowed: boolean }[]>`
      SELECT ibeseech.authorization_revoke_grant(
        ${authority.environment}, ${authority.contextId}::uuid, ${grantId}::uuid
      ) AS allowed
    `;
    return status?.allowed === true;
  }

  async draftPackage(
    authority: StaffAuthorizationContext,
    key: string,
    scope: Scope,
    capabilities: readonly string[],
  ): Promise<string | null> {
    const [result] = await this.client.$queryRaw<
      { version_id: string | null }[]
    >`
      SELECT ibeseech.authorization_draft_package(
        ${authority.environment}, ${authority.contextId}::uuid, ${key},
        ${scope.kind}, ${scope.id ?? null}::uuid, ${capabilities}::text[]
      ) AS version_id
    `;
    return result?.version_id ?? null;
  }

  async publishPackage(
    authority: StaffAuthorizationContext,
    approvalId: string,
  ): Promise<boolean> {
    const [status] = await this.client.$queryRaw<{ allowed: boolean }[]>`
      SELECT ibeseech.authorization_publish_package(
        ${authority.environment}, ${authority.contextId}::uuid, ${approvalId}::uuid
      ) AS allowed
    `;
    return status?.allowed === true;
  }
}
