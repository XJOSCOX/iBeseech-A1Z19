import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import process from 'node:process';
import {
  developmentProfile,
  safeError,
  sessionClient,
  sessionUrl,
  withClient,
} from '../../../database/security/target.mjs';

const approved = 'f375648e64f203d14d1a59ebfa9265f56fe78fc1';
const pendingMigrations = [
  '20261205000100_realtime_foundation',
  '20261205000200_persistent_accepted_locations',
  '20261205000300_live_discovery',
];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const origins = [
  'https://api-dev.ibeseech.com',
  'https://ibeseech-api-dev.onrender.com',
];

function fromCandidate(path) {
  return execFileSync('git', ['cat-file', 'blob', approved + ':' + path]);
}

function stageCandidate() {
  const expected = readFileSync(
    new URL('./MIGRATIONS_REVIEW.sha256', import.meta.url),
    'utf8',
  )
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(/\s+/));
  assert.equal(expected.length, 62);
  const root = mkdtempSync(resolve('.tmp', 'rt4-prisma-'));
  for (const [hash, file] of expected) {
    assert.match(
      file,
      /^database\/migrations\/\d{14}_[a-z0-9_]+\/migration\.sql$/,
    );
    const bytes = fromCandidate(file);
    assert.equal(digest(bytes), hash);
    const directory = file.split('/')[2];
    const target = resolve(root, 'migrations', directory);
    mkdirSync(target, { recursive: true });
    writeFileSync(resolve(target, 'migration.sql'), bytes, { flag: 'wx' });
  }
  const ledger = expected.map(([sha, file]) => ({
    name: file.split('/')[2],
    sha,
  }));
  assert.deepEqual(
    ledger.slice(59).map((entry) => entry.name),
    pendingMigrations,
  );
  assert.equal(new Set(ledger.map((entry) => entry.name)).size, 62);
  mkdirSync(resolve(root, 'prisma'));
  writeFileSync(
    resolve(root, 'prisma/schema.prisma'),
    fromCandidate('database/prisma/schema.prisma'),
  );
  writeFileSync(
    resolve(root, 'migrations/migration_lock.toml'),
    fromCandidate('database/migrations/migration_lock.toml'),
  );
  const config = resolve(root, 'prisma.config.mjs');
  writeFileSync(
    config,
    "import { defineConfig } from 'prisma/config'; export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'migrations' }, datasource: { url: process.env.IB_RT4_PRISMA_TARGET } });\n",
  );
  return { config, ledger };
}

async function readLedger(profile, expected) {
  return withClient(
    sessionClient(profile, 'migration', 'ibeseech_migrator'),
    async (client) => {
      await client.query('BEGIN READ ONLY');
      try {
        const { rows } = await client.query(`
        SELECT migration_name, checksum, finished_at IS NOT NULL AS finished,
          rolled_back_at IS NULL AS retained, applied_steps_count
        FROM ibeseech._prisma_migrations ORDER BY started_at, id
      `);
        assert([59, 62].includes(rows.length));
        for (const [index, row] of rows.entries()) {
          assert.equal(row.migration_name, expected[index].name);
          assert.equal(row.checksum, expected[index].sha);
          assert(row.finished && row.retained && row.applied_steps_count === 1);
        }
        return rows.length;
      } finally {
        await client.query('ROLLBACK');
      }
    },
  );
}

async function requireDrainedLocationTables(profile) {
  await withClient(
    sessionClient(profile, 'migration', 'ibeseech_migrator'),
    async (client) => {
      await client.query('BEGIN READ ONLY');
      try {
        const {
          rows: [result],
        } = await client.query(`
          SELECT count(*)::int AS location_locks
          FROM pg_catalog.pg_locks l
          JOIN pg_catalog.pg_class c ON c.oid = l.relation
          WHERE l.database = (SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database())
            AND c.relnamespace = 'ibeseech'::regnamespace
            AND c.relname IN (
              'device_dating_location', 'device_location_challenge', 'member_location_state',
              'dating_preferences', 'discovery_selected_locations'
            )
            AND l.pid IS DISTINCT FROM pg_backend_pid()
        `);
        assert.equal(
          result.location_locks,
          0,
          'Location tables must have no remaining holders or waiters.',
        );
      } finally {
        await client.query('ROLLBACK');
      }
    },
  );
}

async function main() {
  const [, , action, authorization] = process.argv;
  assert(
    action === 'status' ||
      (action === 'deploy' && authorization === '--approved-suspended-window'),
  );
  const profile = developmentProfile();
  const url = sessionUrl(profile, 'migration', 'ibeseech_migrator');
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  url.searchParams.set(
    'sslcert',
    resolve('local-config/supabase-ca.pem').replaceAll('\\', '/'),
  );
  url.searchParams.set('schema', 'ibeseech');
  url.searchParams.set('connect_timeout', '10');
  mkdirSync('.tmp', { recursive: true });
  const { config, ledger } = stageCandidate();
  const applied = await readLedger(profile, ledger);
  if (action === 'deploy') {
    assert.equal(applied, 59);
    // Dashboard suspension, all worker retirement and the actual database drain
    // are independently verified by the operator before supplying this option.
    for (const origin of origins) {
      const response = await fetch(origin + '/version', {
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      assert(
        [502, 503].includes(response.status),
        'Both API origins must be unavailable.',
      );
      await response.body?.cancel();
    }
    await requireDrainedLocationTables(profile);
  }
  const env = {
    ...process.env,
    IB_RT4_PRISMA_TARGET: url.href,
    NO_COLOR: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
    CHECKPOINT_DISABLE: '1',
  };
  delete env.DATABASE_URL;
  delete env.DIRECT_DATABASE_URL;
  if (action === 'status')
    env.PGOPTIONS = '-c default_transaction_read_only=on';
  else delete env.PGOPTIONS;
  const result = spawnSync(
    process.execPath,
    [
      'node_modules/prisma/build/index.js',
      'migrate',
      action,
      '--config',
      config,
    ],
    {
      env,
      encoding: 'utf8',
      timeout: 140_000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
  const summary = String(result.stdout) + '\n' + String(result.stderr);
  const names = pendingMigrations.filter((name) => summary.includes(name));
  const states = {
    scoped: summary
      .split('\n')
      .some(
        (line) =>
          line.startsWith('Datasource "db": PostgreSQL database "postgres"') &&
          /\bschemas? "ibeseech"/.test(line.split(' at ')[0]),
      ),
    codes: Array.from(new Set(summary.match(/\bP\d{4}\b/g) ?? [])),
  };
  if (action === 'deploy') {
    assert(result.status === 0 && states.scoped && !states.codes.length);
    assert.deepEqual(names, pendingMigrations);
    assert.equal(await readLedger(profile, ledger), 62);
  } else if (applied === 59) {
    assert(
      result.status === 1 &&
        states.scoped &&
        !states.codes.length &&
        summary.includes('not yet been applied'),
    );
    assert.deepEqual(names, pendingMigrations);
  } else {
    assert(
      result.status === 0 &&
        states.scoped &&
        !states.codes.length &&
        summary.includes('Database schema is up to date'),
    );
  }
  console.log(
    JSON.stringify({
      action,
      candidate: approved,
      checksums: 62,
      applied: action === 'deploy' ? 62 : applied,
      pending: action === 'status' && applied === 59 ? pendingMigrations : [],
      uncommittedRollbacksOrFailures: 0,
      prismaConfig: relative(process.cwd(), config).replaceAll('\\', '/'),
    }),
  );
}

main().catch((error) => {
  console.error(JSON.stringify({ status: 'stopped', code: safeError(error) }));
  process.exitCode = 1;
});
