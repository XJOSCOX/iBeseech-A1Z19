import { randomUUID } from 'node:crypto';
import { measurePerformance, startPerformanceStage } from '@ibeseech/database';
import { ApplicationError } from '../common/errors/application-error.js';
import type {
  AccountRouting,
  MemberAuthority,
} from './admission-member-authority.js';
import {
  ProviderFailure,
  type AuthenticationEnvironment,
  type PasswordProvider,
  type ProviderIdentity,
  type VerifiedGrant,
} from './provider-contract.js';
import {
  SessionCredentials,
  type CredentialPurpose,
} from './session-credentials.js';
import type {
  SessionRecord,
  SessionStore,
  SessionTransaction,
} from './session-store.js';

const day = 86_400_000;
const absoluteMs = 90 * day;
const idleMs = 30 * day;
const accessMs = 900_000;

export interface AuthAuditEvent {
  readonly reference: string;
  readonly reason:
    | 'provider-uncertain'
    | 'application-rejected-grant'
    | 'refresh-not-committed'
    | 'provider-revoke-pending'
    | 'local-revocation';
}

type Audit = (events: readonly AuthAuditEvent[]) => Promise<void>;
type AccountOperation = 'restore' | 'status' | 'refresh' | 'signout' | 'revoke';

function denied(): never {
  throw new ApplicationError('AUTHENTICATION_REQUIRED');
}

export function safeAuthError(error: unknown): ApplicationError {
  if (error instanceof ApplicationError) return error;
  startPerformanceStage('dependency')?.(error);
  if (error instanceof ProviderFailure) {
    if (error.category === 'denied')
      return new ApplicationError('AUTHENTICATION_REQUIRED');
    if (error.category === 'timeout')
      return new ApplicationError('DEPENDENCY_TIMEOUT');
  }
  return new ApplicationError('DEPENDENCY_UNAVAILABLE');
}

function deadline(record: Pick<SessionRecord, 'createdAt' | 'lastActivityAt'>) {
  return Math.min(
    record.createdAt + absoluteMs,
    record.lastActivityAt + idleMs,
  );
}

function revoked(record: SessionRecord): SessionRecord {
  return {
    ...record,
    state: 'revoked',
    sealedProvider: null,
    refreshReservation: null,
  };
}

function sameBinding(a: ProviderIdentity, b: ProviderIdentity): boolean {
  return (
    a.issuer === b.issuer &&
    a.subject === b.subject &&
    a.providerSessionId === b.providerSessionId &&
    a.environment === b.environment &&
    a.method === b.method
  );
}

export class MemberSessionService {
  constructor(
    private readonly provider: PasswordProvider,
    private readonly authority: MemberAuthority,
    private readonly store: SessionStore,
    private readonly credentials: SessionCredentials,
    private readonly audit: Audit,
    private readonly now = Date.now,
    private readonly environment: AuthenticationEnvironment = 'local',
    private readonly limitAccount?: (
      operation: AccountOperation,
      accountId: string,
    ) => void,
    private readonly refreshReservationMs = 5_000,
  ) {}

  private validGrant(grant: VerifiedGrant) {
    const { identity } = grant;
    if (
      identity.environment !== this.environment ||
      identity.method !== 'PASSWORD' ||
      !Number.isFinite(identity.expiresAt) ||
      identity.expiresAt <= this.now()
    )
      denied();
  }

  async signIn(email: string, password: string) {
    const id = randomUUID();
    let grant: VerifiedGrant;
    try {
      grant = await this.provider.password(email, password, id);
    } catch (error) {
      if (
        !(error instanceof ProviderFailure) ||
        error.category !== 'denied' ||
        error.grantMayExist
      ) {
        await this.audit([
          {
            reference: id,
            reason: 'provider-uncertain',
          },
        ]);
      }
      throw error;
    }
    try {
      this.validGrant(grant);
      const accountId = (await this.authority.routingAccount(grant.identity))
        ?.accountId;
      if (!accountId) denied();
      const now = this.now();
      const base: Pick<
        SessionRecord,
        'id' | 'accountId' | 'createdAt' | 'lastActivityAt'
      > = { id, accountId, createdAt: now, lastActivityAt: now };
      const issued = this.issue(base, grant);
      await this.store.transaction(async (tx) => {
        const sessions = await tx.forAccount(accountId);
        if (
          sessions.some((session) =>
            sameBinding(session.principal, grant.identity),
          )
        )
          denied();
        await tx.insert(issued.record);
      });
      return issued.response;
    } catch (error) {
      await this.audit([
        { reference: id, reason: 'application-rejected-grant' },
      ]);
      throw error;
    }
  }

  private issue(
    base: Pick<
      SessionRecord,
      'id' | 'accountId' | 'createdAt' | 'lastActivityAt'
    >,
    grant: VerifiedGrant,
  ) {
    const now = this.now();
    const accessUntil = Math.min(
      now + accessMs,
      deadline(base),
      grant.identity.expiresAt,
    );
    if (accessUntil <= now) denied();
    const access = this.credentials.create(base.id, 'access');
    const refresh = this.credentials.create(base.id, 'refresh');
    const record: SessionRecord = {
      id: base.id,
      accountId: base.accountId,
      createdAt: base.createdAt,
      lastActivityAt: base.lastActivityAt,
      principal: grant.identity,
      accessUntil,
      state: 'active',
      accessDigest: access.digest,
      refreshDigest: refresh.digest,
      sealedProvider: this.credentials.seal(base.id, grant.credentials),
      refreshReservation: null,
    };
    return {
      record,
      response: {
        accessToken: access.token,
        refreshToken: refresh.token,
        accessExpiresAt: new Date(accessUntil).toISOString(),
        sessionExpiresAt: new Date(deadline(base)).toISOString(),
        sessionId: base.id,
      },
    };
  }

  private async authenticated(
    tx: SessionTransaction,
    token: string,
    purpose: CredentialPurpose,
  ) {
    const id = this.credentials.identify(token);
    if (!id) return;
    const record = await tx.find(id);
    if (
      !record ||
      record.state !== 'active' ||
      record.principal.environment !== this.environment ||
      !this.credentials.matches(
        token,
        purpose === 'access' ? record.accessDigest : record.refreshDigest,
        purpose,
      )
    )
      return;
    const now = this.now();
    if (
      now >= deadline(record) ||
      (record.refreshReservation && now >= record.refreshReservation.until)
    ) {
      await tx.update(revoked(record));
      return;
    }
    if (purpose === 'access' && now >= record.accessUntil) return;
    return record;
  }

  async status(token: string, meaningfulActivity = false) {
    return (await this.sessionStatus(token, meaningfulActivity, true)).session;
  }

  async routingStatus(
    token: string,
    operation: 'restore' | 'status' = 'status',
  ) {
    return (await this.sessionStatus(token, false, false, operation)).session;
  }

  async startupAuthority<T>(
    token: string,
    assertResponseOpen: () => void,
    readContext: (
      routing: AccountRouting,
      owner: ReturnType<MemberSessionService['owner']>,
      session: ReturnType<MemberSessionService['sessionSummary']>,
    ) => Promise<T>,
  ) {
    const { record, routing } = await this.routedSession(
      token,
      false,
      'restore',
      assertResponseOpen,
    );
    assertResponseOpen();
    const context = await readContext(
      routing,
      this.owner(record),
      this.sessionSummary(record, routing),
    );
    assertResponseOpen();
    // The protected context routines independently enforce the live session.
    // Recheck once after their work, including for the session-only response.
    const current = await this.sessionFence(token, false);
    assertResponseOpen();
    if (
      current.id !== record.id ||
      current.accountId !== record.accountId ||
      current.accessDigest !== record.accessDigest
    )
      denied();
    return { session: this.sessionSummary(current, routing), context };
  }

  async onboardingOwner(token: string) {
    const record = await measurePerformance('authentication', () =>
      this.store.transaction((tx) => this.authenticated(tx, token, 'access')),
    );
    if (!record) denied();
    return this.owner(record);
  }

  /** Preliminary authority only. The gateway must finish atomic admission
   * with the same session, account and digest before attaching a socket. */
  async realtimeAdmissionOwner(token: string) {
    const observe = this.store.observeAccess?.bind(this.store);
    if (!observe) return this.onboardingOwner(token);
    const id = this.credentials.identify(token);
    if (!id) denied();
    const observation = await measurePerformance('authentication', () =>
      observe(id, this.environment, this.credentials.accessDigests(token)),
    );
    if (observation?.outcome === 'needs_locked_expiry_check')
      return this.onboardingOwner(token);
    if (observation?.outcome !== 'active') denied();
    return {
      accountId: observation.accountId,
      id,
      accessDigest: observation.accessDigest,
      environment: this.environment,
    };
  }

  private owner(record: SessionRecord) {
    return {
      accountId: record.accountId,
      id: record.id,
      accessDigest: record.accessDigest,
      environment: this.environment,
    };
  }

  private async sessionStatus(
    token: string,
    meaningfulActivity: boolean,
    memberOnly: boolean,
    operation?: 'restore' | 'status',
  ) {
    const { routing } = await this.routedSession(token, memberOnly, operation);
    const current = await this.sessionFence(token, meaningfulActivity);
    return { session: this.sessionSummary(current, routing) };
  }

  private async routedSession(
    token: string,
    memberOnly: boolean,
    operation?: 'restore' | 'status',
    assertResponseOpen?: () => void,
  ) {
    const record = await measurePerformance('authentication', () =>
      this.store.transaction((tx) => this.authenticated(tx, token, 'access')),
    );
    assertResponseOpen?.();
    if (!record) denied();
    if (operation) this.limitAccount?.(operation, record.accountId);
    const route = await this.authority.routingAccount(record.principal);
    assertResponseOpen?.();
    if (
      route?.accountId !== record.accountId ||
      (memberOnly &&
        (route.routing !== 'member_eligible' ||
          (await this.authority.eligibleAccount(record.principal)) !==
            record.accountId))
    )
      denied();
    return { record, routing: route.routing };
  }

  private async sessionFence(token: string, meaningfulActivity: boolean) {
    const current = await measurePerformance('session_fence', () =>
      this.store.transaction(async (tx) => {
        const current = await this.authenticated(tx, token, 'access');
        if (!current) return;
        if (!meaningfulActivity) return current;
        const touched = { ...current, lastActivityAt: this.now() };
        await tx.update(touched);
        return touched;
      }),
    );
    if (!current) denied();
    return current;
  }

  private sessionSummary(current: SessionRecord, routing: AccountRouting) {
    return {
      accountId: current.accountId,
      sessionId: current.id,
      state: 'active' as const,
      routing,
      sessionExpiresAt: new Date(deadline(current)).toISOString(),
    };
  }

  async refresh(token: string) {
    const reservationId = randomUUID();
    const reserved = await this.store.transaction(async (tx) => {
      const record = await this.authenticated(tx, token, 'refresh');
      if (!record || !record.sealedProvider) return;
      this.limitAccount?.('refresh', record.accountId);
      if (record.refreshReservation) return 'busy' as const;
      await tx.update({
        ...record,
        refreshReservation: {
          id: reservationId,
          until: this.now() + this.refreshReservationMs,
        },
      });
      return { record, custody: record.sealedProvider };
    });
    if (reserved === 'busy') throw new ApplicationError('TRANSACTION_CONFLICT');
    if (!reserved) denied();
    const { record, custody } = reserved;
    try {
      if (
        (await this.authority.routingAccount(record.principal))?.accountId !==
        record.accountId
      )
        denied();
      const oldCredentials = this.credentials.open(record.id, custody);
      const grant = await this.provider.refresh(
        oldCredentials.refreshToken,
        reservationId,
      );
      this.validGrant(grant);
      if (
        !sameBinding(record.principal, grant.identity) ||
        oldCredentials.refreshToken === grant.credentials.refreshToken ||
        (await this.authority.routingAccount(grant.identity))?.accountId !==
          record.accountId
      )
        denied();

      return await this.store.transaction(async (tx) => {
        const current = await tx.find(record.id);
        if (
          !current ||
          current.state !== 'active' ||
          current.refreshReservation?.id !== reservationId ||
          this.now() >= current.refreshReservation.until ||
          this.now() >= deadline(current)
        )
          denied();
        const issued = this.issue(current, grant);
        await tx.update(issued.record);
        return issued.response;
      });
    } catch (error) {
      try {
        await this.store.transaction(async (tx) => {
          const current = await tx.find(record.id);
          if (
            current?.state === 'active' &&
            current.refreshReservation?.id === reservationId
          ) {
            await tx.update(revoked(current));
          }
        });
      } finally {
        await this.audit([
          {
            reference: reservationId,
            reason: 'refresh-not-committed',
          },
        ]);
      }
      throw error;
    }
  }

  async signOut(token: string, allDevices: boolean): Promise<void> {
    const records = await this.store.transaction(async (tx) => {
      const current = await this.authenticated(tx, token, 'access');
      if (!current) return;
      this.limitAccount?.(allDevices ? 'revoke' : 'signout', current.accountId);
      const active = allDevices
        ? (await tx.forAccount(current.accountId)).filter(
            (record) =>
              record.state === 'active' &&
              record.principal.environment === this.environment,
          )
        : [current];
      for (const record of active) await tx.update(revoked(record));
      return active;
    });
    if (!records) denied();
    const pending = await Promise.all(
      records.map(async (record): Promise<AuthAuditEvent | undefined> => {
        try {
          if (record.sealedProvider) {
            await this.provider.revoke(
              this.credentials.open(record.id, record.sealedProvider),
              record.id,
            );
          }
        } catch {
          return {
            reference: record.id,
            reason: 'provider-revoke-pending',
          };
        }
      }),
    );
    const failures = pending.filter((event) => event !== undefined);
    if (failures.length) await this.audit(failures);
  }
}
