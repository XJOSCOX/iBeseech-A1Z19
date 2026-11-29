import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { Pool } from 'pg';
import { openDatabaseClient } from '../dist/src/index.js';
import { poolOptions } from '../dist/src/configuration.js';
import { assertBoundary } from './boundary.mjs';
import {
  developmentProfile,
  safeError,
  sessionClient,
  sessionUrl,
  withClient,
} from './target.mjs';

const context = 'ibeseech.request_subject';
let step = 'dedicated profile';
const passed = [];

async function verifyRuntime(pool) {
  const first = await pool.connect();
  let firstPid;
  try {
    await first.query('BEGIN READ ONLY');
    try {
      const {
        rows: [runtime],
      } = await first.query(`
        SELECT current_user='ibeseech_runtime' AND session_user=current_user AS own_identity,
          NOT (SELECT rolcreatedb OR rolcreaterole OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS confined,
          current_setting('search_path')='pg_catalog, ibeseech, pg_temp' AS safe_path,
          pg_backend_pid() AS backend_pid
      `);
      assert(runtime.own_identity && runtime.confined && runtime.safe_path);
      firstPid = runtime.backend_pid;
      await first.query('SAVEPOINT role_test');
      try {
        await assert.rejects(first.query('SET LOCAL ROLE postgres'), {
          code: '42501',
        });
      } finally {
        await first.query('ROLLBACK TO SAVEPOINT role_test');
      }
      await first.query('SELECT set_config($1,$2,true)', [
        context,
        'private-fixture',
      ]);
    } finally {
      await first.query('ROLLBACK');
    }
  } finally {
    first.release();
  }
  const second = await pool.connect();
  try {
    const {
      rows: [reused],
    } = await second.query(
      `
      SELECT pg_backend_pid()=$2 AS same_backend,
        nullif(current_setting($1,true),'') IS NULL AS clean
    `,
      [context, firstPid],
    );
    assert(reused.same_backend && reused.clean);
  } finally {
    second.release();
  }
}

try {
  const input = developmentProfile();
  const runtime = sessionUrl(input, 'runtime', 'ibeseech_runtime');
  const migration = sessionUrl(input, 'migration', 'ibeseech_migrator');
  const passwords = [runtime, migration].map(({ password }) =>
    decodeURIComponent(password),
  );
  assert(
    new Set(passwords).size === 2 &&
      passwords.every(
        (password) =>
          password.length >= 12 &&
          !/^(?:MYPASSWORDHERE|RUNTIME_PASSWORD|MIGRATOR_PASSWORD|\[.+\]|<.+>)$/i.test(
            password,
          ),
      ),
    'Two distinct, non-placeholder credentials are required.',
  );
  step = 'separate migration login';
  await withClient(
    sessionClient(input, 'migration', 'ibeseech_migrator'),
    async (client) => {
      const {
        rows: [result],
      } = await client.query(`
      SELECT current_user='ibeseech_migrator' AND session_user=current_user AS own_identity,
        current_setting('search_path')='pg_catalog, ibeseech, pg_temp' AS safe_path
    `);
      assert(result.own_identity && result.safe_path);
      const roles = await assertBoundary(client);
      assert(roles.every(({ login }) => login));
    },
  );
  passed.push('certificate-verified migration login and scoped authority');

  step = 'separate runtime login and pool reuse';
  const pool = new Pool({ ...poolOptions(runtime), max: 1 });
  try {
    await verifyRuntime(pool);
  } finally {
    await pool.end();
  }
  passed.push(
    'certificate-verified runtime login, denied role assumption and clean pool reuse',
  );

  step = 'generated Prisma runtime checkout';
  const handle = await openDatabaseClient(input);
  try {
    await handle.client.$transaction(async (client) => {
      await client.$executeRaw`SET TRANSACTION READ ONLY`;
      const rows = await client.$queryRaw`
        SELECT current_user='ibeseech_runtime' AND current_database()='postgres'
          AND current_setting('transaction_read_only')='on' AS expected
      `;
      assert(rows[0]?.expected);
    });
  } finally {
    await handle.close();
  }
  passed.push(
    'generated Prisma Client used only the dedicated runtime identity',
  );
  console.log(JSON.stringify({ loginVerification: 'passed', passed }));
} catch (error) {
  console.error(
    JSON.stringify({
      loginVerification: 'failed',
      step,
      code: safeError(error),
      passed,
    }),
  );
  process.exitCode = 1;
}
