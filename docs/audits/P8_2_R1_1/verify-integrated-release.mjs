import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import pg from 'pg';
import { SessionCredentials } from '../../../apps/api/dist/auth/session-credentials.js';

const sha16 = '1f984298b232f8bc892170fc8a02ea49e1ac0b3c';
const sha17 = '7c85330423a29f6213ffb4c05f755a1eda1cb1e9';
const passwordRoute = '/auth/password';
const renderOrigins = ['api-dev.ibeseech.com', 'ibeseech-api-dev.onrender.com'];
const publicOperations = new Set([
  'GET /auth/availability',
  'GET /auth/legal-requirements',
  'POST /auth/email',
  'POST /auth/password',
  'POST /auth/register',
  'GET /health',
  'GET /health/live',
  'GET /health/ready',
  'GET /version',
]);
const conditional = '/operations/ingress-diagnostics';
const signed = '/internal/staff/v1';
const providers = [
  'https://fixture.supabase.co/auth/v1/token?grant_type=password',
  'https://fixture.supabase.co/auth/v1/token?grant_type=refresh_token',
];
const inventory = JSON.parse(
  readFileSync('docs/audits/P8_2_R1_1/inventory.json', 'utf8'),
).endpoints;

function rehearseMigrations({
  folder,
  port,
  psql,
  owner,
  password,
  candidatePath,
}) {
  const pinned = 'docs/audits/P8_2_R1_1/r13-d/migration-manifest.json';
  const blob = (path) =>
    execFileSync('git', ['cat-file', 'blob', sha17 + ':' + path]);
  const { migrations } = JSON.parse(blob(pinned).toString());
  assert.equal(migrations.length, 59);
  const expect = migrations.map(({ path, sha256 }) => {
    const sql = blob(path);
    assert.equal(createHash('sha256').update(sql).digest('hex'), sha256);
    return { name: path.split('/')[2], checksum: sha256, sql };
  });
  assert.equal(
    readFileSync(candidatePath, 'utf8').replaceAll('\r\n', '\n'),
    expect
      .slice(56)
      .map((x) => x.sql.toString())
      .join('\n'),
  );
  psql(`ALTER ROLE ibeseech_migrator LOGIN PASSWORD '${password}';`);
  owner(`
    CREATE TABLE ibeseech._prisma_migrations (
      id varchar(36) PRIMARY KEY NOT NULL, checksum varchar(64) NOT NULL,
      finished_at timestamptz, migration_name varchar(255) NOT NULL, logs text,
      rolled_back_at timestamptz, started_at timestamptz NOT NULL DEFAULT now(),
      applied_steps_count integer NOT NULL DEFAULT 0
    );
    INSERT INTO ibeseech._prisma_migrations
      (id,checksum,finished_at,migration_name,started_at,applied_steps_count)
    VALUES ${expect
      .slice(0, 56)
      .map(
        (r, i) =>
          `(gen_random_uuid()::text,'${r.checksum}',now(),'${r.name}',now()+interval '${i} milliseconds',1)`,
      )
      .join(',')};
  `);
  const root = resolve(folder, 'prisma-rehearsal');
  const config = resolve(root, 'prisma.config.mjs');
  mkdirSync(resolve(root, 'prisma'), { recursive: true });
  writeFileSync(
    resolve(root, 'prisma/schema.prisma'),
    blob('database/prisma/schema.prisma'),
  );
  writeFileSync(
    config,
    "import {defineConfig} from 'prisma/config'; export default defineConfig({schema:'prisma/schema.prisma',migrations:{path:'migrations'},datasource:{url:process.env.IBESEECH_R14_FIXTURE_PRISMA_URL}});\n",
  );
  for (const { name, sql } of expect) {
    const directory = resolve(root, 'migrations', name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, 'migration.sql'), sql);
  }
  writeFileSync(
    resolve(root, 'migrations', 'migration_lock.toml'),
    blob('database/migrations/migration_lock.toml'),
  );
  const env = {
    ...process.env,
    IBESEECH_R14_FIXTURE_PRISMA_URL: `postgresql://ibeseech_migrator:${password}@127.0.0.1:${port}/audit_schema?schema=ibeseech`,
    NO_COLOR: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
    CHECKPOINT_DISABLE: '1',
  };
  delete env.DATABASE_URL;
  delete env.DIRECT_DATABASE_URL;
  const command = (action) =>
    spawnSync(
      process.execPath,
      [
        resolve('node_modules/prisma/build/index.js'),
        'migrate',
        action,
        '--config',
        config,
      ],
      {
        env,
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 512 * 1024,
        windowsHide: true,
      },
    );
  const before = command('status');
  assert.equal(before.status, 1);
  const pending = expect.slice(56).map((x) => x.name);
  for (const name of pending) assert(before.stdout.includes(name));
  const applied = command('deploy');
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(
    [...applied.stdout.matchAll(/Applying migration `([a-z0-9_]+)`/g)].map(
      (m) => m[1],
    ),
    pending,
  );
  const after = command('status');
  assert.equal(after.status, 0, after.stderr);
  const ledger = JSON.parse(
    owner(`SELECT jsonb_agg(jsonb_build_object('name',migration_name,'checksum',checksum)
    ORDER BY migration_name) FROM ibeseech._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL AND applied_steps_count=1;`),
  );
  assert.deepEqual(
    ledger,
    expect.map(({ name, checksum }) => ({ name, checksum })),
  );
  return {
    previous: 56,
    applied: pending,
    confirmed: 59,
    zeroPending: true,
    syntheticLedger: true,
  };
}

async function load(root) {
  const from = (path) => import(pathToFileURL(resolve(root, path)).href);
  return {
    ...(await from('apps/api/dist/bootstrap.js')),
    ...(await from('apps/api/dist/config/api-configuration.js')),
    ...(await from('database/dist/src/client.js')),
  };
}

export async function verifyIntegratedRelease({
  folder,
  port,
  psql,
  owner,
  addMembers,
  candidatePath,
}) {
  const baseline = await load('.tmp/r14/build16');
  const candidate = await load('.');
  const localPassword = randomBytes(24).toString('hex');
  psql(
    `ALTER ROLE ibeseech_runtime LOGIN CONNECTION LIMIT 8 PASSWORD '${localPassword}';`,
  );
  owner(
    addMembers(1, 20).replace(
      'https://fixture.invalid',
      'https://fixture.supabase.co/auth/v1',
    ),
  );
  const url = `postgresql://ibeseech_runtime:${localPassword}@127.0.0.1:${port}/audit_schema`;
  const sessionKey = randomBytes(32);
  const custodyKey = randomBytes(32);
  const sessionId = owner(
    "SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1';",
  );
  const access = new SessionCredentials(sessionKey, custodyKey).create(
    sessionId,
    'access',
  );
  owner(
    `UPDATE ibeseech.account_sessions SET access_digest='${access.digest}' WHERE id='${sessionId}';`,
  );
  const configuration = {
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3000',
    DATABASE_URL: url,
    LIMIT_USER: '20',
    AUTH_EMAIL_AVAILABLE: 'true',
    AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
    AUTH_SUPABASE_ISSUER: 'https://fixture.supabase.co/auth/v1',
    AUTH_SUPABASE_AUDIENCE: 'authenticated',
    AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256',
    AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'ibeseech_environment',
    AUTH_SESSION_KEY_VERSION: 'v1',
    AUTH_SESSION_DIGEST_KEY: sessionKey.toString('base64url'),
    AUTH_SESSION_CUSTODY_KEY: custodyKey.toString('base64url'),
    AUTH_REGISTRATION_BINDING_KEY: randomBytes(32).toString('base64url'),
    SUPABASE_URL: 'https://fixture.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    DATING_LOCATION_CATALOG_VERSION: 'audit-fixture',
  };
  const opened = new Set();
  let providerCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (uri) => {
    assert(providers.includes(String(uri)), 'unexpected network boundary');
    providerCalls++;
    return globalThis.Response.json(
      { error_code: 'invalid_credentials' },
      { status: 400 },
    );
  };
  const start = async (build, variant, overrides = {}) => {
    const input = { ...configuration, ...overrides };
    const app = await build.createApiApplication(
      build.readApiConfiguration(input),
      () => build.openDatabaseClient(input),
      undefined,
      undefined,
      input,
    );
    const server = app.getHttpAdapter().getInstance();
    const inject = async (method, url, accessToken, payload, host) =>
      server.inject({
        method,
        url,
        headers: {
          ...(host ? { host } : {}),
          ...(accessToken ? { authorization: 'Bearer ' + accessToken } : {}),
        },
        ...(payload === undefined ? {} : { payload }),
      });
    const stop = async () => {
      await (build.closeApiApplication?.(app) ?? app.close());
      opened.delete(stop);
    };
    opened.add(stop);
    const version = await inject('GET', '/version');
    assert.equal(version.json().build, variant);
    assert.equal((await inject('GET', '/health/ready')).statusCode, 200);
    return { server, inject, stop };
  };
  const checkMember = async (api) => {
    const seen = {};
    for (const [method, route, payload] of [
      ['GET', '/auth/session'],
      ['GET', '/auth/member/location'],
      ['GET', '/auth/discovery/capabilities'],
      ['POST', '/auth/discovery/query', { pageSize: 10, filters: {} }],
      [
        'POST',
        '/auth/discovery/query',
        { pageSize: 10, filters: { age: [30, 45] } },
      ],
    ]) {
      const reply = await api.inject(method, route, access.token, payload);
      assert.equal(
        reply.statusCode,
        200,
        `${method} ${route} ${reply.statusCode}`,
      );
      if (route.includes('query')) {
        const body = reply.json();
        assert(Array.isArray(body.items));
        seen[Object.hasOwn(payload.filters, 'age') ? 'search' : 'discovery'] =
          body.items.length;
      } else seen[route] = reply.statusCode;
    }
    return seen;
  };
  const controls = async (api, upgraded) => {
    const pool = new pg.Pool({
      connectionString: url,
      max: 1,
      connectionTimeoutMillis: 2000,
    });
    try {
      const maintenanceSql = [
        'SELECT ibeseech.cleanup_device_dating_location()',
        ...(upgraded
          ? [
              ...[
                'query_budget',
                'exposure',
                'location_budget',
                'distance_disclosures',
                'page_snapshots',
                'media_leases',
              ].map(
                (category) =>
                  `SELECT * FROM ibeseech.discovery_retention_sweep('${category}')`,
              ),
              'SELECT * FROM ibeseech.auth_credential_attempt_sweep()',
            ]
          : []),
      ];
      const timed = async (work) => {
        const started = performance.now();
        const result = await work();
        return { ms: performance.now() - started, result };
      };
      // Warm the two independent connection paths before timing.
      await pool.query('SELECT 1');
      const samples = [];
      for (let i = 0; i < 5; i++) {
        const [request, maintenance] = await Promise.all([
          timed(
            async () =>
              (
                await api.inject(
                  'POST',
                  '/auth/discovery/query',
                  access.token,
                  { filters: {}, pageSize: 10 },
                )
              ).statusCode,
          ),
          timed(async () => {
            for (const sql of maintenanceSql) await pool.query(sql);
            return maintenanceSql.length;
          }),
        ]);
        assert.equal(request.result, 200);
        samples.push({
          discoveryMs: request.ms,
          maintenanceMs: maintenance.ms,
          response: request.result,
        });
      }
      return { maintenanceStatements: maintenanceSql.length, samples };
    } finally {
      await pool.end();
    }
  };
  const tryPassword = async (api) => {
    const before = providerCalls;
    const result = await api.inject('POST', passwordRoute, undefined, {
      email: 'synthetic@example.invalid',
      password: 'synthetic-incorrect',
    });
    return { status: result.statusCode, providerCalls: providerCalls - before };
  };
  const paused = {
    AUTH_EMAIL_AVAILABLE: 'false',
    AUTH_PASSWORD_SIGNIN_AVAILABLE: 'false',
  };
  const checkPause = async (api) => {
    const before = providerCalls;
    const result = [];
    for (const host of renderOrigins) {
      const get = (route) =>
        api.inject('GET', route, access.token, undefined, host);
      const post = (route, payload) =>
        api.inject('POST', route, undefined, payload, host);
      const availability = await get('/auth/availability');
      assert.equal(availability.statusCode, 200);
      assert.equal(availability.headers['cache-control'], 'no-store');
      assert(
        Object.values(availability.json()).every((value) => value === false),
      );
      const email = await post('/auth/email', {
        email: 'synthetic@example.invalid',
      });
      assert.equal(email.statusCode, 200);
      assert.equal(email.json().next, 'unavailable');
      const password = await post(passwordRoute, {
        email: 'synthetic@example.invalid',
        password: 'synthetic-incorrect',
      });
      const register = await post('/auth/register', {});
      const session = await get('/auth/session');
      const refresh = await post('/auth/session/refresh', {
        refreshToken: 'fixture',
      });
      const discovery = await api.inject(
        'POST',
        '/auth/discovery/query',
        access.token,
        {
          pageSize: 10,
          filters: {},
        },
        host,
      );
      assert.deepEqual(
        [password, register, session, refresh, discovery].map(
          (res) => res.statusCode,
        ),
        [404, 404, 404, 404, 404],
      );
      assert.equal((await get('/health/ready')).statusCode, 200);
      result.push({
        host,
        email: 'unavailable',
        password: 404,
        register: 404,
        session: 404,
        refresh: 404,
        discovery: 404,
        readiness: 200,
      });
    }
    assert.equal(providerCalls, before);
    return result;
  };
  const credentialState = () => {
    const windows = owner(`SELECT count(*) AS windows,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(w)::text,chr(10)
      ORDER BY to_jsonb(w)::text),''),'UTF8')),'hex')
      FROM ibeseech.auth_credential_attempt_windows w;`);
    const roots = owner(`SELECT count(*) AS roots,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(r)::text,chr(10)
      ORDER BY to_jsonb(r)::text),''),'UTF8')),'hex')
      FROM ibeseech.auth_credential_attempt_roots r;`);
    assert.notEqual(windows.split('|')[0], '0');
    assert.notEqual(roots.split('|')[0], '0');
    return { windows, roots };
  };
  try {
    const old = await start(baseline, 16);
    const original = await checkMember(old);
    const baselineTiming = await controls(old, false);
    const prisma = rehearseMigrations({
      folder,
      port,
      psql,
      owner,
      password: localPassword,
      candidatePath,
    });
    const oldDuringUpgrade = await checkMember(old);
    assert.deepEqual(oldDuringUpgrade, original);
    const next = await start(candidate, 17);
    const ports = [];
    for (const { verb, route } of inventory) {
      const registered = next.server.hasRoute({ method: verb, url: route });
      assert.equal(
        registered,
        route !== conditional && route !== signed,
        route,
      );
      const res = await next.inject(
        verb,
        route.replace(':leaseId', '00000000-0000-4000-8000-000000000001'),
      );
      if (route === conditional || route === signed)
        assert.equal(res.statusCode, 404, route);
      else if (!publicOperations.has(verb + ' ' + route))
        assert(
          [400, 401, 403].includes(res.statusCode),
          route + ' ' + res.statusCode,
        );
      else if (
        route.startsWith('/health') ||
        route === '/version' ||
        route === '/auth/availability'
      )
        assert.equal(res.statusCode, 200, route);
      else
        assert(
          [400, 401, 403, 409, 422].includes(res.statusCode),
          route + ' ' + res.statusCode,
        );
      ports.push({ method: verb, route, registered, status: res.statusCode });
    }
    assert.equal(ports.length, 39);
    // Use freshly started app instances after the inventory probes so local
    // process quotas do not distort the end-to-end rollout comparison.
    await next.stop();
    const live = await start(candidate, 17);
    const after = await checkMember(live);
    const candidateTiming = await controls(live, true);
    assert.deepEqual(after, original);
    for (let i = 0; i < 5; i++)
      assert.equal((await tryPassword(live)).providerCalls, 1);
    const afterRestart = await start(candidate, 17);
    assert.deepEqual(await tryPassword(afterRestart), {
      status: 429,
      providerCalls: 0,
    });
    const mixed = await tryPassword(old);
    assert.equal(mixed.providerCalls, 1);
    await afterRestart.stop();
    await live.stop();
    await old.stop();
    const restored = await start(baseline, 16);
    assert.deepEqual(await checkMember(restored), original);
    const rollback = await tryPassword(restored);
    assert.equal(rollback.providerCalls, 1);
    const beforePause = credentialState();
    const oldClosed = await start(baseline, 16, paused);
    await restored.stop();
    const newClosed = await start(candidate, 17, paused);
    const overlap = await Promise.all([
      checkPause(oldClosed),
      checkPause(newClosed),
    ]);
    await oldClosed.stop();
    const reopened = await start(candidate, 17);
    assert.deepEqual(await checkMember(reopened), original);
    assert.deepEqual(await tryPassword(reopened), {
      status: 429,
      providerCalls: 0,
    });
    assert.deepEqual(credentialState(), beforePause);
    // Close the current Build 17 generation before serving a Build 16 worker.
    await reopened.stop();
    const oldRollback = await start(baseline, 16, paused);
    const rollbackPaused = await Promise.all([
      checkPause(newClosed),
      checkPause(oldRollback),
    ]);
    assert.deepEqual(credentialState(), beforePause);
    await oldRollback.stop();
    const recovered = await start(candidate, 17);
    assert.deepEqual(await checkMember(recovered), original);
    assert.deepEqual(await tryPassword(recovered), {
      status: 429,
      providerCalls: 0,
    });
    assert.deepEqual(credentialState(), beforePause);
    writeFileSync(
      resolve(folder, 'credential-cutover-rehearsal.json'),
      JSON.stringify(
        {
          builds: { baseline: sha16, candidate: sha17 },
          originHosts: renderOrigins,
          overlap: { build16: overlap[0], build17: overlap[1] },
          rollback: { build17: rollbackPaused[0], build16: rollbackPaused[1] },
          providerCallsWhilePaused: 0,
          existingAccessRestoredAfterBuild17Reopening: true,
          durableAllowanceStillExhausted: true,
          activeCountersAndRootCommitmentsUnchanged: true,
          scope:
            'Exact local binaries, synthetic database and stub provider. Host headers represent the two Render origins. No hosted routing or settings changed.',
        },
        null,
        2,
      ) + '\n',
    );
    const result = {
      builds: { baseline: sha16, candidate: sha17 },
      prisma,
      verifiedOperations: ports,
      oldRuntimeWorksOnUpgrade: true,
      candidateActivated: true,
      oldRuntimeWorksOnRollback: true,
      protectedResponsesPreserved: true,
      concurrentMaintenance: {
        baseline: baselineTiming,
        candidate: candidateTiming,
      },
      discoveryReturned: original.discovery,
      searchReturned: original.search,
      durableDuringBuild17Restart: true,
      legacyProviderCallsDuringOverlap: mixed.providerCalls,
      legacyProviderCallsAfterRollback: rollback.providerCalls,
      notes:
        'Loopback-only synthetic PostgreSQL and stubbed password provider. No hosted mutations.',
    };
    writeFileSync(
      resolve(folder, 'release-rehearsal.json'),
      JSON.stringify(result, null, 2) + '\n',
    );
  } finally {
    await Promise.allSettled([...opened].map((close) => close()));
    globalThis.fetch = originalFetch;
  }
}
