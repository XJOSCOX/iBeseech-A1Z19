import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import process from 'node:process';
import test from 'node:test';
import { URL } from 'node:url';
import pg from 'pg';
import {
  admitLocalTester,
  openDatabaseClient,
  withAuthorizedAccountScope,
} from '../dist/src/index.js';

const port = process.env.IBESEECH_P4_T002_FIXTURE_PORT;
const fixtureName = 'ibeseech_p4_t002';
const issuer = 'https://identity.example.invalid';
const principals = ['fixture-a', 'fixture-b', 'fixture-c'].map((subject) => ({
  issuer,
  subject,
  environment: 'local',
  method: 'PASSWORD',
  anonymous: false,
  verified: true,
}));
const [first, second, outsider] = principals;
const terms = {
  referenceId: randomUUID(),
  digest: 'a'.repeat(64),
  kind: 'ACCEPTANCE',
};
const notice = {
  referenceId: randomUUID(),
  digest: 'b'.repeat(64),
  kind: 'ACKNOWLEDGMENT',
};
const request = (overrides = {}) => ({
  operationId: randomUUID(),
  environmentMaximum: 10_000,
  language: 'en',
  evidence: [terms, notice],
  ...overrides,
});

test(
  'account admission and schema on disposable PostgreSQL',
  { skip: !port },
  async (t) => {
    assert.match(port, /^[0-9]{1,5}$/);
    const url = new URL(`postgresql://127.0.0.1:${port}/${fixtureName}`);
    url.username = 'postgres';
    url.password = process.env.IBESEECH_P4_T002_FIXTURE_ADMIN ?? '';
    const admin = new pg.Client({
      connectionString: url.href,
      connectionTimeoutMillis: 3000,
    });
    await admin.connect();
    t.after(() => admin.end());
    const marker = await admin.query(
      "SELECT shobj_description(oid, 'pg_database') AS marker FROM pg_database WHERE datname = current_database()",
    );
    assert.equal(marker.rows[0].marker, 'disposable P4-T002 only');
    const migration = await readFile(
      new URL(
        '../migrations/20261129000100_account_admission_foundation/migration.sql',
        import.meta.url,
      ),
      'utf8',
    );
    const migrate = async (sql) => {
      await admin.query('SET ROLE ibeseech_migrator');
      try {
        await admin.query(sql);
      } finally {
        await admin.query('ROLLBACK');
        await admin.query('RESET ROLE');
      }
    };
    const count = async () =>
      (
        await admin.query(
          'SELECT count(*)::int AS total FROM ibeseech.accounts',
        )
      ).rows[0].total;
    await t.test(
      'migration failure rolls back cleanly and reviewed SQL applies on retry',
      async () => {
        assert.match(migration, /COMMIT;\s*$/);
        await assert.rejects(
          migrate(migration.replace(/COMMIT;\s*$/, 'SELECT 1/0; COMMIT;')),
          { code: '22012' },
        );
        const clean = await admin.query(
          `SELECT to_regclass('ibeseech.accounts') AS account_table, to_regtype('ibeseech."SessionState"') AS session_type`,
        );
        assert.deepEqual(clean.rows[0], {
          account_table: null,
          session_type: null,
        });
        await migrate(migration);
        assert.equal(await count(), 0);
        const fk = await admin.query(`SELECT count(*)::int AS external
      FROM pg_constraint c JOIN pg_class source ON source.oid=c.conrelid
      JOIN pg_class target ON target.oid=c.confrelid
      WHERE c.contype='f' AND source.relnamespace='ibeseech'::regnamespace
      AND target.relnamespace <> source.relnamespace`);
        assert.equal(fk.rows[0].external, 0);
      },
    );

    url.username = 'ibeseech_runtime';
    url.password = 'isolated_test_only';
    const db = await openDatabaseClient({
      APP_NAME: 'iBeseech',
      APP_ENV: 'local',
      PORT: '3000',
      DATABASE_URL: url.href,
    });
    t.after(() => db.close());
    const prisma = db.client;
    const admit = (principal, input = request()) =>
      admitLocalTester(prisma, principal, input);
    const seedPolicy = async (policyKey, version, evidence) => {
      await admin.query(
        `INSERT INTO ibeseech.legal_policy_references
      (id, policy_key, version, language, digest, kind) VALUES ($1,$2,$3,'en',$4,$5)`,
        [
          evidence.referenceId,
          policyKey,
          version,
          evidence.digest,
          evidence.kind,
        ],
      );
    };
    await admin.query(
      `INSERT INTO ibeseech.tester_authorizations (slot, issuer, subject, enabled)
    VALUES (1,$1,$2,true),(2,$1,$3,true)`,
      [issuer, first.subject, second.subject],
    );
    await seedPolicy('terms', 'fixture-v1', terms);
    await seedPolicy('privacy', 'fixture-v1', notice);
    await admin.query(
      `INSERT INTO ibeseech.required_legal_policies (policy_key, language, reference_id)
    VALUES ('terms','en',$1),('privacy','en',$2)`,
      [terms.referenceId, notice.referenceId],
    );

    await t.test(
      'admission defaults closed and requires trusted, scoped tester authorization',
      async () => {
        assert.deepEqual(await admit(first), { outcome: 'denied' });
        await admin.query(`INSERT INTO ibeseech.admission_policy
      (password_enabled, operational_maximum, required_policy_keys)
      VALUES (true,10000,ARRAY['terms','privacy'])`);
        assert.deepEqual(await admit(first), {
          outcome: 'admission-unavailable',
        });
        await admin.query('UPDATE ibeseech.admission_policy SET enabled=true');
        for (const principal of [
          outsider,
          { ...first, issuer: 'https://other.example.invalid' },
          { ...first, environment: 'development' },
          { ...first, environment: 'production' },
          { ...first, method: 'GOOGLE' },
          { ...first, method: 'EMAIL_OTP' },
          { ...first, anonymous: true },
          { ...first, verified: false },
        ]) {
          assert.deepEqual(await admit(principal), { outcome: 'denied' });
        }
        await assert.rejects(
          admin.query(
            `INSERT INTO ibeseech.tester_authorizations
      (slot, issuer, subject) VALUES (3,$1,$2)`,
            [issuer, outsider.subject],
          ),
          { code: '23514' },
        );
        assert.equal(await count(), 0);
      },
    );

    await t.test(
      'missing or invalid capacity fails closed and zero pauses admission',
      async () => {
        for (const limit of [
          undefined,
          -1,
          1.5,
          Number.NaN,
          Number.MAX_SAFE_INTEGER + 1,
        ]) {
          assert.deepEqual(
            await admit(first, request({ environmentMaximum: limit })),
            {
              outcome: 'admission-unavailable',
            },
          );
        }
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=NULL',
        );
        assert.deepEqual(await admit(first), {
          outcome: 'admission-unavailable',
        });
        await assert.rejects(
          admin.query(
            'UPDATE ibeseech.admission_policy SET operational_maximum=-1',
          ),
          { code: '23514' },
        );
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=0',
        );
        assert.deepEqual(await admit(first), { outcome: 'capacity-reached' });
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=10000',
        );
        assert.deepEqual(
          await admit(first, request({ environmentMaximum: 0 })),
          { outcome: 'capacity-reached' },
        );
        assert.equal(await count(), 0);
      },
    );

    await t.test(
      'missing, stale, tampered and optional-consent evidence cannot satisfy legal policy',
      async () => {
        const next = { ...terms, referenceId: randomUUID() };
        await seedPolicy('terms', 'fixture-v2', next);
        await admin.query(
          "UPDATE ibeseech.required_legal_policies SET reference_id=$1 WHERE policy_key='terms'",
          [next.referenceId],
        );
        assert.deepEqual(await admit(first), {
          outcome: 'legal-evidence-invalid',
        });
        await admin.query(
          "UPDATE ibeseech.required_legal_policies SET reference_id=$1 WHERE policy_key='terms'",
          [terms.referenceId],
        );
        for (const evidence of [
          [],
          [terms],
          [terms, terms],
          [{ ...terms, digest: 'c'.repeat(64) }, notice],
          [{ ...terms, kind: 'OPTIONAL_CONSENT' }, notice],
        ]) {
          assert.deepEqual(await admit(first, request({ evidence })), {
            outcome: 'legal-evidence-invalid',
          });
        }
        assert.deepEqual(await admit(first, request({ language: 'zz' })), {
          outcome: 'legal-evidence-invalid',
        });
        await admin.query(
          "DELETE FROM ibeseech.required_legal_policies WHERE policy_key='privacy'",
        );
        assert.deepEqual(await admit(first, request({ evidence: [terms] })), {
          outcome: 'legal-evidence-invalid',
        });
        await admin.query(
          "INSERT INTO ibeseech.required_legal_policies VALUES ('privacy','en',$1)",
          [notice.referenceId],
        );
        assert.equal(await count(), 0);
      },
    );

    await t.test(
      'late write failure rolls back account, identity and receipts before retry',
      async () => {
        const input = request();
        await admin.query(`ALTER TABLE ibeseech.admission_operations ADD CONSTRAINT fixture_failure
      CHECK (id <> '${input.operationId}'::uuid)`);
        try {
          await assert.rejects(admit(first, input));
          for (const table of [
            'accounts',
            'provider_identities',
            'legal_receipts',
            'admission_operations',
          ]) {
            const { rows } = await admin.query(
              `SELECT count(*)::int AS total FROM ibeseech.${table}`,
            );
            assert.equal(rows[0].total, 0);
          }
        } finally {
          await admin.query(
            'ALTER TABLE ibeseech.admission_operations DROP CONSTRAINT fixture_failure',
          );
        }
      },
    );

    const inputs = [
      request({ provisioningReference: randomUUID() }),
      request(),
    ];
    let admitted;
    let otherAccount;
    await t.test(
      'concurrent intake takes one slot, conservatively counts states and retries idempotently',
      async () => {
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=1',
        );
        const results = await Promise.all([
          admit(first, inputs[0]),
          admit(second, inputs[1]),
        ]);
        assert.deepEqual(results.map(({ outcome }) => outcome).sort(), [
          'admitted',
          'capacity-reached',
        ]);
        const winner = results.findIndex(
          ({ outcome }) => outcome === 'admitted',
        );
        admitted = results[winner].accountId;
        assert.match(admitted, /^[a-f0-9-]{36}$/);
        assert.notEqual(admitted, principals[winner].subject);
        const retry = await admit(principals[winner], {
          ...inputs[winner],
          environmentMaximum: 0,
        });
        assert.deepEqual(retry, { outcome: 'retry', accountId: admitted });
        assert.deepEqual(
          await admit(
            principals[winner],
            request({ environmentMaximum: undefined }),
          ),
          {
            outcome: 'existing',
            accountId: admitted,
          },
        );
        const loser = principals[1 - winner];
        assert.deepEqual(await admit(loser, inputs[winner]), {
          outcome: 'conflict',
        });
        for (const lifecycle of [
          'SUSPENDED',
          'BANNED',
          'DEACTIVATED',
          'PENDING_DELETION',
        ]) {
          await admin.query(
            'UPDATE ibeseech.accounts SET lifecycle=$1 WHERE id=$2',
            [lifecycle, admitted],
          );
          assert.deepEqual(await admit(loser), { outcome: 'capacity-reached' });
        }
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=10000',
        );
        assert.deepEqual(
          await admit(loser, request({ environmentMaximum: 1 })),
          { outcome: 'capacity-reached' },
        );
        const continuation = request();
        const concurrentRetries = await Promise.all([
          admit(loser, continuation),
          admit(loser, continuation),
        ]);
        assert.deepEqual(
          concurrentRetries.map(({ outcome }) => outcome).sort(),
          ['admitted', 'retry'],
        );
        assert.equal(
          concurrentRetries[0].accountId,
          concurrentRetries[1].accountId,
        );
        otherAccount = concurrentRetries[0].accountId;
        assert.equal(await count(), 2);
      },
    );

    await t.test(
      'an occupied allowlist slot cannot admit a replacement third identity',
      async () => {
        const {
          rows: [slot],
        } = await admin.query(
          'SELECT subject FROM ibeseech.tester_authorizations WHERE slot=1',
        );
        await admin.query(
          'UPDATE ibeseech.tester_authorizations SET subject=$1 WHERE slot=1',
          [outsider.subject],
        );
        try {
          assert.deepEqual(await admit(outsider), { outcome: 'conflict' });
          assert.equal(await count(), 2);
        } finally {
          await admin.query(
            'UPDATE ibeseech.tester_authorizations SET subject=$1 WHERE slot=1',
            [slot.subject],
          );
        }
      },
    );

    await t.test(
      'RLS isolates accounts and receipts and limits runtime and public grants',
      async () => {
        assert.equal(await prisma.account.count(), 0);
        await withAuthorizedAccountScope(prisma, admitted, async (tx) => {
          assert.deepEqual(
            (await tx.account.findMany()).map(({ id }) => id),
            [admitted],
          );
          assert.equal(
            await tx.account.findUnique({ where: { id: otherAccount } }),
            null,
          );
          assert.equal(await tx.legalReceipt.count(), 2);
          assert.equal(await tx.legalPolicyReference.count(), 2);
          const [, account] = await Promise.all([
            tx.accountRestriction.count(),
            tx.account.findUnique({ where: { id: admitted } }),
          ]);
          assert.equal(account.eligible, false);
          assert.equal(account.onboardingCompletedAt, null);
          assert.ok(account.createdAt instanceof Date);
        });
        assert.equal(await prisma.account.count(), 0);
        assert.equal(await prisma.legalPolicyReference.count(), 0);
        const denial = (sql) =>
          assert.rejects(prisma.$queryRawUnsafe(sql), /42501/);
        await denial('SELECT * FROM ibeseech.admission_policy');
        await denial('DELETE FROM ibeseech.accounts WHERE false');
        await denial('INSERT INTO ibeseech.accounts DEFAULT VALUES');
        await denial(
          'UPDATE ibeseech.legal_receipts SET recorded_at=now() WHERE false',
        );
        const acl = await admin.query(`SELECT
      has_function_privilege('fixture_public', 'ibeseech.admit_local_tester(uuid,bigint,text,jsonb,uuid)', 'EXECUTE') AS public_execute,
      has_schema_privilege('fixture_public','ibeseech','USAGE') AS public_schema,
      has_schema_privilege('ibeseech_runtime','ibeseech','CREATE') AS runtime_create`);
        assert.deepEqual(acl.rows[0], {
          public_execute: false,
          public_schema: false,
          runtime_create: false,
        });
        const rls = await admin.query(`SELECT count(*)::int AS total,
          bool_and(relrowsecurity AND relforcerowsecurity) AS forced
          FROM pg_class WHERE relnamespace='ibeseech'::regnamespace AND relkind='r'`);
        assert.deepEqual(rls.rows[0], { total: 10, forced: true });
        await assert.rejects(
          admin.query(
            "UPDATE ibeseech.provider_identities SET subject='modified' WHERE account_id=$1",
            [admitted],
          ),
          { code: '23514' },
        );
        await assert.rejects(
          admin.query(
            'UPDATE ibeseech.legal_receipts SET recorded_at=now() WHERE account_id=$1',
            [admitted],
          ),
          { code: '23514' },
        );
      },
    );

    await t.test(
      'identity uniqueness and session owner, environment and revocation constraints',
      async () => {
        const {
          rows: [identity],
        } = await admin.query(
          'SELECT id, issuer, subject FROM ibeseech.provider_identities WHERE account_id=$1',
          [admitted],
        );
        await assert.rejects(
          admin.query(
            `INSERT INTO ibeseech.provider_identities
      (account_id,issuer,subject,verified_method) VALUES ($1,$2,$3,'PASSWORD')`,
            [otherAccount, identity.issuer, identity.subject],
          ),
          { code: '23505' },
        );
        const session = `INSERT INTO ibeseech.account_sessions
      (account_id,identity_id,provider_session_id,original_method,environment,state)
      VALUES ($1,$2,'fixture-session','PASSWORD',$3,$4)`;
        await assert.rejects(
          admin.query(session, [otherAccount, identity.id, 'local', 'ACTIVE']),
          { code: '23503' },
        );
        await assert.rejects(
          admin.query(session, [admitted, identity.id, 'production', 'ACTIVE']),
          { code: '23514' },
        );
        await assert.rejects(
          admin.query(session, [admitted, identity.id, 'local', 'REVOKED']),
          { code: '23514' },
        );
        await admin.query(session, [admitted, identity.id, 'local', 'ACTIVE']);
        const ownSessions = (account) =>
          withAuthorizedAccountScope(prisma, account, (tx) =>
            tx.accountSession.count(),
          );
        assert.equal(await ownSessions(admitted), 1);
        assert.equal(await ownSessions(otherAccount), 0);
      },
    );

    await t.test(
      'pending deletion retains capacity until the admitted account is actually removed',
      async () => {
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=1',
        );
        assert.equal(await count(), 2);
        await assert.rejects(
          admin.query('DELETE FROM ibeseech.accounts WHERE id=$1', [
            otherAccount,
          ]),
          { code: '23503' },
        );
        assert.equal(await count(), 2);
        // Represents a verified external deletion in this synthetic fixture only.
        for (const table of [
          'legal_receipts',
          'admission_operations',
          'provider_identities',
        ]) {
          await admin.query(
            `DELETE FROM ibeseech.${table} WHERE account_id=$1`,
            [otherAccount],
          );
        }
        await admin.query('DELETE FROM ibeseech.accounts WHERE id=$1', [
          otherAccount,
        ]);
        assert.equal(await count(), 1);
      },
    );

    await t.test(
      'the synthetic 10,000 ceiling is enforced against the canonical census',
      async () => {
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=10000',
        );
        const {
          rows: [bound],
        } = await admin.query(
          'SELECT subject FROM ibeseech.provider_identities WHERE account_id=$1',
          [admitted],
        );
        const candidate = principals.find(
          ({ subject }) => subject !== bound.subject,
        );
        const { rows: seeded } =
          await admin.query(`INSERT INTO ibeseech.accounts (id)
        SELECT gen_random_uuid() FROM generate_series(1,9999) RETURNING id`);
        assert.equal(await count(), 10_000);
        assert.deepEqual(await admit(candidate), {
          outcome: 'capacity-reached',
        });
        await admin.query('DELETE FROM ibeseech.accounts WHERE id=$1', [
          seeded[0].id,
        ]);
        assert.equal((await admit(candidate)).outcome, 'admitted');
        assert.equal(await count(), 10_000);
      },
    );
  },
);
