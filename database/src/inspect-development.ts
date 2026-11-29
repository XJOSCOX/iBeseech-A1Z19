import { readFileSync } from 'node:fs';
import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';
import { parseEnv } from 'node:util';
import { Pool, type PoolClient } from 'pg';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import {
  databaseUrl,
  poolOptions,
  type DatabasePurpose,
} from './configuration.js';
import { openDatabaseClient } from './index.js';

const identity = `
  SELECT current_database() = $1 AS expected_database,
    current_setting('server_version_num')::integer AS server_version_number,
    current_setting('max_connections')::integer AS server_connection_limit,
    current_setting('transaction_read_only') = 'on' AS read_only,
    EXISTS (SELECT FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl) AS backend_leg_tls,
    CASE WHEN current_user = 'postgres' THEN 'bootstrap' ELSE 'other' END AS role_kind,
    r.rolsuper AS superuser, r.rolbypassrls AS bypass_rls, r.rolcreaterole AS create_role,
    r.rolcreatedb AS create_database, r.rolconnlimit AS role_connection_limit,
    pg_has_role(r.oid, d.datdba, 'USAGE') AS database_owner_authority
  FROM pg_roles r JOIN pg_database d ON d.datname = current_database()
  WHERE r.rolname = current_user
`;

const privileges = `
  SELECT r.rolname::text AS role, r.rolbypassrls AS bypass_rls,
    has_schema_privilege(r.oid, n.oid, 'USAGE') AS public_usage,
    has_schema_privilege(r.oid, n.oid, 'CREATE') AS public_create,
    (SELECT count(*)::integer FROM pg_class c
      WHERE c.relnamespace = n.oid AND c.relkind IN ('r','p')
      AND has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
      AS public_tables_with_grants
  FROM pg_roles r CROSS JOIN pg_namespace n
  WHERE r.rolname IN ('anon','authenticated','service_role') AND n.nspname = 'public'
  ORDER BY r.rolname
`;

const defaults = `
  SELECT CASE WHEN a.defaclnamespace = 0 THEN 'global' ELSE 'public' END AS scope,
    a.defaclrole = current_user::regrole AS current_role_defaults,
    COALESCE(r.rolname::text,'PUBLIC') AS grantee,
    array_agg(DISTINCT grant_item.privilege_type ORDER BY grant_item.privilege_type) AS privileges
  FROM pg_default_acl a CROSS JOIN LATERAL aclexplode(a.defaclacl) grant_item
  LEFT JOIN pg_roles r ON r.oid = grant_item.grantee
  WHERE a.defaclobjtype = 'r'
    AND (a.defaclnamespace = 0 OR a.defaclnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public'))
    AND (grant_item.grantee = 0 OR r.rolname IN ('anon','authenticated','service_role'))
  GROUP BY 1,2,3 ORDER BY 1,2,3
`;

const protection = `
  SELECT
    (SELECT count(*)::integer FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p')) AS public_tables,
    (SELECT count(*)::integer FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND c.relrowsecurity) AS public_tables_with_rls,
    (SELECT count(*)::integer FROM pg_policies WHERE schemaname = 'public') AS public_policies,
    (SELECT count(*)::integer FROM pg_event_trigger e JOIN pg_proc p ON p.oid = e.evtfoid
      WHERE e.evtenabled IN ('O','A') AND e.evtevent = 'ddl_command_end'
        AND (e.evtname ~* '(rls|row.security)' OR p.proname ~* '(rls|row.security)')) AS possible_auto_rls_triggers,
    EXISTS (SELECT FROM pg_available_extensions WHERE name = 'postgis') AS postgis_available,
    EXISTS (SELECT FROM pg_extension WHERE extname = 'postgis') AS postgis_enabled,
    EXISTS (SELECT FROM pg_namespace n CROSS JOIN LATERAL
      aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) acl
      WHERE n.nspname = 'public' AND acl.grantee = 0 AND acl.privilege_type = 'CREATE') AS public_has_create,
    to_regclass('public._prisma_migrations') IS NOT NULL AS migration_history_present
`;

const anticipatedErrors = new Set([
  '28P01',
  '42501',
  '57014',
  'ECONNREFUSED',
  'ECONNRESET',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'SELF_SIGNED_CERT_IN_CHAIN',
]);

async function inspect(url: URL, purpose: DatabasePurpose): Promise<boolean> {
  const pool = new Pool({ ...poolOptions(url), max: 1 });
  let client: PoolClient | undefined;
  let report: object;
  let step = 'connect';
  let passed = false;
  try {
    client = await pool.connect();
    step = 'read-only transaction';
    await client.query('BEGIN READ ONLY');
    await client.query('SET LOCAL statement_timeout = 10000');
    const observation = (await client.query(identity, ['postgres'])).rows[0];
    if (!observation?.expected_database || !observation?.read_only) {
      throw new Error('Unexpected database identity or transaction mode.');
    }
    const session = url.port === '5432';
    if (session) {
      step = 'session prepared statement';
      for (const value of [21, 22]) {
        const result = await client.query({
          name: 'ibeseech-foundation-parameter',
          text: 'SELECT $1::integer AS value',
          values: [value],
        });
        if (result.rows[0]?.value !== value) {
          throw new Error('Unexpected prepared statement result.');
        }
      }
    }
    step = 'catalog inspection';
    report = {
      ...observation,
      named_prepare_reused: session,
      ...(purpose === 'migration'
        ? {
            rolePrivileges: (await client.query(privileges)).rows,
            defaultTableGrants: (await client.query(defaults)).rows,
            protections: (await client.query(protection)).rows[0],
          }
        : {}),
    };
    passed = true;
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? error.code
        : undefined;
    report = {
      step,
      code:
        typeof code === 'string' && anticipatedErrors.has(code)
          ? code
          : 'unclassified',
    };
  } finally {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        passed = false;
        report = { step: 'read-only transaction rollback' };
      } finally {
        client.release(true);
      }
    }
    try {
      await pool.end();
    } catch {
      passed = false;
      report = { step: 'pool cleanup' };
    }
  }
  console.log(JSON.stringify({ purpose, passed, ...report }));
  return passed;
}

async function inspectPrismaSession(input: EnvironmentInput): Promise<boolean> {
  let passed: boolean;
  try {
    const connection = await openDatabaseClient(input);
    try {
      passed = await connection.client.$transaction(async (client) => {
        await client.$executeRaw`SET TRANSACTION READ ONLY`;
        const rows = await client.$queryRaw<
          { expected: boolean; read_only: boolean }[]
        >`
          SELECT current_database() = ${'postgres'} AS expected,
            current_setting('transaction_read_only') = 'on' AS read_only
        `;
        return rows[0]?.expected === true && rows[0]?.read_only === true;
      });
    } finally {
      await connection.close();
    }
  } catch {
    passed = false;
  }
  console.log(JSON.stringify({ purpose: 'prisma-session-candidate', passed }));
  return passed;
}

try {
  const input = parseEnv(
    readFileSync(new URL('../../../.env', import.meta.url), 'utf8'),
  );
  if (input.APP_ENV !== 'development' || !input.SUPABASE_URL) {
    throw new Error('Expected the approved Development profile.');
  }
  const projectHost = new URL(input.SUPABASE_URL).hostname;
  const project = projectHost.split('.')[0];
  const runtime = databaseUrl(input, 'runtime');
  const migration = databaseUrl(input, 'migration');
  if (
    !project ||
    projectHost !== project + '.supabase.co' ||
    ![runtime, migration].every(
      (url) =>
        /^aws-\d+-us-west-2\.pooler\.supabase\.com$/.test(url.hostname) &&
        decodeURIComponent(url.username).endsWith('.' + project) &&
        url.pathname === '/postgres' &&
        url.searchParams.has('sslmode'),
    ) ||
    !['6543', '5432'].includes(runtime.port) ||
    migration.port !== '5432'
  ) {
    throw new Error(
      'Connection targets do not match the Development project profile.',
    );
  }
  const runtimeOk = await inspect(runtime, 'runtime');
  const migrationOk = await inspect(migration, 'migration');
  // Use the session endpoint as a diagnostic candidate without changing .env.
  const prismaOk =
    migrationOk &&
    (await inspectPrismaSession({
      ...input,
      DATABASE_URL: migration.href,
    }));
  if (!runtimeOk || !migrationOk || !prismaOk) process.exitCode = 1;
} catch {
  console.error(
    'Development inspection could not start. Configuration details suppressed.',
  );
  process.exitCode = 1;
}
