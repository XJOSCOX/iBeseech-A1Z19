import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  compareDiscovery,
  compareRetentionSpot,
} from './compare-discovery.mjs';
import { verifyDiscoveryReplay } from './verify-discovery-replay.mjs';
import { verifyRetentionContention } from './verify-retention-contention.mjs';
import { verifyDiscoveryRetention } from './verify-discovery-retention.mjs';

const folder = resolve(process.argv[2] ?? '.tmp/p82-r11');
mkdirSync(folder, { recursive: true });
const runtimeArchitecture = process.argv[3] === '--runtime-architecture';
const integratedRehearsal = process.argv[3] === '--integrated-rehearsal';
const cleanArchitecture = process.argv[3] === '--clean-runtime-architecture';
const architecture = runtimeArchitecture || cleanArchitecture;
const retention = [
  '--compare-retention',
  '--retention-contention',
  '--spot-retention',
  '--replay-retention',
  '--clean-retention',
  '--verify-retention',
].includes(process.argv[3]);
const rtShared = ['--rt-shared-upgrade', '--rt-shared-clean'].includes(
  process.argv[3],
);
const startupRelease = process.argv[3] === '--startup-release';
const startupReceiptAudit = process.argv[3] === '--startup-receipt-audit';
const fullBootstrap =
  process.argv[3] === '--full-bootstrap' ||
  startupReceiptAudit ||
  startupRelease;
const sessionObservation =
  process.argv[3] === '--session-observation' || fullBootstrap;
const sessionLockStudy =
  process.argv[3] === '--session-lock-study' || sessionObservation;
const captureCandidate =
  process.argv[3] === '--performance-capture' || sessionLockStudy;
const dependencyInvestigation =
  process.argv[3] === '--startup-dependencies' || captureCandidate;
const startupWindows = process.argv[3] === '--startup-windows';
const rtBuild19Live =
  process.argv[3] === '--rt-build19-live-clean' ||
  startupWindows ||
  dependencyInvestigation;
const rtLive =
  rtShared ||
  rtBuild19Live ||
  ['--rt-live-upgrade', '--rt-live-clean'].includes(process.argv[3]);
const rtLocation =
  rtLive ||
  ['--rt-location-upgrade', '--rt-location-clean'].includes(process.argv[3]);
const rtUpgrade =
  [
    '--rt-upgrade',
    '--rt-location-upgrade',
    '--rt-live-upgrade',
    '--rt-shared-upgrade',
  ].includes(process.argv[3]) || sessionObservation;
const rtFoundation =
  rtLocation || ['--rt-upgrade', '--rt-clean'].includes(process.argv[3]);
const rtDiscovery = rtFoundation || process.argv[3] === '--rt-discovery';
const baselineCount = rtDiscovery
  ? 59
  : architecture
    ? 58
    : retention
      ? 57
      : 56;
const baselineSha = rtDiscovery
  ? '7c85330423a29f6213ffb4c05f755a1eda1cb1e9'
  : architecture
    ? '96af90b3c2cd1ae60baea6a11730ac271675b0f6'
    : retention
      ? '75960753ea0024813f825b266a58a1abb8c7793e'
      : '7f5c94f70c6d559332747775fe3d2bfadf4fdb0e';
const migrations = readdirSync('database/migrations')
  .filter((name) => /^\d{14}_/.test(name))
  .sort()
  .slice(0, baselineCount);
assert.equal(migrations.length, baselineCount);
const commands = migrations.map((name) => {
  const path = 'database/migrations/' + name + '/migration.sql';
  const bytes = execFileSync('git', [
    'cat-file',
    'blob',
    baselineSha + ':' + path,
  ]);
  assert.equal(
    bytes.toString(),
    readFileSync(path, 'utf8').replaceAll(/\r\n/g, '\n'),
  );
  return {
    path,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
});
const image = 'public.ecr.aws/supabase/postgres:17.12.0.000';
const docker = (args, options = {}) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 48 * 1024 * 1024,
    ...options,
  }).trim();
const fixturePassword = randomBytes(24).toString('hex');
const loopback = runtimeArchitecture || integratedRehearsal || rtFoundation;
const container = docker(
  [
    'run',
    '--pull',
    'never',
    '--rm',
    ...(loopback ? ['-p', '127.0.0.1::5432'] : ['--network', 'none']),
    '--label',
    'ibeseech.task=P8.2-R1.1',
    '-e',
    'POSTGRES_PASSWORD',
    '-d',
    image,
    'postgres',
    '-c',
    'shared_preload_libraries=',
    ...(loopback ? ['-c', 'listen_addresses=*'] : []),
  ],
  {
    env: { ...process.env, POSTGRES_PASSWORD: fixturePassword },
  },
);
const psql = (sql, user = 'postgres', db = 'postgres') =>
  docker(
    [
      'exec',
      '-i',
      container,
      'psql',
      '-XqAt',
      '-U',
      user,
      '-d',
      db,
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql },
  );
const local = (sql) => psql(sql, 'postgres', 'audit_schema');
const owner = (sql) => local('SET ROLE ibeseech_migrator;\n' + sql);
const pg = `
WITH ns AS (SELECT oid FROM pg_namespace WHERE nspname='ibeseech'),
relations AS (SELECT c.* FROM pg_class c,ns WHERE c.relnamespace=ns.oid),
routines AS (SELECT p.* FROM pg_proc p,ns WHERE p.pronamespace=ns.oid)
SELECT jsonb_build_object(
 'relations',(SELECT jsonb_agg(jsonb_build_object('name',relname,'kind',relkind,'owner',pg_get_userbyid(relowner),
  'persistence',relpersistence,'rls',relrowsecurity,'forced',relforcerowsecurity,'acl',relacl,
  'view',CASE WHEN relkind IN ('v','m') THEN pg_get_viewdef(oid,true) END) ORDER BY relname)
  FROM relations WHERE relkind IN ('r','p','v','m','S','f')),
 'columns',(SELECT jsonb_agg(jsonb_build_object('table',r.relname,'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
  'notNull',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,'acl',a.attacl) ORDER BY r.relname,a.attnum)
  FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid LEFT JOIN pg_attrdef d ON (d.adrelid,d.adnum)=(r.oid,a.attnum)
  WHERE r.relkind IN ('r','p','v','m','f') AND a.attnum>0 AND NOT a.attisdropped),
 'functions',(SELECT jsonb_agg(jsonb_build_object('name',proname,'arguments',pg_get_function_identity_arguments(oid),
  'returns',pg_get_function_result(oid),'securityDefiner',prosecdef,'config',proconfig,'owner',pg_get_userbyid(proowner),
  'acl',proacl,'member',has_function_privilege('ibeseech_runtime',oid,'EXECUTE'),
  'staff',has_function_privilege('ibeseech_staff_runtime',oid,'EXECUTE'),
  'public',EXISTS(SELECT FROM aclexplode(coalesce(proacl,acldefault('f',proowner))) g WHERE g.grantee=0 AND g.privilege_type='EXECUTE')) ORDER BY proname,oid)
  FROM routines),
 'constraints',(SELECT jsonb_agg(jsonb_build_object('name',c.conname,'type',c.contype,'relation',r.relname,
  'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid,true)) ORDER BY r.relname,c.conname)
  FROM pg_constraint c,ns LEFT JOIN relations r ON true WHERE c.connamespace=ns.oid AND c.conrelid=r.oid),
 'indexes',(SELECT jsonb_agg(jsonb_build_object('name',i.relname,'relation',r.relname,'definition',pg_get_indexdef(p.indexrelid),
   'valid',p.indisvalid,'ready',p.indisready,'unique',p.indisunique,'primary',p.indisprimary) ORDER BY i.relname)
   FROM pg_index p JOIN relations i ON i.oid=p.indexrelid JOIN relations r ON r.oid=p.indrelid),
 'triggers',(SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'relation',r.relname,'internal',t.tgisinternal,
  'enabled',t.tgenabled,'definition',CASE WHEN NOT t.tgisinternal THEN pg_get_triggerdef(t.oid,true) END)
  ORDER BY r.relname,t.tgname) FROM pg_trigger t JOIN relations r ON r.oid=t.tgrelid),
 'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname),'[]') FROM pg_policies p WHERE schemaname='ibeseech'),
 'roles',(SELECT jsonb_agg(jsonb_build_object('role',rolname,'superuser',rolsuper,'bypassRls',rolbypassrls,
  'createRole',rolcreaterole,'inherit',rolinherit) ORDER BY rolname) FROM pg_roles WHERE rolname LIKE 'ibeseech_%')
);
`;
const seeds = `
INSERT INTO ibeseech.admission_policy(id,environment,required_policy_keys)
 VALUES(true,'local',ARRAY['terms']) ON CONFLICT DO NOTHING;
INSERT INTO ibeseech.legal_policy_references(policy_key,version,language,digest,kind)
 VALUES('terms','1','en',repeat('a',64),'ACCEPTANCE') ON CONFLICT DO NOTHING;
INSERT INTO ibeseech.required_legal_policies(policy_key,language,reference_id)
 SELECT policy_key,language,id FROM ibeseech.legal_policy_references
 WHERE policy_key='terms' ON CONFLICT DO NOTHING;
INSERT INTO ibeseech.location_catalog(version,city_sha256,boundary_sha256,boundary_source,active)
 VALUES('audit-fixture',repeat('a',64),repeat('b',64),'synthetic rectangle',true);
INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
 VALUES('audit-fixture','US',extensions.st_multi(extensions.st_makeenvelope(-99,29,-96,32,4326)));
INSERT INTO ibeseech.discovery_active_markets(environment,country_code) VALUES('local','US') ON CONFLICT DO NOTHING;
INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
 SELECT 'audit-fixture',n,'US','Synthetic City '||n,
 extensions.st_setsrid(extensions.st_makepoint(-97.74+(n%50)*0.01,30.27+(n/50)*0.01),4326)::extensions.geography
 FROM generate_series(1,2500)n;
`;
const addMembers = (first, last) => `
CREATE TEMP TABLE audit_actors AS SELECT n,gen_random_uuid() AS id,gen_random_uuid() AS session,
  gen_random_uuid() AS ident,gen_random_uuid() AS operation FROM generate_series(${first},${last})n;
INSERT INTO ibeseech.accounts(id,onboarding_completed_at) SELECT id,now() FROM audit_actors;
INSERT INTO ibeseech.registration_attempts(id,binding,environment,state,reserved_until,finished_at)
 SELECT operation,'v1.'||repeat('a',64),'local','complete',now()+interval '1 hour',now() FROM audit_actors;
INSERT INTO ibeseech.admission_operations(id,account_id,provisioning) SELECT operation,id,operation FROM audit_actors;
INSERT INTO ibeseech.provider_identities(id,account_id,issuer,subject,verified_method)
 SELECT ident,id,'${rtFoundation ? 'https://fixture.supabase.co/auth/v1' : 'https://fixture.invalid'}','audit-'||n,'PASSWORD' FROM audit_actors;
INSERT INTO ibeseech.legal_receipts(account_id,reference_id)
 SELECT a.id,r.id FROM audit_actors a CROSS JOIN ibeseech.legal_policy_references r WHERE r.policy_key='terms';
INSERT INTO ibeseech.member_profiles(account_id) SELECT id FROM audit_actors;
INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
 SELECT p.id,1,1,jsonb_build_object('firstName','Fixture','birthDate','1990-01-01',
  'sex',CASE WHEN a.n=1 THEN 'man' ELSE 'woman' END,
  'datingPreference',CASE WHEN a.n=1 THEN 'women' ELSE 'men' END,'relationshipIntentions','long_term','interests','music')
 FROM audit_actors a JOIN ibeseech.member_profiles p ON p.account_id=a.id;
INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,observed_at,expires_at,region_code,
 coarse_point,approximate_cell_point,accuracy_metres,proof_version)
 SELECT p.id,'audit-fixture',NULL,now(),now()+interval '1 day','US',c.center,c.center,3200,2
 FROM audit_actors a JOIN ibeseech.member_profiles p ON p.account_id=a.id
 CROSS JOIN ibeseech.location_city_reference c WHERE c.version='audit-fixture' AND c.geoname_id=1;
INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,position,state,expires_at,width,
 height,processed_bytes,attempt_id)
 SELECT gen_random_uuid(),p.id,'photo','image/jpeg',300000,pos,'review',now()+interval '1 day',1080,1350,300000,gen_random_uuid()
 FROM audit_actors a JOIN ibeseech.member_profiles p ON p.account_id=a.id CROSS JOIN generate_series(0,1)pos;
INSERT INTO ibeseech.account_sessions(id,account_id,identity_id,provider_session_id,original_method,environment,
 state,created_at,last_seen_at,expires_at,access_digest,refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
 SELECT a.session,a.id,a.ident,'audit-'||a.n,'PASSWORD','local','ACTIVE',now(),now(),now()+interval '1 hour',
 'v1.'||lpad(a.n::text,64,'0'),'v1.'||lpad((a.n+1000)::text,64,'0'),'v1.synthetic',now()+interval '1 hour',
 now()+interval '90 days',now()+interval '30 days' FROM audit_actors a;
${
  rtLocation
    ? `UPDATE ibeseech.device_dating_location l SET accepted_at=l.observed_at,evidence_session=a.session
  FROM audit_actors a JOIN ibeseech.member_profiles p ON p.account_id=a.id WHERE l.profile_id=p.id;`
    : ''
}
DROP TABLE audit_actors;
`;
const protectedLocationUpgradeRows = [
  'accounts',
  'account_sessions',
  'member_profiles',
  'profile_media',
  'dating_preferences',
  'member_location_state',
  'member_profile_privacy',
  'discovery_active_markets',
  'location_policy_versions',
]
  .map(
    (
      table,
    ) => `(SELECT sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)),'[]')::text,'UTF8'))
  FROM ibeseech.${table} t)`,
  )
  .join(',');
const protectedLocationUpgradeFingerprint = `SELECT jsonb_build_array(${protectedLocationUpgradeRows});`;
try {
  for (let i = 0; i < 90; i++) {
    try {
      psql('SELECT 1;', 'supabase_admin');
      break;
    } catch (e) {
      if (i === 89) throw e;
      await delay(750);
    }
  }
  await delay(5000);
  psql('ALTER ROLE postgres SUPERUSER;', 'supabase_admin');
  if (rtShared) {
    const fixtureKey = resolve(folder, 'fixture-postgres.key');
    const fixtureCert = resolve(folder, 'fixture-postgres.crt');
    const openssl =
      process.platform === 'win32'
        ? resolve(
            process.env.ProgramFiles ?? 'C:/Program Files',
            'Git',
            'usr',
            'bin',
            'openssl.exe',
          )
        : 'openssl';
    try {
      execFileSync(
        openssl,
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-days',
          '1',
          '-subj',
          '/CN=127.0.0.1',
          '-addext',
          'subjectAltName=IP:127.0.0.1',
          '-keyout',
          fixtureKey,
          '-out',
          fixtureCert,
        ],
        { stdio: 'pipe', env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } },
      );
      const data = docker(['exec', container, 'printenv', 'PGDATA']);
      docker(['cp', fixtureCert, container + ':' + data + '/server.crt']);
      docker(['cp', fixtureKey, container + ':' + data + '/server.key']);
      docker([
        'exec',
        '-u',
        'root',
        container,
        'chown',
        'postgres:postgres',
        data + '/server.crt',
        data + '/server.key',
      ]);
      docker([
        'exec',
        '-u',
        'root',
        container,
        'chmod',
        '0600',
        data + '/server.key',
      ]);
    } finally {
      if (existsSync(fixtureKey)) unlinkSync(fixtureKey);
    }
    psql("ALTER SYSTEM SET ssl='on';");
    psql('SELECT pg_reload_conf();');
    for (let attempt = 0; psql('SHOW ssl') !== 'on'; attempt++) {
      assert(attempt < 20, 'Expected isolated PostgreSQL TLS to start');
      await delay(100);
    }
  }
  psql(`CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT NOBYPASSRLS;
    CREATE ROLE ibeseech_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
    CREATE ROLE ibeseech_staff_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
    CREATE DATABASE audit_schema;`);
  local(`CREATE SCHEMA extensions;
    CREATE EXTENSION postgis WITH SCHEMA extensions;
    GRANT USAGE ON SCHEMA extensions TO ibeseech_migrator;
    CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
    REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
    GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime,ibeseech_staff_runtime;`);
  const start = performance.now();
  const cleanCandidate =
    cleanArchitecture ||
    ['--clean-candidate', '--clean-retention'].includes(process.argv[3]);
  if (cleanCandidate) {
    assert(
      process.argv[4],
      'Pass the new migration for the clean-install check.',
    );
    for (const path of process.argv.slice(4)) {
      const bytes = readFileSync(path);
      commands.push({
        path,
        bytes,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    }
  }
  let priorLocation;
  let priorLocationProtectedRows;
  if (rtFoundation) {
    const path =
      'database/migrations/20261205000100_realtime_foundation/migration.sql';
    const bytes = readFileSync(path);
    if (rtLocation)
      assert.equal(
        createHash('sha256').update(bytes).digest('hex'),
        '10b8e33f02e6d6673499a6671f384b8ef37023d5ddc9dc7d9eed4a85803f5c4d',
      );
    if (rtUpgrade) {
      owner(commands.map((migration) => migration.bytes.toString()).join('\n'));
      owner(seeds);
      owner(sessionObservation ? addMembers(11, 12) : addMembers(1, 2));
      if (rtLocation) {
        owner(`UPDATE ibeseech.device_dating_location SET observed_at=statement_timestamp()-interval '1 year',
          expires_at=statement_timestamp()-interval '1 year'+interval '24 hours',
          accepted_at=statement_timestamp()-interval '1 year';`);
        priorLocation = owner(`SELECT jsonb_agg(to_jsonb(l) ORDER BY profile_id)
          FROM ibeseech.device_dating_location l;`);
        priorLocationProtectedRows = owner(protectedLocationUpgradeFingerprint);
      }
      owner(bytes.toString());
    }
    commands.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  if (rtLocation) {
    const path =
      'database/migrations/20261205000200_persistent_accepted_locations/migration.sql';
    const bytes = readFileSync(path);
    commands.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    if (rtUpgrade) {
      owner(bytes.toString());
      assert.equal(
        owner(protectedLocationUpgradeFingerprint),
        priorLocationProtectedRows,
      );
    }
  }
  if (rtLive) {
    const path =
      'database/migrations/20261205000300_live_discovery/migration.sql';
    const bytes = Buffer.from(
      readFileSync(path, 'utf8').replaceAll('\r\n', '\n'),
    );
    assert.equal(
      commands.at(-1).sha256,
      '5b9bfa8b67098299469a294dee8a1584d171e956d84c60a4f5e18e6509e763b7',
    );
    commands.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    if (rtUpgrade) owner(bytes.toString());
  }
  if (rtShared || rtBuild19Live) {
    const path =
      'database/migrations/20261205000400_realtime_shared_admission/migration.sql';
    assert.equal(commands.length, 62);
    for (const migration of commands) {
      assert.deepEqual(
        migration.bytes,
        execFileSync('git', [
          'cat-file',
          'blob',
          'f375648e64f203d14d1a59ebfa9265f56fe78fc1:' + migration.path,
        ]),
      );
    }
    const bytes = Buffer.from(
      readFileSync(path, 'utf8').replaceAll(/\r\n/g, '\n'),
    );
    const before = rtUpgrade
      ? owner(protectedLocationUpgradeFingerprint)
      : null;
    if (rtUpgrade) {
      owner(bytes.toString());
      assert.equal(owner(protectedLocationUpgradeFingerprint), before);
    }
    commands.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  if (sessionObservation) {
    assert.equal(commands.length, 63);
    for (const migration of commands) {
      assert.deepEqual(
        migration.bytes,
        execFileSync('git', [
          'cat-file',
          'blob',
          '85ef790f5c3c02df0fc6b1379562b380965b0083:' + migration.path,
        ]),
      );
    }
    const path =
      'database/migrations/20261210000100_session_access_observation/migration.sql';
    const bytes = Buffer.from(
      readFileSync(path, 'utf8').replaceAll(/\r\n/g, '\n'),
    );
    const before = JSON.parse(local(pg));
    const protectedBefore = owner(protectedLocationUpgradeFingerprint);
    owner(bytes.toString());
    assert.equal(owner(protectedLocationUpgradeFingerprint), protectedBefore);
    const after = JSON.parse(local(pg));
    const matches = after.functions.filter(
      (routine) => routine.name === 'observe_session_access',
    );
    assert.equal(matches.length, 1);
    const [routine] = matches;
    assert.equal(routine.owner, 'ibeseech_migrator');
    assert.equal(routine.securityDefiner, true);
    assert.deepEqual(routine.config, ['search_path=pg_catalog, pg_temp']);
    assert.equal(routine.member, true);
    assert.equal(routine.staff, false);
    assert.equal(routine.public, false);
    after.functions = after.functions.filter((item) => item !== routine);
    assert.deepEqual(after, before);
    commands.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  if (startupRelease) {
    const path =
      'database/migrations/20261210000200_durable_discovery_startup/migration.sql';
    const bytes = Buffer.from(
      readFileSync(path, 'utf8').replaceAll(/\r\n/g, '\n'),
    );
    const protectedBefore = owner(protectedLocationUpgradeFingerprint);
    assert.equal(commands.length, 64);
    owner(bytes.toString());
    assert.equal(owner(protectedLocationUpgradeFingerprint), protectedBefore);
    commands.push({
      path,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  if (!rtUpgrade)
    owner(commands.map(({ bytes }) => bytes.toString()).join('\n'));
  const schema = JSON.parse(local(pg));
  const migrationMs = Math.round(performance.now() - start);
  writeFileSync(
    resolve(folder, 'schema.json'),
    JSON.stringify(
      {
        image,
        migrationMs,
        migrations: commands.map(({ path, sha256 }) => ({ path, sha256 })),
        ...schema,
      },
      null,
      2,
    ) + '\n',
  );
  const checks = {
    database: local(
      "SELECT current_setting('server_version'),extensions.postgis_version();",
    ),
    missingPins: schema.functions
      .filter(
        (f) =>
          f.securityDefiner &&
          !f.config?.some((c) => c.startsWith('search_path=')),
      )
      .map((f) => f.name),
    publicDefiners: schema.functions
      .filter((f) => f.securityDefiner && f.public)
      .map((f) => f.name),
    invalidIndexes: schema.indexes
      .filter((f) => !f.valid || !f.ready)
      .map((f) => f.name),
    unvalidatedConstraints: schema.constraints
      .filter((f) => !f.validated)
      .map((f) => f.name),
  };
  writeFileSync(
    resolve(folder, 'boundary.json'),
    JSON.stringify(checks, null, 2) + '\n',
  );
  console.log(
    JSON.stringify({
      schemaCounts: Object.fromEntries(
        Object.entries(schema).map(([key, data]) => [key, data?.length ?? 0]),
      ),
      migrationMs,
      ...checks,
    }),
  );

  const policyInventory = JSON.parse(
    owner(`SELECT jsonb_build_object(
    'scope','clean synthetic local policy defaults; no hosted settings or member data',
    'onboardingRevision',ibeseech.onboarding_configuration_current(),
    'onboardingFields',ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_current()),
    'discovery',ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current()),
    'location',ibeseech.location_policy_default(),
    'verification',(SELECT to_jsonb(p) FROM ibeseech.verification_policy_current('local') p),
    'presence',ibeseech.discovery_presence_defaults()
  );`),
  );
  writeFileSync(
    resolve(folder, 'policy-defaults.json'),
    JSON.stringify(policyInventory, null, 2) + '\n',
  );
  if (!cleanCandidate) {
    if (!rtUpgrade)
      owner(
        captureCandidate ? seeds.replaceAll("'local'", "'development'") : seeds,
      );
    const auth = `(SELECT s.account_id FROM ibeseech.account_sessions s WHERE s.provider_session_id='audit-1'),
    (SELECT s.id FROM ibeseech.account_sessions s WHERE s.provider_session_id='audit-1'),
    'v1.'||lpad('1',64,'0'),'local'`;
    const queries = {
      readiness: 'SELECT 1',
      admission: "SELECT ibeseech.registration_room('local',20)",
      authRouting:
        "SELECT * FROM ibeseech.password_account_routing('local','https://fixture.invalid','audit-1')",
      locationRead: `SELECT ibeseech.member_location_command(${auth},'audit-fixture',NULL,'state','{}')`,
      discoveryFirst: `SELECT ibeseech.discovery_query(${auth},'{}',NULL,NULL,10,NULL,NULL,NULL)`,
      discoveryDetail: `SELECT ibeseech.discovery_query(${auth},'{}',NULL,(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-2'),10,NULL,NULL,NULL)`,
      discoveryFiltered: `SELECT ibeseech.discovery_query(${auth},'{"age":[30,45]}',NULL,NULL,10,NULL,NULL,NULL)`,

      onboardingRead: `SELECT ibeseech.onboarding_draft_full(${auth},1,NULL,NULL,NULL,NULL)`,
      discoverySecond: `WITH first AS MATERIALIZED (
      SELECT ibeseech.discovery_query(${auth},'{}',NULL,NULL,10,NULL,NULL,NULL) AS response
    )
    SELECT ibeseech.discovery_query(${auth},'{}',NULL,NULL,10,
      (response->>'snapshotId')::uuid,(response->>'nextKey')::bigint,NULL) FROM first`,
      mediaAuthorization: `SELECT ibeseech.discovery_media_issue(${auth},
      (SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-2'),
      (SELECT m.id FROM ibeseech.profile_media m JOIN ibeseech.member_profiles p ON p.id=m.profile_id
        JOIN ibeseech.provider_identities i ON i.account_id=p.account_id WHERE i.subject='audit-2' ORDER BY m.position LIMIT 1),NULL)`,
      founderLocationValidation:
        "SELECT ibeseech.location_policy_valid(settings) FROM ibeseech.location_policy('local')",
      activeMarketProximity: `SELECT ibeseech.location_coarse_market('audit-fixture',extensions.st_geogfromtext('POINT(-97.74 30.27)'),3200)`,
      catalogRadius: `SELECT geoname_id FROM ibeseech.location_city_reference
      WHERE version='audit-fixture' AND market_code='US'
      AND extensions.st_dwithin(center,extensions.st_geogfromtext('POINT(-97.74 30.27)'),50000)
      ORDER BY extensions.st_distance(center,extensions.st_geogfromtext('POINT(-97.74 30.27)')) LIMIT 2`,
    };
    if (dependencyInvestigation) {
      const { reproduceStartup } =
        await import('../RT_4/startup-dependencies.mjs');
      const port = docker(['port', container, '5432/tcp']).match(
        /^127[.]0[.]0[.]1:([0-9]+)$/,
      )?.[1];
      assert(port);
      await reproduceStartup({
        folder,
        psql,
        owner,
        addMembers,
        port,
        fixturePassword,
        captureCandidate,
        sessionLockStudy,
        sessionObservation,
        fullBootstrap,
        startupReceiptAudit,
        startupRelease,
      });
    } else if (startupWindows) {
      const { measureStartupWindows } =
        await import('../UXP_STARTUP_WINDOWS.mjs');
      measureStartupWindows({ folder, psql, owner, addMembers });
    } else if (rtShared) {
      const port = docker(['port', container, '5432/tcp']).match(
        /^127[.]0[.]0[.]1:([0-9]+)$/,
      )?.[1];
      assert(port);
      if (!rtUpgrade) owner(addMembers(1, 2));
      const { verifySharedAdmission } =
        await import('../RT_4/shared-admission.mjs');
      await verifySharedAdmission({ folder, psql, owner, port, schema });
    } else if (rtLive) {
      const { verifyLiveDiscovery } = await import('../RT_4/database.mjs');
      const port = docker(['port', container, '5432/tcp']).match(
        /^127[.]0[.]0[.]1:([0-9]+)$/,
      )?.[1];
      assert(port);
      await verifyLiveDiscovery({
        folder,
        psql,
        owner,
        addMembers,
        port,
        priorLocation,
        container,
        candidateBuild: rtBuild19Live ? 19 : 18,
      });
    } else if (rtLocation) {
      const { verifyPersistentLocation } =
        await import('../RT_LOC/database.mjs');
      const port = docker(['port', container, '5432/tcp']).match(
        /^127[.]0[.]0[.]1:([0-9]+)$/,
      )?.[1];
      assert(port);
      await verifyPersistentLocation({
        folder,
        psql,
        owner,
        addMembers,
        port,
        priorLocation,
      });
    } else if (rtFoundation) {
      const { verifyRealtime } = await import('../RT_2/database.mjs');
      const port = docker(['port', container, '5432/tcp']).match(
        /^127[.]0[.]0[.]1:([0-9]+)$/,
      )?.[1];
      assert(port, 'Expected a disposable loopback listener.');
      await verifyRealtime({
        folder,
        psql,
        owner,
        addMembers,
        port,
        fixturePassword,
        seeded: process.argv[3] === '--rt-upgrade',
      });
    } else if (rtDiscovery) {
      const { verifyDiscoveryIsolation } =
        await import('../RT_1/discovery-isolation.mjs');
      verifyDiscoveryIsolation({ folder, psql, owner, addMembers });
    } else if (integratedRehearsal || runtimeArchitecture) {
      const port = docker(['port', container, '5432/tcp']).match(
        /^127[.]0[.]0[.]1:([0-9]+)$/,
      )?.[1];
      assert(port, 'Expected a disposable loopback listener.');
      const verify = integratedRehearsal
        ? (await import('./verify-integrated-release.mjs'))
            .verifyIntegratedRelease
        : (await import('./verify-runtime-architecture.mjs'))
            .verifyRuntimeArchitecture;
      await verify({
        folder,
        port,
        psql,
        owner,
        addMembers,
        candidatePath: process.argv[4],
      });
    } else if (process.argv[3] === '--retention-contention') {
      await verifyRetentionContention({
        folder,
        container,
        owner,
        psql,
        addMembers,
        candidatePath: process.argv[4],
      });
    } else if (process.argv[3] === '--spot-retention') {
      compareRetentionSpot({
        folder,
        owner,
        local,
        psql,
        queries,
        addMembers,
        candidatePath: process.argv[4],
      });
    } else if (process.argv[3] === '--verify-retention') {
      await verifyDiscoveryRetention({
        folder,
        container,
        docker,
        owner,
        psql,
        queries,
        addMembers,
        candidatePath: process.argv[4],
      });
    } else if (
      ['--verify-replay', '--replay-retention'].includes(process.argv[3])
    ) {
      await verifyDiscoveryReplay({
        folder,
        container,
        owner,
        psql,
        queries,
        addMembers,
        candidatePath: process.argv[4],
      });
    } else if (
      ['--compare-discovery', '--compare-retention'].includes(process.argv[3])
    ) {
      compareDiscovery({
        folder,
        container,
        owner,
        local,
        psql,
        queries,
        addMembers,
        candidatePath: process.argv[4],
      });
    } else {
      const perf = {
        fixture: { cities: 2500, marketPolygons: 1, repetitions: 5 },
        results: {},
      };
      for (const size of [20, 100]) {
        owner(addMembers(size === 20 ? 1 : 21, size));
        local('ANALYZE;');
        perf.results[size] = {};
        for (const [key, query] of Object.entries(queries)) {
          let sanity = null;
          if (
            key.startsWith('discovery') ||
            ['locationRead', 'onboardingRead', 'mediaAuthorization'].includes(
              key,
            )
          ) {
            sanity = JSON.parse(owner('BEGIN;\n' + query + ';\nROLLBACK;'));
            assert.equal(sanity.outcome, 'ok', key);
            sanity = {
              outcome: sanity.outcome,
              items: sanity.items?.length ?? null,
              bytes: Buffer.byteLength(JSON.stringify(sanity)),
            };
          }
          const plans = Array.from(
            { length: 5 },
            () =>
              JSON.parse(
                owner(
                  'BEGIN;\nEXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' +
                    query +
                    ';\nROLLBACK;',
                ),
              )[0],
          );
          const timing = plans
            .map((p) => p['Execution Time'])
            .sort((a, b) => a - b);
          perf.results[size][key] = {
            sanity,
            executionMs: timing,
            medianMs: timing[2],
            examplePlan: plans[0],
          };
        }
      }
      writeFileSync(
        resolve(folder, 'performance.json'),
        JSON.stringify(perf, null, 2) + '\n',
      );
      console.log(
        JSON.stringify(
          Object.fromEntries(
            Object.entries(perf.results).map(([k, v]) => [
              k,
              Object.fromEntries(
                Object.entries(v).map(([name, x]) => [
                  name,
                  [x.medianMs, x.sanity],
                ]),
              ),
            ]),
          ),
        ),
      );
    }
  }
} catch (error) {
  if ((retention || rtFoundation) && error instanceof assert.AssertionError)
    console.error(error.stack);
  else console.error(error.name + ': ' + error.message.split('\n')[0]);
  // This fixture has synthetic data only. Report one diagnostic line.
  console.error(
    String(error.stderr ?? error.message)
      .split(/\r?\n/)
      .filter((line) => /ERROR|assert|failed/i.test(line))
      .slice(0, 3)
      .join('\n'),
  );
  process.exitCode = 1;
} finally {
  try {
    docker(['stop', container]);
  } catch {}
}
