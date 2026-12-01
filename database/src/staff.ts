import { Pool } from 'pg';
import {
  readStaffCapacity,
  staffAuthorizationCodeDigest,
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
  readonly key: string;
  readonly tokenSeconds: number;
  readonly idleSeconds: number;
  readonly lifetimeSeconds: number;
  readonly staffRegistration?: StaffRegistrationPolicy;
  readonly staffCapacity?: ReturnType<typeof readStaffCapacity>;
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
  private dummy?: Promise<string>;
  private passwordJobs = 0;

  constructor(private readonly options: StaffOptions) {
    this.crypto = new StaffCrypto(options.key);
    const url = new URL(options.databaseUrl);
    const hosted = options.environment === 'development';
    if (hosted) assertDevelopmentStaffTarget(url);
    const connection = hosted
      ? poolOptions(url)
      : { connectionString: options.databaseUrl };
    const policy = JSON.stringify({
      mode: options.staffRegistration?.mode ?? 'invite_only',
      limits: options.staffCapacity ?? readStaffCapacity({}),
    });
    this.pool = new Pool({
      ...connection,
      onConnect: async (client) => {
        if ('onConnect' in connection) await connection.onConnect?.(client);
        await client.query(
          "SELECT set_config('ibeseech.staff_policy',$1,false)",
          [policy],
        );
      },
      max: 4,
      connectionTimeoutMillis: 2_000,
      statement_timeout: 3_000,
      lock_timeout: 1_000,
      idle_in_transaction_session_timeout: 3_000,
    });
    this.pool.on('error', () => undefined);
  }

  close() {
    return this.pool.end();
  }

  async claimSignedRequest(claim: {
    client: string;
    keyId: string;
    nonce: string;
    signedAt: number;
  }) {
    if (this.options.environment !== 'development') return false;
    const { rows } = await this.pool.query<{ accepted: boolean }>(
      'SELECT ibeseech.claim_staff_request_nonce($1,$2,$3,$4) AS accepted',
      [claim.client, claim.keyId, claim.nonce, claim.signedAt],
    );
    return rows[0]?.accepted === true;
  }

  private async call(
    operation: string,
    input: Record<string, unknown>,
  ): Promise<Reply> {
    const { rows } = await this.pool.query<{ result: Reply }>(
      'SELECT ibeseech.staff_api($1, $2, $3::jsonb) AS result',
      [this.options.environment ?? 'local', operation, JSON.stringify(input)],
    );
    return rows[0]?.result ?? denied;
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
        const lookup = await this.pool.query<{ accepted: boolean }>(
          'SELECT ibeseech.staff_check_registration_code($1,$2) AS accepted',
          [this.options.environment ?? 'local', codeDigest],
        );
        if (lookup.rows[0]?.accepted !== true) return denied;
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
        ? ((
            await this.pool.query<{ result: Reply }>(
              'SELECT ibeseech.staff_register_with_code($1,$2,$3,$4::jsonb) AS result',
              [
                this.options.environment ?? 'local',
                codeDigest,
                configuredRole,
                JSON.stringify(input),
              ],
            )
          ).rows[0]?.result ?? denied)
        : await this.call('enroll', input);
      return result.ok
        ? { ok: true as const, token, setupKey: factor.setupKey }
        : denied;
    } finally {
      this.passwordJobs--;
    }
  }

  async registrationMode(): Promise<StaffRegistrationPolicy['mode']> {
    const { rows } = await this.pool.query<{
      mode: StaffRegistrationPolicy['mode'];
    }>('SELECT ibeseech.staff_registration_mode($1) AS mode', [
      this.options.environment ?? 'local',
    ]);
    return rows[0]?.mode ?? 'closed';
  }

  async applyForStaff(name: string, email: string) {
    const address = staffEmail(email);
    const displayName = normalizedStaffName(name);
    if (!address || !displayName) return denied;
    const { rows } = await this.pool.query<{ accepted: boolean }>(
      'SELECT ibeseech.staff_apply($1,$2,$3) AS accepted',
      [
        this.options.environment ?? 'local',
        this.crypto.digest('email', address),
        this.crypto.sealContact(
          { name: displayName, email: address },
          'application',
        ),
      ],
    );
    return { ok: rows[0]?.accepted === true };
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

  session(token: string, touch = false): Promise<Reply> {
    if (!opaque.test(token)) return Promise.resolve(denied);
    return this.call('session', { session: this.sessionKey(token), touch });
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
    const env = this.options.environment ?? 'local';
    if (operation === 'navigation') {
      const { rows } = await this.pool.query<{
        result: { ok: boolean; areas: string[] };
      }>('SELECT ibeseech.staff_navigation($1,$2,$3,$4) AS result', [
        env,
        this.sessionKey(token),
        this.options.registration?.maximum ?? null,
        this.options.registration?.available ?? false,
      ]);
      return rows[0]?.result ?? denied;
    }
    if (operation === 'capacity.view' || operation === 'capacity.save') {
      const { rows } = await this.pool.query<{
        result: { ok: boolean } & Record<string, unknown>;
      }>(
        'SELECT ibeseech.staff_capacity_command($1,$2,$3,$4::jsonb) AS result',
        [env, this.sessionKey(token), operation, JSON.stringify(input)],
      );
      return rows[0]?.result ?? denied;
    }
    if (operation.startsWith('account.'))
      return this.account(token, operation.slice(8), input);
    if (operation === 'staff.applications') {
      const pageOffset =
        typeof input.offset === 'number' && Number.isSafeInteger(input.offset)
          ? Math.min(1_000_000, Math.max(0, input.offset))
          : 0;
      const { rows } = await this.pool.query<{
        result: {
          ok: boolean;
          rows?: { id: string; sealed: string; appliedAt: string }[];
        };
      }>('SELECT ibeseech.staff_list_applications($1,$2,$3) AS result', [
        env,
        this.sessionKey(token),
        pageOffset,
      ]);
      const result = rows[0]?.result;
      return result?.ok
        ? {
            ok: true,
            rows:
              result.rows?.map(({ id, sealed, appliedAt }) => ({
                id,
                appliedAt,
                ...this.crypto.openContact(sealed, 'application'),
              })) ?? [],
          }
        : denied;
    }
    if (operation.startsWith('onboarding.')) {
      const { rows } = await this.pool.query<{
        result: { ok: boolean } & Record<string, unknown>;
      }>(
        'SELECT ibeseech.staff_onboarding_configuration_api($1,$2,$3,$4::jsonb) AS result',
        [env, this.sessionKey(token), operation, JSON.stringify(input)],
      );
      return rows[0]?.result ?? denied;
    }
    if (
      operation.startsWith('member.') ||
      operation.startsWith('registration.')
    ) {
      const { rows } = await this.pool.query<{
        result: { ok: boolean } & Record<string, unknown>;
      }>(
        'SELECT ibeseech.staff_member_profile_admin_api($1,$2,$3,$4::jsonb,$5,$6) AS result',
        [
          env,
          this.sessionKey(token),
          operation,
          JSON.stringify(input),
          this.options.registration?.maximum ?? null,
          this.options.registration?.available ?? false,
        ],
      );
      return rows[0]?.result ?? denied;
    }
    try {
      const query = typeof input.query === 'string' ? input.query : '';
      const email = staffEmail(query);
      const { rows } = await this.pool.query<{
        result: { ok: boolean } & Record<string, unknown>;
      }>('SELECT ibeseech.staff_admin_api($1,$2,$3,$4::jsonb) AS result', [
        env,
        this.sessionKey(token),
        operation,
        JSON.stringify({
          ...input,
          query: email ? '@' : query,
          emailDigest: email ? this.crypto.digest('email', email) : undefined,
        }),
      ]);
      return rows[0]?.result ?? denied;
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

  private async account(
    token: string,
    operation: string,
    input: Record<string, unknown>,
  ): Promise<{ ok: boolean } & Record<string, unknown>> {
    const command = async (
      action: string,
      args: Record<string, unknown> = {},
    ) => {
      const { rows } = await this.pool.query<{
        result: { ok: boolean } & Record<string, unknown>;
      }>(
        'SELECT ibeseech.staff_account_command($1,$2,$3,$4::jsonb) AS result',
        [
          this.options.environment ?? 'local',
          this.sessionKey(token),
          action,
          JSON.stringify(args),
        ],
      );
      return rows[0]?.result ?? denied;
    };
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
