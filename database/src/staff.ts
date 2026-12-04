import { Pool } from 'pg';
import { createHmac, randomBytes } from 'node:crypto';
import {
  readStaffCapacity,
  staffAuthorizationCodeDigest,
  type DatabaseRuntimeDeadlines,
  type StaffRegistrationPolicy,
} from '@ibeseech/configuration/server';
import { URL } from 'node:url';
import { poolOptions } from './configuration.js';
import { assertDevelopmentStaffTarget } from './development-runtime.js';
import {
  hashStaffPassword,
  staffEmail,
  staffToken,
  StaffCrypto,
  validStaffPassword,
  verifyStaffPassword,
} from './staff-crypto.js';

export { staffToken, StaffCrypto } from './staff-crypto.js';

export function staffDatabaseSigningKey(custodyKey: string) {
  return createHmac('sha256', Buffer.from(custodyKey, 'base64url'))
    .update('ibeseech-staff-database-v1')
    .digest();
}
const opaque = /^[A-Za-z0-9_-]{43}$/;
const staffRole = /^(administrator|moderator|reviewer)$/;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const denied = { ok: false } as const;

function normalizedStaffName(input: unknown) {
  const name = typeof input === 'string' ? input.trim() : '';
  return name && name.length <= 100 && !/\p{Cc}/u.test(name) ? name : undefined;
}

interface StaffOptions {
  readonly environment?: 'local' | 'development';
  readonly databaseUrl: string;
  readonly databaseRuntimeDeadlines?: DatabaseRuntimeDeadlines;
  readonly key: string;
  readonly tokenSeconds: number;
  readonly idleSeconds: number;
  readonly lifetimeSeconds: number;
  readonly staffRegistration?: StaffRegistrationPolicy;
  readonly staffCapacity?: ReturnType<typeof readStaffCapacity>;
  readonly memberEmail?:
    | {
        readonly issuer: string;
        readonly lookup: (subject: string) => Promise<string | null>;
      }
    | undefined;
  readonly registration?: {
    readonly maximum?: number | undefined;
    readonly available: boolean;
  };
}

interface Reply {
  readonly ok: boolean;
  readonly limited?: boolean;
  readonly role?: string;
  readonly staff?: string;
  readonly recent?: boolean;
  readonly locked?: boolean;
  readonly lockRemainingMs?: number;
  readonly mfaRemainingMs?: number;
  readonly supportsMfaRenewal?: boolean;
  readonly setup?: boolean;
  readonly profileRequired?: boolean;
  readonly showRecovery?: boolean;
  readonly sealed?: string;
  readonly password_hash?: string;
  readonly stage?: string;
}

export class StaffGateway {
  private readonly pool: Pool;
  readonly crypto: StaffCrypto;
  private readonly databaseKey: Buffer;
  private readonly policy: {
    mode: string;
    limits: ReturnType<typeof readStaffCapacity>;
  };
  private dummy?: Promise<string>;
  private passwordJobs = 0;
  private closing?: Promise<void>;

  constructor(private readonly options: StaffOptions) {
    this.crypto = new StaffCrypto(options.key);
    const url = new URL(options.databaseUrl);
    const hosted = options.environment === 'development';
    if (hosted) assertDevelopmentStaffTarget(url);
    const connection =
      hosted || options.databaseRuntimeDeadlines
        ? poolOptions(url, options.databaseRuntimeDeadlines)
        : {
            connectionString: options.databaseUrl,
            statement_timeout: 3_000,
            lock_timeout: 1_000,
            idle_in_transaction_session_timeout: 3_000,
          };
    this.databaseKey = staffDatabaseSigningKey(options.key);
    this.policy = {
      mode: options.staffRegistration?.mode ?? 'invite_only',
      limits: options.staffCapacity ?? readStaffCapacity({}),
    };
    this.pool = new Pool({
      ...connection,
      max: 4,
      connectionTimeoutMillis: 2_000,
    });
    this.pool.on('error', () => undefined);
  }

  close(): Promise<void> {
    return (this.closing ??= this.pool.end());
  }

  async claimSignedRequest(claim: {
    client: string;
    keyId: string;
    nonce: string;
    signedAt: number;
  }) {
    return (await this.databaseCommand('claim', claim)).ok;
  }

  private async databaseCommand<Result extends { ok: boolean }>(
    operation: string,
    args: Record<string, unknown> = {},
  ): Promise<Result | typeof denied> {
    const request = JSON.stringify({
      environment: this.options.environment ?? 'local',
      operation,
      args,
      policy: this.policy,
      time: Math.floor(Date.now() / 1000),
      nonce: randomBytes(16).toString('hex'),
    });
    const mac = createHmac('sha256', this.databaseKey)
      .update(request)
      .digest('hex');
    const { rows } = await this.pool.query<{ result: Result }>(
      'SELECT ibeseech.staff_database_command($1,$2) AS result',
      [request, mac],
    );
    return rows[0]?.result ?? denied;
  }

  private call(action: string, input: Record<string, unknown>): Promise<Reply> {
    return this.databaseCommand<Reply>('staff', { action, input });
  }

  async enroll(
    email: string,
    password: string,
    invitation: string,
    browser: string,
  ) {
    const address = staffEmail(email);
    if (
      !address ||
      !validStaffPassword(password) ||
      !opaque.test(invitation) ||
      this.passwordJobs >= 4
    )
      return denied;
    this.passwordJobs++;
    try {
      const codeDigest = staffAuthorizationCodeDigest(invitation);
      const configuredRole =
        codeDigest && this.options.staffRegistration?.roleForCode(codeDigest);
      if (configuredRole) {
        if (
          !(await this.databaseCommand('code.check', { digest: codeDigest })).ok
        )
          return denied;
      }
      const identity = {
        email: this.crypto.digest('email', address),
        invitation: this.crypto.digest(
          'invitation',
          configuredRole ? staffToken() : invitation,
        ),
      };
      if (!configuredRole && !(await this.call('enroll_lookup', identity)).ok)
        return denied;
      const token = staffToken();
      const factor = this.crypto.factor();
      const input = {
        ...identity,
        password_hash: await hashStaffPassword(password),
        browser: this.crypto.digest('browser', browser),
        sealed: factor.sealed,
        next: this.crypto.digest('challenge', token),
      };
      const result = configuredRole
        ? await this.databaseCommand('code.register', {
            digest: codeDigest,
            role: configuredRole,
            input,
          })
        : await this.call('enroll', input);
      return result.ok
        ? { ok: true as const, token, setupKey: factor.setupKey }
        : denied;
    } finally {
      this.passwordJobs--;
    }
  }

  async registrationMode(): Promise<StaffRegistrationPolicy['mode']> {
    const result = await this.databaseCommand<{
      ok: boolean;
      mode?: StaffRegistrationPolicy['mode'];
    }>('mode');
    return 'mode' in result ? (result.mode ?? 'closed') : 'closed';
  }

  async applyForStaff(name: string, email: string) {
    const address = staffEmail(email);
    const displayName = normalizedStaffName(name);
    if (!address || !displayName) return denied;
    return this.databaseCommand('apply', {
      email: this.crypto.digest('email', address),
      sealed: this.crypto.sealContact(
        { name: displayName, email: address },
        'application',
      ),
    });
  }

  async password(email: string, password: string, browser: string) {
    const address = staffEmail(email);
    if (
      !address ||
      !password ||
      Buffer.byteLength(password) > 128 ||
      this.passwordJobs >= 4
    )
      return denied;
    this.passwordJobs++;
    try {
      const emailKey = this.crypto.digest('email', address);
      const lookup: Reply = await this.call('password_lookup', {
        email: emailKey,
      });
      if (lookup.limited) return denied;
      this.dummy ??= hashStaffPassword(staffToken());
      const hash = lookup.password_hash ?? (await this.dummy);
      if (!(await verifyStaffPassword(password, hash)) || !lookup.ok) {
        await this.call('password_failure', {});
        return denied;
      }
      const token = staffToken();
      const result: Reply = await this.call('password_complete', {
        email: emailKey,
        proof: hash,
        browser: this.crypto.digest('browser', browser),
        next: this.crypto.digest('challenge', token),
      });
      return result.ok
        ? {
            ok: true as const,
            token,
            setupKey: result.sealed
              ? this.crypto.setupKey(result.sealed)
              : undefined,
          }
        : denied;
    } finally {
      this.passwordJobs--;
    }
  }

  private challenge(token: string, browser: string) {
    return {
      challenge: this.crypto.digest('challenge', token),
      browser: this.crypto.digest('browser', browser),
    };
  }

  async verify(token: string, browser: string, code: string) {
    if (!opaque.test(token)) return denied;
    const challenge = this.challenge(token, browser);
    const result: Reply = await this.call('factor_lookup', challenge);
    if (!result.ok || !result.sealed) return denied;
    const step = this.crypto.verifyFactor(result.sealed, code);
    if (step === undefined) {
      await this.call('factor_failure', {});
      return denied;
    }
    const gateway = staffToken();
    const codes =
      result.stage === 'mfa' && !result.showRecovery
        ? []
        : this.crypto.recoveryCodes();
    const complete = await this.call('factor_complete', {
      ...challenge,
      step,
      next: this.crypto.digest('challenge', gateway),
      codes: codes.map((value) => this.crypto.digest('recovery', value)),
      ttl: this.options.tokenSeconds,
    });
    return complete.ok ? { ok: true as const, gateway, codes } : denied;
  }

  async recover(token: string, browser: string, code: string) {
    if (!opaque.test(token) || !/^[A-Za-z0-9_-]{22}$/.test(code)) return denied;
    const factor = this.crypto.factor();
    const replacement = staffToken();
    const result = await this.call('recover', {
      ...this.challenge(token, browser),
      code: this.crypto.digest('recovery', code),
      sealed: factor.sealed,
      next: this.crypto.digest('challenge', replacement),
    });
    return result.ok
      ? { ok: true as const, token: replacement, setupKey: factor.setupKey }
      : denied;
  }

  redeem(token: string, browser: string, acknowledged = false) {
    return this.finishOnboarding(
      acknowledged ? 'profile.acknowledge' : 'redeem',
      token,
      browser,
    );
  }

  completeProfile(token: string, browser: string, name: string, email: string) {
    const displayName = normalizedStaffName(name);
    const address = staffEmail(email);
    if (!displayName || !address) return Promise.resolve(denied);
    return this.finishOnboarding('profile.complete', token, browser, {
      email: this.crypto.digest('email', address),
      profile: this.crypto.sealContact(
        { name: displayName, email: address },
        'profile',
      ),
    });
  }

  private async finishOnboarding(
    operation: string,
    token: string,
    browser: string,
    fields: Record<string, string> = {},
  ) {
    if (!opaque.test(token)) return denied;
    const session = staffToken();
    const result = await this.call(operation, {
      ...fields,
      ...this.challenge(token, browser),
      next: this.crypto.digest('session', session),
      idle: this.options.idleSeconds,
      lifetime: this.options.lifetimeSeconds,
    });
    return result.ok
      ? { ok: true as const, session, lifetime: this.options.lifetimeSeconds }
      : { ...denied, profileRequired: result.profileRequired === true };
  }

  private sessionKey(token: string) {
    return this.crypto.digest('session', token);
  }

  async session(token: string, touch = false): Promise<Reply> {
    if (!opaque.test(token)) return denied;
    const result: Reply = await this.call('session', {
      session: this.sessionKey(token),
      touch,
    });
    return result.ok && typeof result.mfaRemainingMs === 'number'
      ? { ...result, supportsMfaRenewal: true }
      : result;
  }

  async renewMfa(token: string, code: string) {
    if (!opaque.test(token) || !/^\d{6}$/.test(code)) return denied;
    const session = this.sessionKey(token);
    const result = await this.databaseCommand<{ ok: boolean; sealed?: string }>(
      'mfa.renew.lookup',
      { session },
    );
    if (!result.ok || !('sealed' in result) || !result.sealed) return denied;
    const step = this.crypto.verifyFactor(result.sealed, code);
    if (step === undefined) return denied;
    const confirmed = await this.databaseCommand('mfa.renew.complete', {
      session,
      sealed: result.sealed,
      step,
    });
    return { ok: confirmed.ok };
  }

  signOut(token: string, all: boolean) {
    if (!opaque.test(token)) return Promise.resolve(denied);
    return this.call(all ? 'signout_all' : 'signout', {
      session: this.sessionKey(token),
    });
  }

  async invite(
    token: string,
    email: string,
    role: string,
    department?: string,
    expiresHours?: number,
  ) {
    const address = staffEmail(email);
    if (
      !address ||
      (expiresHours !== undefined &&
        (!Number.isInteger(expiresHours) ||
          expiresHours < 1 ||
          expiresHours > 168)) ||
      !staffRole.test(role) ||
      !opaque.test(token) ||
      (department && !uuid.test(department))
    )
      return denied;
    const invitation = staffToken();
    const result = await this.call('invite', {
      session: this.sessionKey(token),
      email: this.crypto.digest('email', address),
      role,
      department,
      expiresHours,
      next: this.crypto.digest('invitation', invitation),
    });
    return result.ok ? { ok: true as const, invitation } : denied;
  }

  disable(token: string, target: string) {
    if (!opaque.test(token) || !uuid.test(target))
      return Promise.resolve(denied);
    return this.call('disable', { session: this.sessionKey(token), target });
  }

  revokeInvitation(token: string, invitation: string) {
    if (!opaque.test(token) || !opaque.test(invitation))
      return Promise.resolve(denied);
    return this.call('revoke_invitation', {
      session: this.sessionKey(token),
      invitation: this.crypto.digest('invitation', invitation),
    });
  }

  async admin(
    token: string,
    operation: string,
    input: Record<string, unknown> = {},
  ): Promise<{ ok: boolean } & Record<string, unknown>> {
    if (!opaque.test(token)) return denied;
    const session = this.sessionKey(token);
    const registration = {
      maximum: this.options.registration?.maximum ?? null,
      available: this.options.registration?.available ?? false,
    };
    if (operation === 'navigation') {
      const navigation = await this.databaseCommand<{
        ok: boolean;
        areas?: string[];
      }>('navigation', { session, ...registration });
      if (!navigation.ok || !navigation.areas) return navigation;
      const [onboarding, discovery, location, markets] = await Promise.all([
        this.databaseCommand('onboarding', {
          session,
          action: 'onboarding.state',
          input: {},
        }),
        this.databaseCommand('discovery', {
          session,
          action: 'discovery.state',
          input: {},
        }),
        this.databaseCommand('discovery', {
          session,
          action: 'location.state',
          input: {},
        }),
        this.databaseCommand('discovery', {
          session,
          action: 'market.access',
          input: {},
        }),
      ]);
      return {
        ...navigation,
        areas: [
          ...navigation.areas,
          ...(onboarding.ok ? ['onboarding'] : []),
          ...(discovery.ok ? ['discovery'] : []),
          ...(location.ok ? ['location'] : []),
          ...(markets.ok ? ['markets'] : []),
        ],
      };
    }
    if (operation === 'capacity.view' || operation === 'capacity.save')
      return this.databaseCommand('capacity', {
        session,
        action: operation,
        input,
      });
    if (operation.startsWith('account.'))
      return this.account(token, operation.slice(8), input);
    if (operation === 'staff.applications') {
      const offset =
        typeof input.offset === 'number' && Number.isSafeInteger(input.offset)
          ? Math.min(1_000_000, Math.max(0, input.offset))
          : 0;
      const result = await this.databaseCommand<{
        ok: boolean;
        rows?: { id: string; sealed: string; appliedAt: string }[];
      }>('applications', { session, offset });
      return result.ok && 'rows' in result
        ? {
            ok: true,
            rows:
              result.rows?.map(({ id, sealed, appliedAt }) => ({
                id,
                appliedAt,
                ...this.crypto.openContact(sealed, 'application'),
              })) ?? [],
          }
        : result.ok
          ? { ok: true, rows: [] }
          : denied;
    }
    if (operation.startsWith('onboarding.'))
      return this.databaseCommand('onboarding', {
        session,
        action: operation,
        input,
      });
    if (
      operation.startsWith('discovery.') ||
      operation.startsWith('location.') ||
      operation.startsWith('market.')
    )
      return this.databaseCommand('discovery', {
        session,
        action: operation,
        input,
      });
    if (operation === 'member.identity')
      return this.memberIdentity(token, session, input.id);
    if (
      operation.startsWith('member.') ||
      operation.startsWith('registration.')
    )
      return this.databaseCommand('member', {
        session,
        action: operation,
        input,
        ...registration,
      });
    try {
      const query = typeof input.query === 'string' ? input.query : '';
      const email = staffEmail(query);
      const directory =
        operation === 'staff.list' || operation === 'staff.detail';
      const result = await this.databaseCommand<{
        ok: boolean;
        rows?: Record<string, unknown>[];
        staff?: Record<string, unknown>;
      }>(directory ? 'staff.directory' : 'admin', {
        session,
        action: operation,
        input: {
          ...input,
          query: email ? '@' : query,
          emailDigest: email ? this.crypto.digest('email', email) : undefined,
        },
      });
      if (!directory || !result.ok) return result;
      const project = ({ contactSealed, ...staff }: Record<string, unknown>) =>
        typeof contactSealed === 'string'
          ? { ...staff, ...this.crypto.openContact(contactSealed, 'profile') }
          : staff;
      if (result.rows) return { ...result, rows: result.rows.map(project) };
      return result.staff
        ? { ...result, staff: project(result.staff) }
        : result;
    } catch (error) {
      if (
        error instanceof Error &&
        'constraint' in error &&
        error.constraint === 'staff_capacity_limit'
      )
        return denied;
      throw error;
    }
  }

  private async memberIdentity(
    token: string,
    session: string,
    id: unknown,
  ): Promise<{ ok: boolean } & Record<string, unknown>> {
    if (typeof id !== 'string' || !uuid.test(id)) return denied;
    const startedAt = Date.now();
    const provider = this.options.memberEmail;
    const result = await this.databaseCommand<{
      ok: boolean;
      name: string | null;
      lastSignInAt: string | null;
      providerSubject: string | null;
      remainingMs: number;
    }>('member.identity', { session, id, issuer: provider?.issuer });
    if (!result.ok) return result;
    if (!('remainingMs' in result) || typeof result.remainingMs !== 'number')
      return denied;
    const { name, lastSignInAt, providerSubject, remainingMs } = result;
    let email: string | null = null;
    let validFor = remainingMs;
    if (provider && providerSubject && uuid.test(providerSubject)) {
      email = await provider.lookup(providerSubject).catch(() => null);
      const active = await this.session(token);
      if (!active.ok)
        return active.locked ? { ok: false, locked: true } : denied;
      if (active.role !== 'founder') return denied;
      if (!active.recent) return { ok: false, error: 'recent_mfa_required' };
      validFor = Math.min(
        validFor - (Date.now() - startedAt),
        active.mfaRemainingMs ?? 0,
        active.lockRemainingMs ?? 0,
      );
    } else {
      validFor -= Date.now() - startedAt;
    }
    return validFor > 0
      ? { ok: true, name, email, lastSignInAt, remainingMs: validFor }
      : { ok: false, error: 'recent_mfa_required' };
  }

  private async account(
    token: string,
    operation: string,
    input: Record<string, unknown>,
  ): Promise<{ ok: boolean } & Record<string, unknown>> {
    const command = (action: string, args: Record<string, unknown> = {}) =>
      this.databaseCommand<{ ok: boolean } & Record<string, unknown>>(
        'account',
        {
          session: this.sessionKey(token),
          action,
          input: args,
        },
      );
    if (operation === 'profile') {
      const result = await command(operation);
      if (!result.ok || !('sealed' in result)) return denied;
      return {
        ok: true,
        role: result.role,
        recent: result.recent,
        contact:
          typeof result.sealed === 'string'
            ? this.crypto.openContact(result.sealed, 'profile')
            : null,
      };
    }
    if (operation === 'profile.save') {
      const name = normalizedStaffName(input.name);
      const email =
        typeof input.email === 'string' ? staffEmail(input.email) : undefined;
      if (!name || !email) return denied;
      return command(operation, {
        email: this.crypto.digest('email', email),
        sealed: this.crypto.sealContact({ name, email }, 'profile'),
      });
    }
    if (operation === 'sessions') return command(operation);
    if (
      operation === 'session.revoke' &&
      typeof input.context === 'string' &&
      uuid.test(input.context)
    )
      return command(operation, { context: input.context });
    if (
      operation !== 'password.change' ||
      typeof input.current !== 'string' ||
      typeof input.next !== 'string' ||
      !input.current ||
      Buffer.byteLength(input.current) > 128 ||
      !validStaffPassword(input.next) ||
      input.current === input.next ||
      this.passwordJobs >= 4
    )
      return denied;
    this.passwordJobs++;
    try {
      const result = await command('password.lookup');
      if (
        !result.ok ||
        !('passwordHash' in result) ||
        typeof result.passwordHash !== 'string' ||
        !(await verifyStaffPassword(input.current, result.passwordHash))
      )
        return denied;
      return command('password.change', {
        proof: result.passwordHash,
        next: await hashStaffPassword(input.next),
      });
    } finally {
      this.passwordJobs--;
    }
  }
}
