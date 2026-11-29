import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { assertBoundary } from './boundary.mjs';
import {
  developmentProfile,
  safeError,
  sessionClient,
  withClient,
} from './target.mjs';

const table = 'ibeseech._p3_t005a_fixture';
const identity = 'ibeseech.request_subject';
let step = 'guard';
const passed = [];

async function deny(client, name, sql) {
  step = name;
  await client.query('SAVEPOINT expected_denial');
  let denied = false;
  try {
    await client.query(sql);
  } catch (error) {
    denied = error.code === '42501';
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT expected_denial');
    await client.query('RELEASE SAVEPOINT expected_denial');
  }
  assert(denied);
  passed.push(name);
}

async function fixtureAbsent(client) {
  const {
    rows: [result],
  } = await client.query(`
    SELECT to_regclass('ibeseech._p3_t005a_fixture') IS NULL
      AND to_regclass('ibeseech._p3_t005a_fixture_seq') IS NULL
      AND to_regprocedure('ibeseech._p3_t005a_fixture_fn()') IS NULL
      AND to_regtype('ibeseech._p3_t005a_fixture_domain') IS NULL AS clean
  `);
  assert(result.clean);
}

try {
  const path =
    process.argv[2] === '--saved-bootstrap'
      ? '../../local-config/bootstrap.env'
      : undefined;
  await withClient(
    sessionClient(developmentProfile(path), 'migration', 'postgres'),
    async (client) => {
      await assertBoundary(client);
      await client.query('BEGIN');
      try {
        await client.query('SET LOCAL lock_timeout = 3000');
        await client.query('SET LOCAL statement_timeout = 10000');
        await client.query('SELECT pg_advisory_xact_lock(3005, 1)');
        await fixtureAbsent(client);
        step = 'scoped migration ownership and fixtures';
        await client.query('SET LOCAL ROLE ibeseech_migrator');
        await deny(
          client,
          'migrator cannot create in public',
          'CREATE TABLE public._p3_t005a_fixture (n integer)',
        );
        await deny(
          client,
          'migrator cannot create a role',
          'CREATE ROLE ibeseech_unexpected_fixture_role',
        );
        await client.query(`
        CREATE TABLE ${table} (subject text NOT NULL, item integer NOT NULL);
        CREATE SEQUENCE ibeseech._p3_t005a_fixture_seq;
        CREATE DOMAIN ibeseech._p3_t005a_fixture_domain AS integer;
        CREATE FUNCTION ibeseech._p3_t005a_fixture_fn() RETURNS integer LANGUAGE sql AS 'SELECT 1';
        INSERT INTO ${table} VALUES ('fixture-a', 1), ('fixture-b', 2);
        ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
        ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
        CREATE POLICY fixture_scope ON ${table} FOR ALL TO ibeseech_runtime
          USING (subject = nullif(current_setting('ibeseech.request_subject', true), ''))
          WITH CHECK (subject = nullif(current_setting('ibeseech.request_subject', true), ''));
      `);
        const {
          rows: [owner],
        } = await client.query(`SELECT count(*)::int AS count FROM ${table}`);
        assert.equal(owner.count, 0);
        passed.push('migration DDL and forced RLS for owner');

        step = 'actual ACLs on new objects';
        const {
          rows: [defaults],
        } = await client.query(`
        SELECT NOT EXISTS (
          SELECT FROM (
            SELECT c.relowner AS owner, COALESCE(c.relacl, acldefault(
              CASE WHEN c.relkind='S' THEN 'S'::"char" ELSE 'r'::"char" END, c.relowner)) AS acl
            FROM pg_class c WHERE c.oid IN ('ibeseech._p3_t005a_fixture'::regclass,'ibeseech._p3_t005a_fixture_seq'::regclass)
            UNION ALL
            SELECT p.proowner, COALESCE(p.proacl,acldefault('f',p.proowner))
            FROM pg_proc p WHERE p.oid='ibeseech._p3_t005a_fixture_fn()'::regprocedure
            UNION ALL
            SELECT t.typowner, COALESCE(t.typacl,acldefault('T',t.typowner))
            FROM pg_type t WHERE t.oid='ibeseech._p3_t005a_fixture_domain'::regtype
          ) objects CROSS JOIN LATERAL aclexplode(objects.acl) x WHERE x.grantee<>objects.owner
        ) AS isolated
      `);
        assert(defaults.isolated);
        passed.push(
          'new table, sequence, function and type grants are owner-only',
        );

        await client.query('SET LOCAL ROLE ibeseech_runtime');
        await deny(
          client,
          'runtime cannot read without a table grant',
          `SELECT item FROM ${table}`,
        );
        await deny(
          client,
          'runtime cannot create application tables',
          'CREATE TABLE ibeseech._p3_t005a_denied (n integer)',
        );
        await deny(
          client,
          'runtime cannot alter application tables',
          `ALTER TABLE ${table} ADD COLUMN denied integer`,
        );
        await deny(
          client,
          'runtime cannot drop application tables',
          `DROP TABLE ${table}`,
        );
        await deny(
          client,
          'runtime cannot create a role',
          'CREATE ROLE ibeseech_unexpected_fixture_role',
        );
        await deny(
          client,
          'runtime cannot read Auth tables',
          'SELECT 1 FROM auth.users WHERE false',
        );
        await deny(
          client,
          'runtime cannot read Storage tables',
          'SELECT 1 FROM storage.objects WHERE false',
        );

        step = 'explicit grant and request isolation';
        await client.query('SET LOCAL ROLE ibeseech_migrator');
        await client.query(
          `GRANT SELECT, INSERT, UPDATE ON ${table} TO ibeseech_runtime`,
        );
        await client.query('SET LOCAL ROLE ibeseech_runtime');
        const read = () =>
          client.query(`SELECT item FROM ${table} ORDER BY item`);
        assert.deepEqual((await read()).rows, []);
        await deny(
          client,
          'runtime cannot insert without request context',
          `INSERT INTO ${table} VALUES ('fixture-a', 3)`,
        );
        await client.query('SELECT set_config($1,$2,true)', [
          identity,
          'fixture-a',
        ]);
        assert.deepEqual((await read()).rows, [{ item: 1 }]);
        const allowed = await client.query(
          `INSERT INTO ${table} VALUES ($1,$2)`,
          ['fixture-a', 3],
        );
        assert.equal(allowed.rowCount, 1);
        const hiddenWrite = await client.query(
          `UPDATE ${table} SET item=4 WHERE subject=$1`,
          ['fixture-b'],
        );
        assert.equal(hiddenWrite.rowCount, 0);
        await deny(
          client,
          'runtime cannot insert for a different subject',
          `INSERT INTO ${table} VALUES ('fixture-b', 4)`,
        );
        await client.query('SET LOCAL row_security = off');
        await deny(
          client,
          'runtime cannot bypass RLS with row_security off',
          `SELECT item FROM ${table}`,
        );
        passed.push(
          'own rows visible and writable only with explicit grant and scoped context',
        );
      } finally {
        await client.query('ROLLBACK');
      }
      step = 'rollback cleanup and reused session';
      await fixtureAbsent(client);
      const {
        rows: [reused],
      } = await client.query(
        `
      SELECT nullif(current_setting($1,true),'') IS NULL AS clean,
        current_user=session_user AND session_user='postgres' AS original_role
    `,
        [identity],
      );
      assert(reused.clean && reused.original_role);
      passed.push('all fixtures and request identity removed on rollback');
    },
  );
  console.log(JSON.stringify({ fixture: 'passed', passed }));
} catch (error) {
  console.error(
    JSON.stringify({ fixture: 'failed', step, passed, code: safeError(error) }),
  );
  process.exitCode = 1;
}
