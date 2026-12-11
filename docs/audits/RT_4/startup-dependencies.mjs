import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Readable } from 'node:stream';
import { pathToFileURL, URL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { PerformancePrismaPg } from '@ibeseech/database';
import { setTimeout as wait } from 'node:timers/promises';
import sharp from 'sharp';
import { WebSocket } from 'ws';
import { PrismaClient } from '../../../database/dist/generated/client/client.js';
import { poolOptions } from '../../../database/dist/src/configuration.js';

const fixtureBuild = '1-dev-aabbccddeeff';
const deadlines = {
  statementMs: 4000,
  clientQueryMs: 4750,
  lockMs: 250,
  idleTransactionMs: 2000,
};
const routes = new Map([
  ['/auth/startup/v1', 'startup'],
  ['/auth/session/restore', 'restore'],
  ['/auth/member/location', 'location'],
  ['/auth/discovery/capabilities', 'capabilities'],
  ['/auth/discovery/query', 'page'],
  ['/auth/discovery/media', 'grant'],
  ['/auth/discovery/content/:leaseId', 'content'],
]);
const rounded = (n) => Math.round(n * 10) / 10;

function category(error) {
  if (!error) return null;
  if (
    [
      '55P03',
      '57014',
      '40001',
      '40P01',
      '53300',
      '57P01',
      'ECONNREFUSED',
      'ECONNRESET',
    ].includes(error.code)
  )
    return error.code;
  if (error.message === 'timeout exceeded when trying to connect')
    return 'pool-acquire-timeout';
  if (error.message === 'Query read timeout') return 'client-query-timeout';
  return 'unclassified';
}

function instrumentPool(url, scope, challenges) {
  const options = poolOptions(new URL(url), deadlines);
  const initialize = options.onConnect;
  const checkout = [];
  const statements = [];
  const pool = new pg.Pool({
    ...options,
    async onConnect(client) {
      await initialize(client);
      const query = client.query.bind(client);
      client.query = (...args) => {
        const label = scope.getStore() ?? null;
        const start = performance.now();
        const sql = typeof args[0] === 'string' ? args[0] : args[0]?.text;
        const functionName =
          /^\s*SELECT\s+(?:record\s+FROM\s+)?ibeseech\.(\w+)/i.exec(
            sql ?? '',
          )?.[1];
        const operation = functionName ?? 'driver-command';
        const callback =
          typeof args.at(-1) === 'function' ? args.pop() : undefined;
        if (
          challenges.statement &&
          label?.stage === 'page' &&
          operation === 'discovery_query_live'
        ) {
          challenges.statement = false;
          args = ['SELECT pg_sleep(4.5)'];
        }
        const finish = (error, result) => {
          statements.push({
            label,
            operation,
            ms: rounded(performance.now() - start),
            error: category(error),
          });
          callback?.(error, result);
        };
        if (callback) return query(...args, finish);
        return query(...args).then(
          (result) => {
            finish(null, result);
            return result;
          },
          (error) => {
            finish(error);
            throw error;
          },
        );
      };
    },
  });
  let queueHighWater = 0;
  let connectionsHighWater = 0;
  const connect = pool.connect.bind(pool);
  pool.connect = (callback) => {
    const label = scope.getStore() ?? null;
    const start = performance.now();
    const done = (error, client, release) => {
      checkout.push({
        label,
        ms: rounded(performance.now() - start),
        error: category(error),
      });
      callback?.(error, client, release);
    };
    const result = callback
      ? connect(done)
      : connect().then(
          (client) => {
            done(null, client);
            return client;
          },
          (error) => {
            done(error);
            throw error;
          },
        );
    queueHighWater = Math.max(queueHighWater, pool.waitingCount);
    connectionsHighWater = Math.max(connectionsHighWater, pool.totalCount);
    return result;
  };
  return {
    pool,
    checkout,
    statements,
    summary: () => ({ queueHighWater, connectionsHighWater }),
  };
}

function http(port, token, method, path, input) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const payload = input === undefined ? null : JSON.stringify(input);
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          authorization: 'Bearer ' + token,
          'x-ibeseech-android-build': fixtureBuild,
          ...(payload && {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
          }),
        },
        timeout: 8500,
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.once('error', reject);
        response.once('end', () => {
          const body = Buffer.concat(chunks);
          resolve({
            id: response.headers['x-request-id'],
            stage: routes.get(path) ?? 'content',
            status: response.statusCode,
            ms: rounded(performance.now() - start),
            body,
            json() {
              return JSON.parse(body.toString('utf8'));
            },
          });
        });
      },
    );
    req.once('error', reject);
    req.once('timeout', () => req.destroy(new Error('Loopback HTTP deadline')));
    req.end(payload ?? undefined);
  });
}

async function openSocket(port, token) {
  const socket = new WebSocket(
    'ws://127.0.0.1:' + port + '/auth/realtime',
    'ibeseech.rt.v1',
    {
      headers: {
        authorization: 'Bearer ' + token,
        'x-ibeseech-android-build': fixtureBuild,
      },
    },
  );
  socket.on('error', () => undefined);
  const welcome = once(socket, 'message', {
    signal: globalThis.AbortSignal.timeout(5000),
  });
  assert.equal(JSON.parse((await welcome)[0]).type, 'welcome');
  const subscribed = once(socket, 'message', {
    signal: globalThis.AbortSignal.timeout(5000),
  });
  socket.send(
    JSON.stringify({ v: 1, kind: 'control', type: 'subscribe', scope: 'sync' }),
  );
  assert.equal(JSON.parse((await subscribed)[0]).type, 'subscribed');
  return socket;
}

async function sampleNestedPlan(control, query) {
  const plans = [];
  const capture = ({ message }) => {
    const json = message.indexOf('\n{');
    if (json < 0) return;
    const plan = JSON.parse(message.slice(json))?.Plan;
    if (!plan) return;
    const indexes = new Set();
    function visit(node) {
      if (node['Index Name']) indexes.add(node['Index Name']);
      for (const child of node.Plans ?? []) visit(child);
    }
    visit(plan);
    plans.push({
      ms: plan['Actual Total Time'],
      rows: plan['Actual Rows'],
      sharedHits: plan['Shared Hit Blocks'],
      node: plan['Node Type'],
      indexes: [...indexes].sort(),
    });
  };
  await control.query("LOAD 'auto_explain'");
  await control.query(
    "BEGIN; SET LOCAL client_min_messages='notice'; SET LOCAL auto_explain.log_level='notice'; SET LOCAL auto_explain.log_min_duration='2ms'; SET LOCAL auto_explain.log_analyze=true; SET LOCAL auto_explain.log_buffers=true; SET LOCAL auto_explain.log_nested_statements=true; SET LOCAL auto_explain.log_format='json'; SET LOCAL ROLE ibeseech_migrator;",
  );
  control.on('notice', capture);
  try {
    await control.query(query);
  } finally {
    control.off('notice', capture);
    await control.query('ROLLBACK');
  }
  return plans.sort((a, b) => b.ms - a.ms).slice(0, 8);
}

export async function reproduceStartup({
  folder,
  psql,
  owner,
  addMembers,
  port,
  fixturePassword,
  captureCandidate = false,
  sessionLockStudy = false,
}) {
  const environment = captureCandidate ? 'development' : 'local';
  owner(addMembers(1, 6).replaceAll("'local'", "'" + environment + "'"));
  owner(
    "UPDATE ibeseech.accounts SET eligible=true WHERE id IN (SELECT account_id FROM ibeseech.account_sessions WHERE provider_session_id IN ('audit-1','audit-3'));",
  );
  owner('ANALYZE;');
  const pw = randomBytes(24).toString('hex');
  psql(`ALTER ROLE ibeseech_runtime LOGIN PASSWORD '${pw}';`);
  const database =
    'postgresql://ibeseech_runtime:' +
    pw +
    '@127.0.0.1:' +
    port +
    '/audit_schema';
  const control = new pg.Client({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    password: fixturePassword,
    database: 'audit_schema',
  });
  await control.connect();
  const results = [];
  const photo = await sharp({
    create: { width: 8, height: 8, channels: 3, background: '#45566b' },
  })
    .jpeg()
    .toBuffer();
  try {
    const variants = sessionLockStudy
      ? [
          [22, true, 'baseline', '.tmp/d380-runtime/build22/apps/api/dist'],
          [22, true, 'candidate', 'apps/api/dist'],
        ]
      : captureCandidate
        ? [
            [22, false],
            [22, true],
          ]
        : [
            [19, false],
            [21, false],
          ];
    for (const [version, captureEnabled, variant, runtime] of variants) {
      const load = (name) =>
        import(
          pathToFileURL(
            resolve(
              runtime ??
                (captureCandidate
                  ? 'apps/api/dist'
                  : '.tmp/d374-runtime/build' + version + '/apps/api/dist'),
              name,
            ),
          ).href
        );
      const [boot, config, credentialsModule, auth, media, logging] =
        await Promise.all([
          load('bootstrap.js'),
          load('config/api-configuration.js'),
          load('auth/session-credentials.js'),
          load('auth/auth-controller.js'),
          load('media/profile-media.js'),
          load('common/logging/backend-logger.js'),
        ]);
      const key = randomBytes(32);
      const custody = randomBytes(32);
      const keys = new credentialsModule.SessionCredentials(key, custody, {
        version: 'v1',
        environment,
      });
      const actors = [];
      for (let n = 1; n <= 6; n++) {
        const [id, account] = owner(
          `SELECT id, account_id FROM ibeseech.account_sessions WHERE provider_session_id='audit-${n}';`,
        ).split('|');
        const access = keys.create(id, 'access');
        await control.query('SET ROLE ibeseech_migrator');
        await control.query(
          'UPDATE ibeseech.account_sessions SET access_digest=$1 WHERE id=$2',
          [access.digest, id],
        );
        await control.query('RESET ROLE');
        actors.push({ account, token: access.token });
      }
      owner(
        'DELETE FROM ibeseech.discovery_page_snapshots; DELETE FROM ibeseech.discovery_query_budget; DELETE FROM ibeseech.discovery_exposure;',
      );
      const input = {
        APP_NAME: 'iBeseech',
        APP_ENV: environment,
        ...(captureEnabled && {
          PERFORMANCE_CAPTURE_ENABLED: 'true',
          PERFORMANCE_CAPTURE_EXPIRES_AT: new Date(Date.now() + 120_000)
            .toISOString()
            .replace(/\.\d{3}Z$/, 'Z'),
          PERFORMANCE_CAPTURE_ANDROID_BUILD: fixtureBuild,
        }),
        PORT: '3000',
        DATABASE_URL: database,
        LIMIT_USER: '20',
        AUTH_EMAIL_AVAILABLE: 'true',
        AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
        AUTH_SUPABASE_ISSUER: 'https://fixture.supabase.co/auth/v1',
        AUTH_SUPABASE_AUDIENCE: 'authenticated',
        AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256',
        AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'ibeseech_environment',
        AUTH_SESSION_KEY_VERSION: 'v1',
        AUTH_SESSION_DIGEST_KEY: key.toString('base64url'),
        AUTH_SESSION_CUSTODY_KEY: custody.toString('base64url'),
        AUTH_REGISTRATION_BINDING_KEY: randomBytes(32).toString('base64url'),
        SUPABASE_URL: 'https://fixture.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
        DATING_LOCATION_CATALOG_VERSION: 'audit-fixture',
        REALTIME_ENABLED: 'true',
        REALTIME_CONNECTION_LIMIT: '24',
      };
      const scope = new AsyncLocalStorage();
      const challenges = { statement: false, storage: false };
      const driver = instrumentPool(database, scope, challenges);
      const prisma = new PrismaClient({
        adapter: new (captureEnabled ? PerformancePrismaPg : PrismaPg)(
          driver.pool,
          { schema: 'ibeseech' },
        ),
      });
      const transactionErrors = [];
      const transaction = prisma.$transaction.bind(prisma);
      prisma.$transaction = (...args) => {
        const label = scope.getStore();
        return transaction(...args).catch((error) => {
          const code = ['P2010', 'P2024', 'P2028', 'P2034'].includes(error.code)
            ? error.code
            : 'unclassified';
          transactionErrors.push({ label, code });
          throw error;
        });
      };
      const configuration = config.readApiConfiguration(input);
      const captured = [];
      const logger =
        captureCandidate &&
        new logging.BackendLogger(configuration, (line) => {
          const entry = JSON.parse(line);
          if (entry.module === 'performance') captured.push(entry);
        });
      const app = await boot.createApiApplication(
        configuration,
        async () => {
          await prisma.$connect();
          return { client: prisma, close: () => prisma.$disconnect() };
        },
        logger || undefined,
        undefined,
        input,
      );
      // This provider stands in only for object bytes. The real issue/redeem SQL and protected stream execute.
      app.get(auth.AUTHENTICATION).profileMedia = new media.ProfileMedia(
        () => prisma,
        {
          async readDerivative() {
            if (challenges.storage) {
              challenges.storage = false;
              throw Object.assign(
                new Error('Isolated storage transport failure'),
                { code: 'ECONNRESET' },
              );
            }
            return { stream: Readable.from([photo]), bytes: photo.length };
          },
        },
        'audit-fixture',
      );
      const fastify = app.getHttpAdapter().getInstance();
      fastify.addHook('onRequest', (req, _reply, done) =>
        scope.run(
          { id: req.id, stage: routes.get(req.routeOptions.url) ?? 'other' },
          done,
        ),
      );
      await app.listen(0, '127.0.0.1');
      const address = app.getHttpServer().address().port;
      const requestFor = (actor, method, path, body) =>
        http(address, actor.token, method, path, body);
      const describe = (event) => ({
        stage: event.stage,
        status: event.status,
        ms: event.ms,
        ...(event.status >= 400 ? { code: event.json().code } : {}),
        transactionErrors: transactionErrors
          .filter((item) => item.label?.id === event.id)
          .map(({ code }) => code),
        checkout: driver.checkout
          .filter((item) => item.label?.id === event.id)
          .map(({ ms, error }) => ({ ms, error })),
        statements: driver.statements
          .filter((item) => item.label?.id === event.id)
          .map(({ operation, ms, error }) => ({ operation, ms, error })),
      });
      const startup = (actor) =>
        requestFor(actor, 'POST', '/auth/startup/v1', {
          locationPermission: 'approximate',
        });
      const issuedMedia = new WeakMap();
      const first = async (actor) => {
        const start = performance.now();
        const steps = [await startup(actor)];
        if (steps[0].status === 404 && version === 19) {
          steps.push(await requestFor(actor, 'POST', '/auth/session/restore'));
          steps.push(await requestFor(actor, 'GET', '/auth/member/location'));
          steps.push(
            await requestFor(actor, 'GET', '/auth/discovery/capabilities'),
          );
        } else if (steps[0].status === 200) {
          const data = steps[0].json();
          assert(
            data.session &&
              data.location &&
              (data.session.routing === 'dashboard_ready' || data.capabilities),
            'Incomplete fixture startup context: ' +
              JSON.stringify({
                keys: Object.keys(data),
                routing: data.session?.routing,
                event: describe(steps[0]),
              }),
          );
          if (data.session.routing === 'dashboard_ready') {
            steps.push(
              await requestFor(actor, 'GET', '/auth/discovery/capabilities'),
            );
          }
        }
        const result = (complete) => ({
          complete,
          ms: rounded(performance.now() - start),
          stages: steps.map(describe),
        });
        if (
          steps
            .slice(version === 19 ? 1 : 0)
            .some((step) => step.status !== 200)
        )
          return result(false);
        const page = await requestFor(actor, 'POST', '/auth/discovery/query', {
          pageSize: 10,
          filters: {},
          live: true,
        });
        steps.push(page);
        const profile = page.status === 200 ? page.json().items[0] : null;
        if (!profile) return result(false);
        const mediaId = profile.media.find(({ kind }) => kind === 'photo')?.id;
        assert(
          mediaId,
          'Eligible profile has no photo in its actual projection',
        );
        const selection = { memberId: profile.id, mediaId };
        const issue = await requestFor(
          actor,
          'POST',
          '/auth/discovery/media',
          selection,
        );
        steps.push(issue);
        if (issue.status !== 200) return result(false);
        const url = issue.json().url;
        issuedMedia.set(actor, { selection, url });
        const content = await requestFor(actor, 'GET', url);
        steps.push(content);
        return result(content.status === 200 && content.body.equals(photo));
      };
      let socket;
      try {
        const normal = await first(actors[0]);
        socket = await openSocket(address, actors[4].token);
        const concurrent = [];
        for (let i = 0; i < 3; i++) {
          // A fixture-owned eligibility write schedules real gateway scan work.
          owner(
            `UPDATE ibeseech.onboarding_drafts SET answers=jsonb_set(answers,'{firstName}',to_jsonb('Fixture edit ${i}'::text)) WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${actors[1].account}');`,
          );
          concurrent.push(
            ...(await Promise.all(actors.slice(0, 3).map(first))),
          );
        }
        const report = {
          version,
          normal,
          concurrent,
          realtimeSubscribed: true,
          variant,
          pool: driver.summary(),
        };
        if (sessionLockStudy) {
          const actor = actors[0];
          const { selection, url } = issuedMedia.get(actor);
          const started = performance.now();
          const admission = openSocket(address, actor.token).then((peer) => {
            peer.close();
            return rounded(performance.now() - started);
          });
          const [events, realtimeMs] = await Promise.all([
            Promise.all([
              startup(actor),
              requestFor(actor, 'POST', '/auth/session/restore'),
              requestFor(actor, 'GET', '/auth/member/location'),
              requestFor(actor, 'POST', '/auth/discovery/query', {
                pageSize: 10,
                filters: {},
                live: true,
              }),
              requestFor(actor, 'POST', '/auth/discovery/media', selection),
              requestFor(actor, 'GET', url),
            ]),
            admission,
          ]);
          report.sameAccount = { requests: events.map(describe), realtimeMs };
          assert(events.every((event) => event.status === 200));
        }
        await control.query('BEGIN');
        await control.query('SET LOCAL ROLE ibeseech_migrator');
        await control.query('SELECT ibeseech.lock_session_account($1::uuid)', [
          actors[0].account,
        ]);
        try {
          const pendingReads = Promise.all([
            requestFor(actors[0], 'POST', '/auth/discovery/query', {
              pageSize: 10,
              filters: {},
              live: true,
            }),
            requestFor(actors[0], 'GET', '/auth/member/location'),
          ]);
          if (sessionLockStudy) {
            // Let both loopback handlers enter before observing the fixture holder's exact lock.
            await wait(25);
            const { rows } = await control.query(`
              SELECT count(*)::int AS waiting FROM pg_catalog.pg_locks wanted
              JOIN pg_catalog.pg_locks held USING (locktype, database, classid, objid, objsubid)
              WHERE held.locktype='advisory' AND held.pid=pg_backend_pid() AND held.granted AND NOT wanted.granted
            `);
            report.observedAdvisoryWaiters = rows[0].waiting;
          }
          const [page, location] = await pendingReads;
          if (sessionLockStudy) assert(report.observedAdvisoryWaiters > 0);
          report.sharedRouteLocks = [describe(page), describe(location)];
        } finally {
          await control.query('ROLLBACK');
        }
        if (captureCandidate) {
          const { selection, url } = issuedMedia.get(actors[0]);
          await control.query('BEGIN');
          await control.query('SET LOCAL ROLE ibeseech_migrator');
          await control.query(
            'SELECT ibeseech.lock_session_account($1::uuid)',
            [actors[0].account],
          );
          try {
            const [grant, content] = await Promise.all([
              requestFor(actors[0], 'POST', '/auth/discovery/media', selection),
              requestFor(actors[0], 'GET', url),
            ]);
            report.mediaLocks = [describe(grant), describe(content)];
            for (const event of report.mediaLocks) {
              assert.equal(event.status, 503);
              assert(
                event.statements.some(
                  (item) =>
                    item.operation === 'read_sessions' &&
                    item.error === '55P03',
                ),
              );
            }
            const arrival = performance.now();
            const blocked = new WebSocket(
              'ws://127.0.0.1:' + address + '/auth/realtime',
              'ibeseech.rt.v1',
              {
                headers: { authorization: 'Bearer ' + actors[0].token },
                handshakeTimeout: 2000,
              },
            );
            blocked.on('error', () => undefined);
            try {
              const [, response] = await once(blocked, 'unexpected-response', {
                signal: globalThis.AbortSignal.timeout(2500),
              });
              response.resume();
              report.websocketLock = {
                status: response.statusCode,
                elapsedMs: rounded(performance.now() - arrival),
              };
              assert.equal(response.statusCode, 503);
            } finally {
              blocked.terminate();
            }
          } finally {
            await control.query('ROLLBACK');
          }
        }
        if (version !== 19 && !sessionLockStudy) {
          if (captureEnabled) await wait(2100);
          await control.query('BEGIN');
          await control.query('SET LOCAL ROLE ibeseech_migrator');
          await control.query(
            'SELECT ibeseech.lock_session_account($1::uuid)',
            [actors[0].account],
          );
          try {
            report.lock = describe(await startup(actors[0]));
          } finally {
            await control.query('ROLLBACK');
          }
          if (captureEnabled) await wait(2100);
          challenges.statement = true;
          report.statement = describe(
            await requestFor(actors[1], 'POST', '/auth/discovery/query', {
              pageSize: 10,
              filters: {},
              live: true,
            }),
          );
          assert.equal(challenges.statement, false);
          if (captureEnabled) await wait(2100);
          const leases = await Promise.all([
            driver.pool.connect(),
            driver.pool.connect(),
          ]);
          try {
            report.poolExhaustion = describe(
              await requestFor(actors[1], 'POST', '/auth/discovery/query', {
                pageSize: 10,
                filters: {},
                live: true,
              }),
            );
          } finally {
            for (const lease of leases) lease.release();
          }
          // Prove a provider failure can share the envelope after successful SQL.
          if (captureEnabled) await wait(10200);
          challenges.storage = true;
          const failedPhoto = await first(actors[5]);
          report.storageReset = {
            dependency: 'fixture-storage',
            category: 'ECONNRESET',
            event: failedPhoto.stages.at(-1),
          };
          assert.equal(challenges.storage, false);
          assert.equal(failedPhoto.complete, false);
          assert.equal(report.storageReset.event.stage, 'content');
          assert.equal(report.storageReset.event.status, 503);
          assert(
            report.storageReset.event.statements.every(
              (statement) => !statement.error,
            ),
          );
          report.recovered =
            (await requestFor(actors[0], 'GET', '/auth/member/location'))
              .status === 200;
        }
        const context = `(SELECT account_id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'),(SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'),(SELECT access_digest FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'),'${environment}'`;
        const [explain] = JSON.parse(
          owner(
            `BEGIN; EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT ibeseech.discovery_query_live(${context},'{}',NULL,NULL,10,NULL,NULL,NULL,'[]'); ROLLBACK;`,
          ),
        );
        report.pagePlan = {
          node: explain.Plan['Node Type'],
          executionMs: explain['Execution Time'],
          sharedHits: explain.Plan['Shared Hit Blocks'],
          sharedReads: explain.Plan['Shared Read Blocks'],
        };
        report.nestedPagePlan = await sampleNestedPlan(
          control,
          `SELECT ibeseech.discovery_query_live(${context},'{}',NULL,NULL,10,NULL,NULL,NULL,'[]')`,
        );
        if (sessionLockStudy) {
          const { rows } = await control.query(`
            SELECT proname AS routine
            FROM pg_catalog.pg_proc
            WHERE pronamespace='ibeseech'::regnamespace AND prosrc LIKE '%ibeseech.lock_session_account(%'
            ORDER BY proname
          `);
          report.accountLockCallers = rows.map(({ routine }) => routine);
          const { selection, url } = issuedMedia.get(actors[0]);
          const { memberId, mediaId } = selection;
          const lease = url.split('/').at(-1);
          report.nestedMediaIssuePlan = await sampleNestedPlan(
            control,
            `SELECT ibeseech.discovery_media_issue(${context},'${memberId}'::uuid,'${mediaId}'::uuid,NULL)`,
          );
          report.nestedMediaRedeemPlan = await sampleNestedPlan(
            control,
            `SELECT ibeseech.discovery_media_redeem(${context},'${lease}'::uuid)`,
          );
          report.nestedLocationPlan = await sampleNestedPlan(
            control,
            `SELECT ibeseech.member_location_command(${context},'audit-fixture',NULL,'state','{}')`,
          );
        }
        report.pool = driver.summary();
        report.workerRoutineCalls = driver.statements.filter(
          (item) => !item.label && item.operation.startsWith('rt_'),
        ).length;
        assert(normal.complete && concurrent.every((row) => row.complete));
        assert.equal(report.pool.connectionsHighWater, 2);
        assert(
          report.sharedRouteLocks.every(
            (event) =>
              event.status === 503 &&
              event.statements.some((item) => item.error === '55P03'),
          ),
        );
        if (version !== 19 && !sessionLockStudy) {
          assert.equal(report.lock?.status, 503);
          assert(report.lock.statements.some((item) => item.error === '55P03'));
          assert.equal(report.statement?.status, 503);
          assert(
            report.statement.statements.some((item) => item.error === '57014'),
          );
          assert.equal(report.poolExhaustion?.status, 503);
          assert(report.poolExhaustion.transactionErrors.includes('P2028'));
          assert.equal(report.recovered, true);
        }
        if (captureCandidate) {
          await wait(10);
          report.captureEnabled = captureEnabled;
          report.capture = captured;
          if (captureEnabled) {
            const content = captured.find(
              (event) =>
                event.operation === 'media_content' && event.status === 200,
            );
            assert(content);
            for (const stage of [
              'authentication',
              'pool_acquire',
              'transaction_start',
              'protected_sql',
              'media_redeem',
              'storage_headers',
              'storage_first_byte',
              'storage_transfer',
            ])
              assert(
                content.stages.some(
                  (item) =>
                    item.stage === stage && item.durationMs !== undefined,
                ),
                stage,
              );
            assert(
              captured.some(
                (event) =>
                  event.operation === 'websocket_admission' &&
                  event.status === 101 &&
                  event.stages.some((item) => item.stage === 'protected_sql'),
              ),
            );
            const failures = captured
              .filter((event) => event.status === 503)
              .flatMap((event) => event.stages.map((item) => item.failure));
            if (!sessionLockStudy) {
              assert(failures.some((error) => error?.postgres === '55P03'));
              assert(failures.some((error) => error?.postgres === '57014'));
              assert(failures.some((error) => error?.prisma === 'P2028'));
              assert(
                failures.some((error) => error?.transport === 'ECONNRESET'),
              );
            }
            for (const actor of actors) {
              assert(!JSON.stringify(captured).includes(actor.token));
              assert(!JSON.stringify(captured).includes(actor.account));
            }
          } else assert.equal(captured.length, 0);
        }
        results.push(report);
      } finally {
        socket?.terminate();
        await boot.closeApiApplication(app);
        await driver.pool.end();
      }
    }
  } finally {
    await control.end();
  }
  writeFileSync(
    resolve(folder, 'startup-dependency-results.json'),
    JSON.stringify(results, null, 2) + '\n',
  );
  console.log(
    JSON.stringify(
      results.map(
        ({
          version,
          normal,
          concurrent,
          lock,
          statement,
          poolExhaustion,
          recovered,
          pool,
          pagePlan,
          workerRoutineCalls,
          sharedRouteLocks,
        }) => ({
          version,
          normal,
          concurrent: {
            complete: concurrent.filter((row) => row.complete).length,
            total: concurrent.length,
            ms: concurrent.map((row) => row.ms),
          },
          lock,
          statement,
          poolExhaustion,
          recovered,
          pool,
          pagePlan,
          workerRoutineCalls,
          sharedRouteLocks,
        }),
      ),
    ),
  );
}
