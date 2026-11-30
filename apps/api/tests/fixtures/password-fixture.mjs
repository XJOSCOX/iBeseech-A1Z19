import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import {
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from 'node:crypto';
import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';
import { admitLocalTester, openDatabaseClient } from '@ibeseech/database';
import { AdmissionMemberAuthority } from '../../dist/auth/admission-member-authority.js';
import { MemberSessionService } from '../../dist/auth/member-session-service.js';
import { ProviderFailure } from '../../dist/auth/provider-contract.js';
import { SessionCredentials } from '../../dist/auth/session-credentials.js';
import { SupabasePasswordAdapter } from '../../dist/auth/supabase-password-adapter.js';

export const issuer = 'https://auth.example.invalid/auth/v1';
export const tokenPolicy = {
  issuer,
  audience: 'authenticated',
  algorithms: ['ES256', 'RS256'],
  clockSkewSeconds: 5,
};
export const existingPassword = ' old-fixture ';
export const testerEmail = 'first@example.invalid';
export const secondEmail = 'second@example.invalid';
export const unknownEmail = 'unknown@example.invalid';
export const baseConfig = {
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3100',
};
export const fixtureConfig = {
  ...baseConfig,
  AUTH_EMAIL_AVAILABLE: 'true',
  AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
  SUPABASE_URL: 'https://auth.example.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
};
const subjects = Object.fromEntries(
  [testerEmail, secondEmail, unknownEmail].map((email) => [
    email,
    randomUUID(),
  ]),
);

export function keyPair(kid = 'key-a', alg = 'ES256') {
  const { privateKey, publicKey } =
    alg === 'ES256'
      ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      : generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKey,
    jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg, use: 'sig' },
  };
}

export function signedJwt(pair, claims, extraHeader = {}) {
  const segment = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const head = segment({
    alg: pair.jwk.alg,
    kid: pair.jwk.kid,
    typ: 'JWT',
    ...extraHeader,
  });
  const body = segment(claims);
  const source = `${head}.${body}`;
  const key =
    pair.jwk.alg === 'ES256'
      ? { key: pair.privateKey, dsaEncoding: 'ieee-p1363' }
      : pair.privateKey;
  return `${source}.${sign('sha256', Buffer.from(source), key).toString('base64url')}`;
}

export function fixtureClaims(now, values = {}) {
  return {
    iss: issuer,
    aud: 'authenticated',
    exp: Math.floor(now / 1000) + 3600,
    sub: subjects[testerEmail],
    session_id: randomUUID(),
    is_anonymous: false,
    fixture_environment: 'local',
    amr: [{ method: 'password' }],
    ...values,
  };
}

export function providerFixture(now) {
  const pair = keyPair();
  const validRefresh = new Map();
  const controls = {
    refreshCalls: 0,
    passwordCalls: 0,
    revokeCalls: 0,
    references: new Set(),
  };
  const rotate = (identity, extra = {}) => {
    const refresh = randomBytes(32).toString('base64url');
    validRefresh.set(refresh, identity);
    return {
      access_token: signedJwt(
        pair,
        fixtureClaims(now(), { ...identity, ...extra }),
      ),
      refresh_token: refresh,
    };
  };
  return {
    controls,
    transport: {
      async grant(input, signal, reference) {
        signal.throwIfAborted();
        controls.references.add(reference);
        if (input.grant_type === 'password') {
          controls.passwordCalls++;
          await controls.beforePassword?.();
          if (
            !Object.hasOwn(subjects, input.email) ||
            input.password !== existingPassword
          )
            throw new ProviderFailure('denied');
          return rotate(
            { sub: subjects[input.email], session_id: randomUUID() },
            controls.passwordClaims,
          );
        }
        controls.refreshCalls++;
        const identity = validRefresh.get(input.refresh_token);
        if (!identity) throw new ProviderFailure('denied');
        validRefresh.delete(input.refresh_token);
        await controls.beforeRefresh?.();
        if (controls.nonRotating) {
          const reply = rotate(identity);
          return { ...reply, refresh_token: input.refresh_token };
        }
        return rotate(identity, controls.refreshClaims);
      },
      async jwks() {
        return { keys: [pair.jwk] };
      },
      async revokeLocal() {
        controls.revokeCalls++;
        if (controls.revokeOutage)
          throw new Error('fixture-private-provider-error');
      },
    },
  };
}

class FixturePgStore {
  constructor(pool) {
    this.pool = pool;
  }

  async transaction(work) {
    const connection = await this.pool.connect();
    try {
      await connection.query('BEGIN');
      await connection.query("SET LOCAL lock_timeout='750ms'");
      await connection.query("SET LOCAL statement_timeout='1500ms'");
      // All fixture instances share this PostgreSQL lock. No provider I/O
      // runs in a transaction. This private test schema never ships as DDL.
      await connection.query('SELECT pg_advisory_xact_lock(4003, 9)');
      const result = await work({
        find: async (id) =>
          (
            await connection.query(
              'SELECT record FROM password_fixture.sessions WHERE id=$1',
              [id],
            )
          ).rows[0]?.record,
        forAccount: async (id) =>
          (
            await connection.query(
              'SELECT record FROM password_fixture.sessions WHERE account_id=$1',
              [id],
            )
          ).rows.map(({ record }) => record),
        insert: async (record) => {
          await connection.query(
            'INSERT INTO password_fixture.sessions VALUES ($1,$2,$3)',
            [record.id, record.accountId, record],
          );
        },
        update: async (record) => {
          const updated = await connection.query(
            'UPDATE password_fixture.sessions SET record=$2 WHERE id=$1',
            [record.id, record],
          );
          assert.equal(updated.rowCount, 1);
        },
      });
      await connection.query('COMMIT');
      return result;
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      connection.release();
    }
  }
}

export const passwordFixturePort = process.env.IBESEECH_P4_T003_FIXTURE_PORT;

export async function createPasswordFixture(t) {
  assert.match(passwordFixturePort, /^[0-9]{1,5}$/);
  const url = new URL(
    `postgresql://127.0.0.1:${passwordFixturePort}/ibeseech_p4_t003`,
  );
  url.username = 'postgres';
  url.password = process.env.IBESEECH_P4_T002_FIXTURE_ADMIN ?? '';
  const admin = new pg.Client({
    connectionString: url.href,
    connectionTimeoutMillis: 3000,
  });
  await admin.connect();
  t.after(() => admin.end());
  const marker = await admin.query(
    "SELECT shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname=current_database()",
  );
  assert.equal(marker.rows[0].marker, 'disposable P4-T003 only');
  const migration = await readFile(
    new URL(
      '../../../../database/migrations/20261129000100_account_admission_foundation/migration.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await admin.query('SET ROLE ibeseech_migrator');
  try {
    await admin.query(migration);
  } finally {
    await admin.query('ROLLBACK');
    await admin.query('RESET ROLE');
  }
  await admin.query(`CREATE SCHEMA password_fixture;
    REVOKE ALL ON SCHEMA password_fixture FROM PUBLIC;
    GRANT USAGE ON SCHEMA password_fixture TO ibeseech_runtime;
    CREATE TABLE password_fixture.sessions (id uuid PRIMARY KEY, account_id uuid NOT NULL, record jsonb NOT NULL);
    CREATE TABLE password_fixture.audit (reference uuid NOT NULL, reason text NOT NULL);
    GRANT SELECT, INSERT, UPDATE ON password_fixture.sessions TO ibeseech_runtime;
    GRANT INSERT ON password_fixture.audit TO ibeseech_runtime;
    INSERT INTO ibeseech.admission_policy
      (enabled,password_enabled,operational_maximum,required_policy_keys)
      VALUES (true,true,10000,ARRAY['terms']);`);
  const policy = {
    referenceId: randomUUID(),
    digest: 'a'.repeat(64),
    kind: 'ACCEPTANCE',
  };
  await admin.query(
    `INSERT INTO ibeseech.legal_policy_references
    (id,policy_key,version,language,digest,kind) VALUES ($1,'terms','fixture-v1','en',$2,'ACCEPTANCE')`,
    [policy.referenceId, policy.digest],
  );
  await admin.query(
    "INSERT INTO ibeseech.required_legal_policies VALUES ('terms','en',$1)",
    [policy.referenceId],
  );
  await admin.query(
    'INSERT INTO ibeseech.tester_authorizations VALUES (1,$1,$2,true),(2,$1,$3,true)',
    [issuer, subjects[testerEmail], subjects[secondEmail]],
  );
  url.username = 'ibeseech_runtime';
  url.password = 'isolated_test_only';
  const db = await openDatabaseClient({
    ...baseConfig,
    DATABASE_URL: url.href,
  });
  t.after(() => db.close());
  const accounts = {};
  for (const email of [testerEmail, secondEmail]) {
    const result = await admitLocalTester(
      db.client,
      {
        issuer,
        subject: subjects[email],
        environment: 'local',
        method: 'PASSWORD',
        anonymous: false,
        verified: true,
      },
      {
        operationId: randomUUID(),
        environmentMaximum: 10_000,
        language: 'en',
        evidence: [policy],
      },
    );
    assert.equal(result.outcome, 'admitted');
    accounts[email] = result.accountId;
    await admin.query(
      'UPDATE ibeseech.accounts SET eligible=true, onboarding_completed_at=now() WHERE id=$1',
      [result.accountId],
    );
  }
  // T003 only resolves existing accounts. Turn off new admission at its source.
  await admin.query(
    'UPDATE ibeseech.admission_policy SET enabled=false, operational_maximum=0',
  );
  let clock = Date.now();
  const now = () => clock;
  const provider = providerFixture(now);
  let required = [policy.referenceId];
  const authority = new AdmissionMemberAuthority(
    db.client,
    async () => required,
    now,
  );
  const credentials = new SessionCredentials(randomBytes(32), randomBytes(32));
  const makeService = (deadline) => {
    const pool = new pg.Pool({
      connectionString: url.href,
      max: 2,
      connectionTimeoutMillis: 3000,
    });
    t.after(() => pool.end());
    const adapter = new SupabasePasswordAdapter(
      tokenPolicy,
      provider.transport,
      now,
      deadline,
    );
    return new MemberSessionService(
      adapter,
      authority,
      new FixturePgStore(pool),
      credentials,
      async (events) => {
        await pool.query(
          'INSERT INTO password_fixture.audit SELECT * FROM unnest($1::uuid[],$2::text[])',
          [
            events.map(({ reference }) => reference),
            events.map(({ reason }) => reason),
          ],
        );
      },
      now,
    );
  };
  return {
    admin,
    accounts,
    provider,
    makeService,
    now,
    setTime: (value) => {
      clock = value;
    },
    setRequired: (refs) => {
      required = refs;
    },
    validPolicy: policy.referenceId,
  };
}
