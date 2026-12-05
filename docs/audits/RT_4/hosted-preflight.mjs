import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { getCACertificates } from 'node:tls';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { poolOptions } from '../../../database/dist/src/configuration.js';
import {
  developmentProfile,
  sessionUrl,
  withClient,
  safeError,
} from '../../../database/security/target.mjs';

const candidate = 'f375648e64f203d14d1a59ebfa9265f56fe78fc1';
const deployed = '7c85330423a29f6213ffb4c05f755a1eda1cb1e9';
const verify = process.argv[2] === '--verify-execution';
const suspended = process.argv[2] === '--suspended-window' || verify;
assert(
  process.argv.length === 2 ||
    (process.argv.length === 3 && suspended && !verify) ||
    (process.argv.length === 4 && verify),
);
if (verify) assert.match(process.argv[3], /^\.tmp\/rt4-hosted-\d{17}$/);
const dir = resolve(
  '.tmp/rt4-hosted-' + new Date().toISOString().replaceAll(/[^0-9]/g, ''),
);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fromGit = (path) =>
  execFileSync('git', ['cat-file', 'blob', candidate + ':' + path]);
const records = readFileSync(
  new URL('./MIGRATIONS_REVIEW.sha256', import.meta.url),
)
  .toString()
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [sha256, path] = line.split(/\s+/);
    return { sha256, path };
  });
assert.equal(records.length, 62);
const migrationSql = records.map((x) => fromGit(x.path));
for (let i = 0; i < records.length; i++)
  assert.equal(hash(migrationSql[i]), records[i].sha256);
for (const x of records.slice(0, 59))
  assert.equal(
    hash(execFileSync('git', ['cat-file', 'blob', deployed + ':' + x.path])),
    x.sha256,
  );
const ledger = new Map(
  records.slice(0, 59).map((x) => [x.path.split('/')[2], x.sha256]),
);
const protectedTables = [
  'accounts',
  'provider_identities',
  'legal_receipts',
  'account_sessions',
  'member_profiles',
  'onboarding_drafts',
  'onboarding_writes',
  'dating_preferences',
  'profile_media',
  'profile_media_attempts',
  'authorization_staff',
  'authorization_contexts',
  'authorization_grants',
  'authorization_audit',
  'staff_sessions',
  'staff_profiles',
  'staff_credentials',
  'staff_invitations',
  'onboarding_configuration_versions',
  'onboarding_configuration_head',
  'onboarding_configuration_draft',
  'onboarding_configuration_assignments',
  'member_profile_privacy',
  'discovery_policy_versions',
  'discovery_policy_head',
  'discovery_policy_draft',
  'discovery_verification_evidence',
  'discovery_entitlement_evidence',
  'admission_operations',
  'registration_attempts',
  'admission_policy',
  'member_presence',
  'discovery_saved_filters',
  'discovery_blocks',
  'discovery_selected_locations',
  'required_legal_policies',
  'discovery_active_markets',
  'verification_policy_versions',
  'verification_cases',
  'verification_decision_requests',
  'member_location_state',
  'location_policy_versions',
  'location_policy_drafts',
];
const volatile = [
  'account_sessions',
  'member_presence',
  'staff_sessions',
  'authorization_contexts',
  'authorization_audit',
];
const fingerprint = (tables) =>
  'SELECT ' +
  tables
    .map(
      (table) =>
        "(SELECT encode(sha256(convert_to(coalesce(string_agg(v,chr(10) ORDER BY v),''),'UTF8')),'hex')" +
        ' FROM (SELECT ' +
        'to_jsonb(t)' +
        '::text AS v FROM ibeseech.' +
        table +
        ' t) q) AS ' +
        table,
    )
    .join(',');
const liveFingerprint = fingerprint(
  protectedTables.filter((table) => !volatile.includes(table)),
);
const liveCustodySql =
  liveFingerprint +
  ", (SELECT encode(sha256(convert_to(coalesce(string_agg(v,chr(10) ORDER BY v),''),'UTF8')),'hex') FROM (SELECT (to_jsonb(t)-ARRAY['last_seen_at','idle_deadline','expires_at','access_digest','refresh_digest','refresh_version','sealed_provider','provider_expires_at']::text[])::text AS v FROM ibeseech.account_sessions t) q) AS stable_member_sessions";
const ledgerSql =
  'SELECT migration_name,checksum,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS rolled_back,applied_steps_count,finished_at FROM ibeseech._prisma_migrations ORDER BY started_at,id';
const countsSql =
  "SELECT (SELECT count(*)::int FROM ibeseech.accounts) AS accounts,(SELECT count(*)::int FROM ibeseech.accounts WHERE onboarding_completed_at IS NOT NULL) AS onboarded,(SELECT count(*)::int FROM ibeseech.member_profiles) AS profiles,(SELECT count(*)::int FROM ibeseech.account_sessions) AS member_sessions,(SELECT count(*)::int FROM ibeseech.profile_media) AS media,(SELECT array_agg(country_code ORDER BY country_code) FROM ibeseech.discovery_active_markets WHERE environment='development') AS markets,(SELECT least(20,operational_maximum)::int FROM ibeseech.admission_policy WHERE id) AS capacity";
const policySql =
  "SELECT revision,settings#>>'{membershipRefresh,free,automaticMinutes}' AS automatic,settings#>>'{membershipRefresh,free,manualMinutes}' AS manual,settings#>>'{membershipRefresh,free,shared}' AS shared,settings FROM ibeseech.location_policy('development')";
const privilegeSql =
  "SELECT NOT has_function_privilege('ibeseech_runtime','ibeseech.location_policy_valid(jsonb)','EXECUTE') AND NOT has_function_privilege('ibeseech_staff_runtime','ibeseech.location_policy_valid(jsonb)','EXECUTE') AND has_function_privilege('ibeseech_staff_runtime','ibeseech.staff_database_command(text,text)','EXECUTE') AND NOT has_function_privilege('ibeseech_runtime','ibeseech.staff_database_command(text,text)','EXECUTE') AS protected";
const projection = migrationSql[60]
  .toString()
  .match(
    /CREATE FUNCTION ibeseech\.location_accepted_projection\(evidence ibeseech\.device_dating_location\)[\s\S]*? AS \$\$\n([\s\S]*?)\n\$\$;/,
  )?.[1];
assert(projection);
const projectionSql =
  `
  SELECT projected.*
  FROM ibeseech.device_dating_location e
  CROSS JOIN LATERAL (` +
  projection.replaceAll('evidence.', 'e.') +
  `) projected
`;
const coarseFingerprint = (source) =>
  `
  SELECT count(*)::int AS records,
     encode(sha256(convert_to(coalesce(string_agg(row_value,chr(10) ORDER BY row_value),''),'UTF8')),'hex') AS fingerprint
  FROM (SELECT to_jsonb(projected)::text AS row_value FROM (` +
  source +
  `) projected (
    profile_id,version,city_id,market,coarse_cell,coarse_accuracy,observed_at,accepted_at,
    evidence_expires_at,source_session,proof_version
  )) serialized
`;
const addedCustodyTables = [
  'auth_credential_attempt_windows',
  'auth_credential_attempt_roots',
  'account_restrictions',
  'market_publications',
  'market_drafts',
  'dating_preference_writes',
  'discovery_location_writes',
  'location_choice_operations',
  'device_dating_location',
  'device_location_challenge',
  'location_challenges',
  'location_request_budget',
  'discovery_exposure',
  'discovery_query_budget',
  'discovery_location_change_budget',
  'discovery_distance_disclosures',
  'discovery_page_snapshots',
  'discovery_media_leases',
];
const input = developmentProfile();
const target = sessionUrl(input, 'migration', 'ibeseech_migrator');
const backupFile = dir + '/development-59-preflight.dump.dpapi';
const report = { candidate, deployed, verifiedCandidateChecksums: 62 };
let stage = 'initialization',
  restore,
  archive,
  decrypted;
function docker(args, stdin) {
  const r = spawnSync('docker', args, {
    input: stdin,
    timeout: 95000,
    windowsHide: true,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (r.status !== 0) {
    const diagnostics = [
      'invalid snapshot identifier',
      'certificate verify failed',
      'permission denied',
      'row-level security',
      'could not connect',
      'role does not exist',
      'unrecognized configuration parameter',
      'no space left',
      'out of memory',
      'file exists',
      'image not found',
    ];
    throw Object.assign(new Error('Docker stage failed'), {
      kind:
        diagnostics.find((s) =>
          r.stderr?.toString().toLowerCase().includes(s),
        ) ??
        r.error?.code ??
        'redacted',
    });
  }
  return r.stdout;
}
function protect(action, bytes) {
  const command =
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $m=[IO.MemoryStream]::new(); [Console]::OpenStandardInput().CopyTo($m); $v=[Security.Cryptography.ProtectedData]::" +
    action +
    '($m.ToArray(),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::OpenStandardOutput().Write($v,0,$v.Length)';
  const r = spawnSync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
    {
      input: bytes,
      timeout: 90000,
      maxBuffer: 128 * 1024 * 1024,
      windowsHide: true,
    },
  );
  assert(r.status === 0 && r.stdout.length > 0);
  return r.stdout;
}
function assertLedger(rows) {
  const expected = new Map(ledger);

  assert.equal(rows.length, expected.size);
  for (const r of rows) {
    assert.equal(r.checksum, expected.get(r.migration_name));
    assert(r.finished && !r.rolled_back && r.applied_steps_count === 1);
    expected.delete(r.migration_name);
  }
  assert.equal(expected.size, 0);
}
async function http() {
  const origins = [
    'https://api-dev.ibeseech.com',
    'https://ibeseech-api-dev.onrender.com',
  ];
  for (const origin of origins) {
    const read = (path) =>
      fetch(origin + path, {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(75000),
      });
    if (suspended) {
      const response = await read('/version');
      assert([502, 503].includes(response.status));
      await response.body?.cancel();
      continue;
    }
    const versionResponse = await read('/version');
    assert(versionResponse.ok);
    const version = await versionResponse.json();
    const [readiness, auth] = await Promise.all(
      ['/health/ready', '/auth/availability'].map(async (path) => {
        const r = await read(path);
        assert(r.ok);
        return r.json();
      }),
    );
    assert.equal(version.build, 17);
    assert.equal(version.version, 1);
    assert.equal(version.environment, 'development');
    assert.equal(version.gitRevision, deployed);
    assert.equal(readiness.status, 'ready');
    assert(auth.email);
  }
  return origins.length;
}
async function readState(client) {
  const { rows } = await client.query(ledgerSql);
  assertLedger(rows);
  const one = async (sql) => (await client.query(sql)).rows[0];
  return {
    ledger: rows,
    counts: await one(countsSql),
    policy: await one(policySql),
    custody: await one(liveCustodySql),
    privileges: await one(privilegeSql),
  };
}
function client() {
  return new Client({ ...poolOptions(target), query_timeout: 24000 });
}
function ensurePolicy(state) {
  assert.equal(state.counts.capacity, 20);
  assert.deepEqual(state.counts.markets, ['US']);
  assert.equal(state.policy.revision, 2);
  assert.equal(state.policy.automatic, '1');
  assert.equal(state.policy.manual, '1');
  assert.equal(state.policy.shared, 'true');
  assert(state.privileges.protected);
}
async function verifyExecution() {
  const execution = resolve(process.argv[3]);
  const summary = JSON.parse(
    readFileSync(resolve(execution, 'preflight.json'), 'utf8'),
  );
  assert(
    summary.candidate === candidate &&
      summary.suspended &&
      summary.backup.restored,
  );
  const backup = readFileSync(
    resolve(execution, 'development-59-preflight.dump.dpapi'),
  );
  assert.equal(hash(backup), summary.backup.sha);
  const decoded = protect(
    'Unprotect',
    readFileSync(resolve(execution, 'protected-fingerprints.dpapi')),
  );
  const expected = JSON.parse(decoded.toString());
  decoded.fill(0);
  const origins = await http();
  const evidence = await withClient(client(), async (connection) => {
    await connection.query(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='20000ms'",
    );
    try {
      const rows = async (sql) => (await connection.query(sql)).rows;
      const one = async (sql) => (await rows(sql))[0];
      const actualLedger = await rows(ledgerSql);
      assert.equal(actualLedger.length, records.length);
      for (const [index, row] of actualLedger.entries()) {
        assert.equal(row.migration_name, records[index].path.split('/')[2]);
        assert.equal(row.checksum, records[index].sha256);
        assert(
          row.finished && !row.rolled_back && row.applied_steps_count === 1,
        );
      }
      assert.deepEqual(
        await one(fingerprint(protectedTables)),
        expected.snapshot,
      );
      assert.deepEqual(
        await one(fingerprint(addedCustodyTables)),
        expected.additionalCustody,
      );
      assert.deepEqual(await one(policySql), expected.policy);
      assert.deepEqual(await one(countsSql), summary.state);
      assert((await one(privilegeSql)).protected);
      const accepted = await one(
        coarseFingerprint('SELECT * FROM ibeseech.member_accepted_current'),
      );
      assert.deepEqual(accepted, expected.expectedCurrent);
      const security = await one(`
        SELECT
          (SELECT count(*)=8 AND bool_and(relrowsecurity AND relforcerowsecurity AND
             relowner='ibeseech_migrator'::regrole AND NOT has_table_privilege('ibeseech_runtime',oid,'SELECT,INSERT,UPDATE,DELETE')
             AND NOT has_table_privilege('ibeseech_staff_runtime',oid,'SELECT,INSERT,UPDATE,DELETE'))
             FROM pg_class WHERE relnamespace='ibeseech'::regnamespace AND relkind IN ('r','p')
               AND (left(relname,3)='rt_' OR relname='member_accepted_current')) AS isolated_tables,
          (SELECT relpersistence='p' FROM pg_class WHERE oid='ibeseech.member_accepted_current'::regclass) AS durable_current,
          (SELECT NOT EXISTS(SELECT FROM ibeseech.member_accepted_current WHERE coarse_accuracy<3200)) AS coarse_only,
          (SELECT count(*)=24 AND bool_and(tgenabled='O') FROM pg_trigger
             WHERE NOT tgisinternal AND (left(tgname,13)='rt_discovery_' OR tgname='remember_member_accepted_current')) AS protected_triggers,
          (SELECT NOT EXISTS(SELECT FROM pg_index x JOIN pg_class t ON t.oid=x.indrelid
             WHERE t.relnamespace='ibeseech'::regnamespace AND NOT (x.indisvalid AND x.indisready))) AS valid_indexes,
          (SELECT NOT EXISTS(SELECT FROM pg_constraint WHERE connamespace='ibeseech'::regnamespace AND NOT convalidated)) AS valid_constraints,
          (SELECT NOT EXISTS(SELECT FROM pg_proc p, LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
             WHERE p.pronamespace='ibeseech'::regnamespace AND p.prosecdef AND a.grantee=0 AND a.privilege_type='EXECUTE')) AS no_public_definers,
          current_user='ibeseech_migrator' AND session_user=current_user AND
            NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS migration_role
      `);
      assert(Object.values(security).every(Boolean));
      const roles =
        await rows(`SELECT rolname AS role, rolconnlimit AS limit FROM pg_roles
        WHERE rolname IN ('ibeseech_runtime','ibeseech_staff_runtime','ibeseech_migrator') ORDER BY rolname`);
      assert.deepEqual(roles, expected.roles);
      return {
        candidate,
        backupSha256: summary.backup.sha,
        originsStillSuspended: origins,
        applied: actualLedger.length,
        failedOrRolledBack: 0,
        protectedFingerprints:
          protectedTables.length + addedCustodyTables.length,
        acceptedCurrentProjectedRows: accepted.records,
        projectionMatched: true,
        policiesMatched: true,
        security,
        roleLimitsPreserved: true,
      };
    } finally {
      await connection.query('ROLLBACK');
    }
  });
  writeFileSync(
    resolve(execution, 'post-migration.json'),
    JSON.stringify(evidence, null, 2) + '\n',
    { flag: 'wx' },
  );
  console.log(JSON.stringify(evidence));
}

const dumpShell =
  'set -eu\nread -r PGHOST; read -r PGPORT; read -r PGUSER; read -r PGPASSWORD; read -r SNAPSHOT; read -r CRT\n' +
  'd=$(mktemp -d); trap \'rm -f "$d/ca.pem"; rmdir "$d"\' EXIT\n' +
  'printf \'%s\' "$CRT" | base64 -d > "$d/ca.pem"\nPGSSLROOTCERT="$d/ca.pem"; PGSSLMODE=verify-full; PGCONNECT_TIMEOUT=8; PGDATABASE=postgres\n' +
  'export PGHOST PGPORT PGUSER PGPASSWORD PGSSLROOTCERT PGSSLMODE PGCONNECT_TIMEOUT PGDATABASE\n' +
  'PGOPTIONS=\'-c default_transaction_read_only=on\' pg_dump --snapshot="$SNAPSHOT" --schema=ibeseech --strict-names --format=custom --enable-row-security --no-unlogged-table-data';
try {
  if (verify) {
    stage = 'verify hosted execution against encrypted snapshot';
    await verifyExecution();
    process.exit(0);
  }
  stage = 'verify private Development deployment profile';
  const render = parseEnv(readFileSync('.env.render', 'utf8'));
  assert.equal(render.APP_ENV, 'development');
  assert.equal(render.APPROVED_DEPLOY_SHA, deployed);
  assert.equal(render.LIMIT_USER, '20');
  assert.equal(render.DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS, '4000');
  assert.equal(render.AUTH_EMAIL_AVAILABLE, 'true');
  assert.equal(render.AUTH_PASSWORD_SIGNIN_AVAILABLE, 'true');
  assert.notEqual(render.REALTIME_ENABLED, 'true');
  report.deadlineMs = { statement: 4000, client: 4750, lock: 250, idle: 2000 };
  const validKey = (value) =>
    typeof value === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(value) &&
    Buffer.from(value, 'base64url').length === 32 &&
    Buffer.from(value, 'base64url').some((byte) => byte !== 0) &&
    Buffer.from(value, 'base64url').toString('base64url') === value;
  report.bindingRoot = {
    localProfile: validKey(input.AUTH_REGISTRATION_BINDING_KEY),
    renderProfile: validKey(render.AUTH_REGISTRATION_BINDING_KEY),
    same:
      input.AUTH_REGISTRATION_BINDING_KEY ===
      render.AUTH_REGISTRATION_BINDING_KEY,
  };
  assert(
    report.bindingRoot.localProfile &&
      report.bindingRoot.renderProfile &&
      report.bindingRoot.same,
  );

  stage = suspended ? 'public service suspension' : 'public Build 17 baseline';
  report.beforeOrigins = await http();
  stage = 'read-only execution snapshot';
  mkdirSync(dir, { recursive: true });
  await withClient(client(), async (c) => {
    await c.query(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='20000ms'",
    );
    try {
      const {
        rows: [cut],
      } = await c.query(
        'SELECT statement_timestamp() AS cutoff,pg_export_snapshot() AS snapshot',
      );
      report.cutoff = cut.cutoff.toISOString();
      assert(/^[0-9a-fA-F-]+$/.test(cut.snapshot));
      report.baseline = await readState(c);
      report.expectedCurrent = (
        await c.query(coarseFingerprint(projectionSql))
      ).rows[0];
      report.backfillCandidatesAtSnapshot = report.expectedCurrent.records;
      report.roles = (
        await c.query(
          "SELECT rolname AS role, rolconnlimit AS limit FROM pg_roles WHERE rolname IN ('ibeseech_runtime','ibeseech_staff_runtime','ibeseech_migrator') ORDER BY rolname",
        )
      ).rows;
      report.additionalCustody = (
        await c.query(fingerprint(addedCustodyTables))
      ).rows[0];
      ensurePolicy(report.baseline);
      report.backupCustody = (
        await c.query(fingerprint(protectedTables))
      ).rows[0];
      stage = 'export and encrypt scoped snapshot';
      const connection = [
        target.hostname,
        target.port,
        decodeURIComponent(target.username),
        decodeURIComponent(target.password),
        cut.snapshot,
        Buffer.from(getCACertificates('default').join('\n')).toString('base64'),
      ];
      assert(!connection.some((v) => /[\r\n]/.test(v)));
      archive = docker(
        [
          'run',
          '--rm',
          '--pull',
          'never',
          '-i',
          'postgres:17-alpine',
          'sh',
          '-c',
          dumpShell,
        ],
        connection.join('\n') + '\n',
      );
      assert.equal(archive.subarray(0, 5).toString(), 'PGDMP');
    } finally {
      await c.query('ROLLBACK');
    }
  });
  const encrypted = protect('Protect', archive);
  writeFileSync(backupFile, encrypted, { flag: 'wx' });
  decrypted = protect('Unprotect', readFileSync(backupFile));
  assert(archive.equals(decrypted));
  const toc = docker(
    [
      'run',
      '--rm',
      '--pull',
      'never',
      '-i',
      'postgres:17-alpine',
      'pg_restore',
      '--list',
    ],
    decrypted,
  )
    .toString()
    .split('\n')
    .filter((x) => /^\d+;/.test(x));
  assert(toc.some((x) => /TABLE DATA ibeseech _prisma_migrations/.test(x)));
  assert(
    !toc.some((x) =>
      /TABLE DATA (?!ibeseech\s)|TABLE DATA ibeseech device_(?:dating_location|location_challenge)\b/.test(
        x,
      ),
    ),
  );
  report.backup = {
    sha: hash(encrypted),
    bytes: encrypted.length,
    archiveEntries: toc.length,
    encryptedRoundTrip: true,
  };
  stage = 'isolated restore';
  restore = docker([
    'run',
    '--rm',
    '--pull',
    'never',
    '-d',
    '--network',
    'none',
    '--label',
    'ibeseech.task=p82-r14',
    '--tmpfs',
    '/var/lib/postgresql/data:rw,size=768m',
    '-e',
    'POSTGRES_PASSWORD=isolated-restore',
    '-e',
    'PGDATA=/var/lib/postgresql/data/pgdata',
    'public.ecr.aws/supabase/postgres:17.12.0.000',
    'postgres',
    '-c',
    'shared_preload_libraries=',
  ])
    .toString()
    .trim();
  for (let i = 0; i < 90; i++) {
    const ready = spawnSync(
      'docker',
      ['exec', restore, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
      { windowsHide: true },
    );
    if (ready.status === 0) break;
    assert(i < 89);
    await delay(350);
  }
  const psql = (sql, user = 'postgres') =>
    docker(
      [
        'exec',
        '-i',
        restore,
        'psql',
        '-XqAt',
        '-U',
        user,
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      sql,
    )
      .toString()
      .trim();
  psql('ALTER ROLE postgres SUPERUSER;', 'supabase_admin');
  psql(
    'CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions; CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT NOBYPASSRLS; CREATE ROLE ibeseech_runtime NOLOGIN NOINHERIT NOBYPASSRLS; CREATE ROLE ibeseech_staff_runtime NOLOGIN NOINHERIT NOBYPASSRLS; GRANT USAGE ON SCHEMA extensions TO ibeseech_migrator;',
  );
  docker(
    [
      'exec',
      '-i',
      restore,
      'pg_restore',
      '--exit-on-error',
      '--single-transaction',
      '-U',
      'postgres',
      '-d',
      'postgres',
    ],
    decrypted,
  );
  assert.equal(
    docker(['inspect', '--format', '{{.HostConfig.NetworkMode}}', restore])
      .toString()
      .trim(),
    'none',
  );
  const local = (sql) =>
    JSON.parse(
      psql("SET TIME ZONE 'UTC'; SELECT row_to_json(r) FROM (" + sql + ') r;'),
    );
  const restoredLedger = JSON.parse(
    psql("SELECT coalesce(jsonb_agg(r),'[]') FROM (" + ledgerSql + ') r;'),
  );
  assertLedger(restoredLedger);
  assert.deepEqual(local(fingerprint(protectedTables)), report.backupCustody);
  assert.deepEqual(local(countsSql), report.baseline.counts);
  report.backup.restored = true;
  stage = 'isolated exact migration rehearsal';

  const boundarySql = `SELECT jsonb_build_object(
    'memberClaim',has_function_privilege('ibeseech_runtime','ibeseech.auth_claim_credential_attempt(text,text,text,text)','EXECUTE'),
    'staffClaim',has_function_privilege('ibeseech_staff_runtime','ibeseech.auth_claim_credential_attempt(text,text,text,text)','EXECUTE'),
    'memberStaffCommand',has_function_privilege('ibeseech_runtime','ibeseech.staff_database_command(text,text)','EXECUTE'),
    'staffStaffCommand',has_function_privilege('ibeseech_staff_runtime','ibeseech.staff_database_command(text,text)','EXECUTE'),
    'attemptDirect',has_table_privilege('ibeseech_runtime','ibeseech.auth_credential_attempt_windows','SELECT'),
    'rootDirect',has_table_privilege('ibeseech_runtime','ibeseech.auth_credential_attempt_roots','SELECT'),
    'credentialForcedRls',(SELECT count(*)=2 FROM pg_class WHERE relnamespace='ibeseech'::regnamespace AND relname IN ('auth_credential_attempt_windows','auth_credential_attempt_roots') AND relforcerowsecurity)
  ) AS security`;
  const beforeLocation = local(`SELECT count(*)::int AS profiles,
    encode(sha256(convert_to(coalesce(string_agg(ibeseech.location_snapshot(p.id,c.version,'development','{}')::text,chr(10) ORDER BY p.id),''),'UTF8')),'hex') AS response
    FROM ibeseech.member_profiles p CROSS JOIN ibeseech.location_catalog c WHERE c.active`);
  for (const sql of migrationSql.slice(59))
    psql('SET ROLE ibeseech_migrator;\n' + sql.toString());
  assert.deepEqual(local(fingerprint(protectedTables)), report.backupCustody);
  assert.deepEqual(local(countsSql), report.baseline.counts);
  assert.deepEqual(local(policySql), report.baseline.policy);
  const afterLocation = local(`SELECT count(*)::int AS profiles,
    encode(sha256(convert_to(coalesce(string_agg(ibeseech.location_snapshot(p.id,c.version,'development','{}')::text,chr(10) ORDER BY p.id),''),'UTF8')),'hex') AS response
    FROM ibeseech.member_profiles p CROSS JOIN ibeseech.location_catalog c WHERE c.active`);
  const locationDelta = {
    responseHashMatched: afterLocation.response === beforeLocation.response,
    profileCountMatched: afterLocation.profiles === beforeLocation.profiles,
  };
  assert(locationDelta.profileCountMatched);
  const { state: rtState } = local(`SELECT jsonb_build_object(
    'allNewTablesForcedRls',(SELECT count(*)=8 AND bool_and(relrowsecurity AND relforcerowsecurity)
      FROM pg_class WHERE relnamespace='ibeseech'::regnamespace AND relkind IN ('r','p')
        AND (left(relname,3)='rt_' OR relname='member_accepted_current')),
    'protectedAcceptedCurrent',NOT has_table_privilege('ibeseech_runtime','ibeseech.member_accepted_current','SELECT,INSERT,UPDATE,DELETE')
      AND NOT has_table_privilege('ibeseech_staff_runtime','ibeseech.member_accepted_current','SELECT,INSERT,UPDATE,DELETE'),
    'loggedAcceptedCurrent',(SELECT relpersistence='p' FROM pg_class WHERE oid='ibeseech.member_accepted_current'::regclass),
    'protectedRealtimeTables',NOT EXISTS(SELECT 1 FROM pg_class
      WHERE relnamespace='ibeseech'::regnamespace AND relkind IN ('r','p') AND left(relname,3)='rt_'
      AND (has_table_privilege('ibeseech_runtime',oid,'SELECT,INSERT,UPDATE,DELETE')
      OR has_table_privilege('ibeseech_staff_runtime',oid,'SELECT,INSERT,UPDATE,DELETE')))
    ) AS state`);
  assert(
    rtState.allNewTablesForcedRls &&
      rtState.protectedAcceptedCurrent &&
      rtState.loggedAcceptedCurrent &&
      rtState.protectedRealtimeTables,
  );
  assert.equal(
    local(
      "SELECT count(*)::int AS unprotected FROM pg_class WHERE relnamespace='ibeseech'::regnamespace AND relkind IN ('r','p') AND (left(relname,3)='rt_' OR relname='member_accepted_current') AND NOT (relrowsecurity AND relforcerowsecurity)",
    ).unprotected,
    0,
  );
  const { security } = local(boundarySql);
  assert.deepEqual(security, {
    memberClaim: true,
    staffClaim: false,
    memberStaffCommand: false,
    staffStaffCommand: true,
    attemptDirect: false,
    rootDirect: false,
    credentialForcedRls: true,
  });
  report.rehearsal = {
    migrations: records.slice(59).map((x) => x.path.split('/')[2]),
    protectedFingerprints: protectedTables.length,
    locationDelta,
    existingPoliciesPreserved: true,
    security,
    rtState,
    archiveNetworkIsolated: true,
  };
  report.afterOrigins = await http();
  writeFileSync(
    dir + '/protected-fingerprints.dpapi',
    protect(
      'Protect',
      Buffer.from(
        JSON.stringify({
          snapshot: report.backupCustody,
          live: report.baseline.custody,
          policy: report.baseline.policy,
          expectedCurrent: report.expectedCurrent,
          additionalCustody: report.additionalCustody,
          roles: report.roles,
        }),
      ),
    ),
    { flag: 'wx' },
  );
  const safe = {
    candidate,
    deployed,
    cutoff: report.cutoff,
    origins: report.afterOrigins,
    suspended,
    backfillCandidatesAtSnapshot: report.backfillCandidatesAtSnapshot,
    appliedChecksums: report.baseline.ledger.length,
    verifiedCandidateChecksums: 62,
    state: report.baseline.counts,
    free: {
      automatic: report.baseline.policy.automatic,
      manual: report.baseline.policy.manual,
      shared: report.baseline.policy.shared,
    },
    bindingRoot: report.bindingRoot,
    privateProfileDeadlineMs: report.deadlineMs,
    backup: report.backup,
    rehearsal: report.rehearsal,
  };
  writeFileSync(dir + '/preflight.json', JSON.stringify(safe, null, 2) + '\n');
  console.log(JSON.stringify({ ...safe, evidenceDirectory: dir }));
} catch (e) {
  console.error(
    JSON.stringify({
      stage,
      kind: e.kind ?? safeError(e),
      code: e.code ?? null,
    }),
  );
  process.exitCode = 1;
} finally {
  archive?.fill(0);
  decrypted?.fill(0);
  if (restore) {
    try {
      docker(['stop', restore]);
    } catch {}
  }
}
