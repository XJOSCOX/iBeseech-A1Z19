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
import { PostgresSessionStore } from '../../dist/auth/postgres-session-store.js';
import { RegistrationService } from '../../dist/auth/registration-service.js';
import { SessionCredentials } from '../../dist/auth/session-credentials.js';
import { SupabasePasswordAdapter } from '../../dist/auth/supabase-password-adapter.js';

export const issuer = 'https://auth.example.invalid/auth/v1';
export const tokenPolicy = {
  issuer,
  audience: 'authenticated',
  algorithms: ['ES256', 'RS256'],
  clockSkewSeconds: 5,
  environmentClaim: 'fixture_environment',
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
  const provisioned = new Map();
  const controls = {
    refreshCalls: 0,
    passwordCalls: 0,
    revokeCalls: 0,
    references: new Set(),
    registrationCalls: 0,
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
          const testAccount = provisioned.get(input.email);
          const registration = testAccount?.reference === reference;
          if (!registration) {
            controls.passwordCalls++;
            await controls.beforePassword?.();
          }
          if (
            (!Object.hasOwn(subjects, input.email) && !testAccount) ||
            input.password !== (testAccount?.password ?? existingPassword)
          )
            throw new ProviderFailure('denied');
          return rotate(
            {
              sub: testAccount?.subject ?? subjects[input.email],
              session_id: randomUUID(),
            },
            registration
              ? controls.registrationClaims
              : controls.passwordClaims,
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
      async provisionPassword(input, signal, reference) {
        signal.throwIfAborted();
        controls.registrationCalls++;
        controls.references.add(reference);
        await controls.beforeRegistration?.();
        if (
          Object.hasOwn(subjects, input.email) ||
          provisioned.has(input.email)
        )
          return { outcome: 'duplicate' };
        const subject = randomUUID();
        provisioned.set(input.email, {
          subject,
          password: input.password,
          reference,
        });
        await controls.afterRegistration?.();
        return { outcome: 'candidate', subject };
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

export const passwordFixturePort = process.env.IBESEECH_P4_T003_FIXTURE_PORT;

export async function createPasswordFixture(t, isolated) {
  const port = isolated?.port ?? passwordFixturePort;
  assert.match(String(port), /^[0-9]{1,5}$/);
  const url = new URL(`postgresql://127.0.0.1:${port}/ibeseech_p4_t003`);
  url.username = 'postgres';
  url.password =
    isolated?.adminPassword ?? process.env.IBESEECH_P4_T002_FIXTURE_ADMIN ?? '';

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
  await admin.query(`INSERT INTO ibeseech.admission_policy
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
  url.password = isolated?.runtimePassword ?? 'isolated_test_only';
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
  const upgrade = await readFile(
    new URL(
      '../../../../database/migrations/20261129000200_configurable_registration_sessions/migration.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const applyUpgrade = async (sql) => {
    await admin.query('SET ROLE ibeseech_migrator');
    try {
      await admin.query(sql);
    } finally {
      await admin.query('ROLLBACK');
      await admin.query('RESET ROLE');
    }
  };
  assert.match(upgrade, /COMMIT;\s*$/);
  await assert.rejects(
    applyUpgrade(upgrade.replace(/COMMIT;\s*$/, 'SELECT 1/0; COMMIT;')),
    { code: '22012' },
  );
  const before = await admin.query(
    "SELECT count(*)::int AS accounts, to_regclass('ibeseech.tester_authorizations')::text AS old_slots FROM ibeseech.accounts",
  );
  assert.equal(before.rows[0].accounts, 2);
  assert.ok(before.rows[0].old_slots);
  await applyUpgrade(upgrade);
  const routing = await readFile(
    new URL(
      '../../../../database/migrations/20261130000100_legal_discovery_routing/migration.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await applyUpgrade(routing);
  await admin.query(
    "UPDATE ibeseech.admission_policy SET enabled=false, environment='local', operational_maximum=10000",
  );
  const peer = await openDatabaseClient({
    ...baseConfig,
    DATABASE_URL: url.href,
  });
  t.after(() => peer.close());
  let clock = Date.now();
  const now = () => clock;
  const provider = providerFixture(now);
  const credentials = new SessionCredentials(randomBytes(32), randomBytes(32));
  const binding = randomBytes(32);
  let serviceIndex = 0;
  const makeService = (deadline) => {
    const dbClient = serviceIndex++ % 2 === 0 ? db.client : peer.client;
    const adapter = new SupabasePasswordAdapter(
      tokenPolicy,
      provider.transport,
      now,
      deadline,
    );
    const store = new PostgresSessionStore(dbClient);
    return new MemberSessionService(
      adapter,
      new AdmissionMemberAuthority(dbClient),
      store,
      credentials,
      (events) => store.audit(events),
      now,
    );
  };
  return {
    applyCredentialLimits: async () => {
      await admin.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='ibeseech_staff_runtime')
        THEN CREATE ROLE ibeseech_staff_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
      END IF;
    END $$;`);
      const credentialLimits = await readFile(
        new URL(
          '../../../../database/migrations/20261204000500_credential_attempt_budgets/migration.sql',
          import.meta.url,
        ),
        'utf8',
      );
      await applyUpgrade(credentialLimits);
    },
    admin,
    accounts,
    provider,
    makeService,
    now,
    policy,
    db,
    makeRegistration: (limit, candidate = db.client, options = {}) =>
      new RegistrationService(
        candidate,
        new SupabasePasswordAdapter(
          { ...tokenPolicy, environment: options.environment },
          provider.transport,
          now,
          options.timeout,
        ),
        binding,
        options.environment ?? 'local',
        limit,
        now,
      ),
    setTime: (value) => {
      clock = value;
    },
    setRequired: (refs) =>
      admin.query(
        'UPDATE ibeseech.admission_policy SET required_policy_keys=$1::text[]',
        [
          refs.includes(policy.referenceId)
            ? ['terms']
            : ['unmatched-fixture-key'],
        ],
      ),
    validPolicy: policy.referenceId,
  };
}
