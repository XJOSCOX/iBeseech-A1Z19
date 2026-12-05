import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { WebSocket } from 'ws';
import { SessionCredentials } from '../../../apps/api/dist/auth/session-credentials.js';

const hosts = ['api-dev.ibeseech.com', 'ibeseech-api-dev.onrender.com'];
const worker = new URL('./shared-admission-worker.mjs', import.meta.url);
const workerList = [];

async function start(input, certificate, root = '.') {
  const child = fork(worker, [], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    env: { ...process.env, NODE_EXTRA_CA_CERTS: certificate },
  });
  workerList.push(child);
  const { port } = await Promise.race([
    new Promise((accept) => child.once('message', accept)),
    new Promise((_, reject) =>
      child.once('exit', (code) =>
        reject(new Error('Fixture worker exited: ' + code)),
      ),
    ),
    delay(25_000, undefined, { ref: false }).then(() => {
      throw new Error('Fixture worker startup timeout');
    }),
    Promise.resolve().then(() => {
      child.send({ root, input });
      return new Promise(() => {});
    }),
  ]);
  return { port, pid: child.pid };
}

async function http(port, path, host, token, payload) {
  const response = await new Promise((accept, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: payload ? 'POST' : 'GET',
        headers: {
          Host: host,
          'X-Forwarded-Proto': 'https',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
        },
      },
      accept,
    );
    req.once('error', reject);
    req.end(payload ? JSON.stringify(payload) : undefined);
  });
  const content = [];
  for await (const chunk of response) content.push(chunk);
  return {
    status: response.statusCode,
    json: () => JSON.parse(Buffer.concat(content).toString()),
  };
}

function socket(port, host, token) {
  const started = performance.now();
  const connection = new WebSocket(
    'ws://127.0.0.1:' + port + '/auth/realtime',
    'ibeseech.rt.v1',
    {
      handshakeTimeout: 8_000,
      headers: {
        Host: host,
        'X-Forwarded-Proto': 'https',
        Authorization: 'Bearer ' + token,
      },
    },
  );
  connection.on('error', () => undefined);
  const result = new Promise((accept, reject) => {
    connection.once('error', reject);
    connection.once('open', () =>
      accept({ status: 101, ms: performance.now() - started, connection }),
    );
    connection.once('unexpected-response', (request, response) => {
      response.resume();
      accept({
        status: response.statusCode,
        retry: response.headers['retry-after'],
        ms: performance.now() - started,
      });
      request.destroy();
    });
  });
  return result;
}

const elapsed = (ms) => Math.round(ms * 100) / 100;
async function bounded(operation) {
  return Promise.race([
    operation,
    delay(6_000, undefined, { ref: false }).then(() => {
      throw new Error('Fixture response timeout');
    }),
  ]);
}

export async function verifySharedAdmission({
  folder,
  psql,
  owner,
  port,
  schema,
}) {
  const routine = schema.functions.find(
    ({ name }) => name === 'rt_connect_shared_development',
  );
  assert(routine?.securityDefiner);
  assert.equal(routine.owner, 'ibeseech_migrator');
  assert.deepEqual(routine.config, ['search_path=pg_catalog, pg_temp']);
  assert.equal(routine.member, true);
  assert.equal(routine.staff || routine.public, false);
  assert(schema.relations.find(({ name }) => name === 'rt_connection')?.forced);
  assert.equal(
    psql(
      "SELECT has_table_privilege('ibeseech_runtime','ibeseech.rt_connection','SELECT')",
      'postgres',
      'audit_schema',
    ),
    'f',
  );

  const password = randomBytes(24).toString('hex');
  psql("ALTER ROLE ibeseech_runtime LOGIN PASSWORD '" + password + "';");
  const key = randomBytes(32);
  const custody = randomBytes(32);
  const signer = new SessionCredentials(key, custody, {
    version: 'v1',
    environment: 'development',
  });
  const actor = (sid = randomUUID()) => ({
    sid,
    ...signer.create(sid, 'access'),
  });
  const a = actor(
    owner(
      "SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'",
    ),
  );
  const b = actor(
    owner(
      "SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-2'",
    ),
  );
  const extra = Array.from({ length: 5 }, () => actor());
  const aid = owner(
    "SELECT account_id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'",
  );
  owner(`UPDATE ibeseech.admission_policy SET environment='development';
    INSERT INTO ibeseech.discovery_active_markets(environment,country_code)
    VALUES('development','US') ON CONFLICT DO NOTHING;
    UPDATE ibeseech.registration_attempts SET environment='development';
    UPDATE ibeseech.account_sessions SET environment='development';
    UPDATE ibeseech.member_accepted_current SET observed_at=now()-interval '365 days',
      accepted_at=now()-interval '365 days',evidence_expires_at=now()-interval '364 days';
    DELETE FROM ibeseech.device_dating_location;
    UPDATE ibeseech.account_sessions SET access_digest='${a.digest}' WHERE id='${a.sid}';
    UPDATE ibeseech.account_sessions SET access_digest='${b.digest}' WHERE id='${b.sid}';
    ${extra
      .map(
        (session) => `INSERT INTO ibeseech.account_sessions(
      id,account_id,identity_id,provider_session_id,original_method,environment,state,created_at,last_seen_at,
      expires_at,access_digest,refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
      SELECT '${session.sid}',account_id,identity_id,'${session.sid}',original_method,environment,state,
      created_at,last_seen_at,expires_at,'${session.digest}','v1.'||repeat('f',64),sealed_provider,
      provider_expires_at,absolute_deadline,idle_deadline
      FROM ibeseech.account_sessions WHERE id='${a.sid}';`,
      )
      .join('\n')}`);
  const input = {
    APP_NAME: 'iBeseech',
    APP_ENV: 'development',
    PORT: '3000',
    DATABASE_URL:
      'postgresql://ibeseech_runtime:' +
      password +
      '@127.0.0.1:' +
      port +
      '/audit_schema?sslmode=verify-full',
    DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS: '4000',
    HOSTED_LISTENER_ENABLED: 'true',
    RENDER: 'true',
    RENDER_SERVICE_TYPE: 'web',
    RENDER_EXTERNAL_HOSTNAME: hosts[1],
    AUTH_DEVELOPMENT_SHARED_RATE_LIMIT: 'true',
    AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
    AUTH_EMAIL_AVAILABLE: 'true',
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
    LIMIT_USER: '20',
    REALTIME_ENABLED: 'true',
    REALTIME_CONNECTION_LIMIT: '24',
  };
  const runtimeDb = new Client({
    connectionString: input.DATABASE_URL.replace('?sslmode=verify-full', ''),
    application_name: 'fixture-admission-measurement',
  });
  await runtimeDb.connect();
  const claim = async (session, fence = randomUUID()) => {
    const start = performance.now();
    const {
      rows: [{ result }],
    } = await runtimeDb.query(
      'SELECT ibeseech.rt_connect_shared_development($1,$2,$3,$4) result',
      [session.sid, aid, session.digest, fence],
    );
    return { result, fence, ms: performance.now() - start };
  };
  const drop = (session, fence) =>
    runtimeDb.query('SELECT ibeseech.rt_disconnect($1,$2)::text', [
      session.sid,
      fence,
    ]);
  try {
    const certificate = resolve(folder, 'fixture-postgres.crt');
    const baseline = await start(input, certificate, '.tmp/rt4-build18');
    const disabled = await start(
      { ...input, REALTIME_ENABLED: 'false' },
      certificate,
    );
    const [alpha, beta] = await Promise.all([
      start(input, certificate),
      start(input, certificate),
    ]);
    assert.equal(
      new Set([baseline.pid, disabled.pid, alpha.pid, beta.pid]).size,
      4,
    );
    for (const [backend, version] of [
      [baseline, 18],
      [disabled, 19],
      [alpha, 19],
      [beta, 19],
    ]) {
      for (const host of hosts) {
        assert.equal(
          (await (await http(backend.port, '/version', host)).json()).build,
          version,
        );
        assert.equal(
          (await http(backend.port, '/health/ready', host)).status,
          200,
        );
        assert.equal(
          (await http(backend.port, '/auth/session', host, a.token)).status,
          200,
        );
        const location = await http(
          backend.port,
          '/auth/member/location',
          host,
          a.token,
        );
        assert.equal(location.status, 200);
        assert.equal(location.json().location.current.state, 'saved');
        assert.equal(location.json().location.current.acceptedLocation, true);
        const discover = await http(
          backend.port,
          '/auth/discovery/query',
          host,
          a.token,
          { pageSize: 10, filters: {} },
        );
        assert.equal(discover.status, 200);
        assert.equal(discover.json().items.length, 1);
      }
    }
    const prior = await Promise.all(
      hosts.map((host) => socket(baseline.port, host, a.token)),
    );
    const fallback = await Promise.all(
      hosts.map((host) => socket(disabled.port, host, a.token)),
    );
    assert.deepEqual(
      prior.map(({ status }) => status),
      [403, 403],
    );
    assert.deepEqual(
      fallback.map(({ status }) => status),
      [404, 404],
    );

    const admission = [
      await socket(alpha.port, hosts[0], a.token),
      await socket(beta.port, hosts[1], b.token),
    ];
    assert.deepEqual(
      admission.map(({ status }) => status),
      [101, 101],
    );
    const subscribe = async ({ connection }) => {
      const frame = bounded(
        new Promise((accept) => {
          connection.on('message', (data) => {
            const msg = JSON.parse(data);
            if (msg.type === 'subscribed') accept(msg);
          });
        }),
      );
      connection.send(
        JSON.stringify({
          v: 1,
          kind: 'control',
          type: 'subscribe',
          scope: 'sync',
        }),
      );
      assert.equal((await frame).scope, 'sync');
    };
    await Promise.all(admission.map(subscribe));
    const [overlap, malformed, badSession] = await Promise.all([
      socket(beta.port, hosts[1], a.token),
      socket(alpha.port, hosts[0], 'invalid'),
      socket(beta.port, hosts[1], actor().token),
    ]);
    assert.equal(overlap.status, 429);
    assert.deepEqual([malformed.status, badSession.status], [401, 401]);

    const rotation = signer.create(a.sid, 'access');
    const closed = once(admission[0].connection, 'close');
    owner(
      "UPDATE ibeseech.account_sessions SET access_digest='" +
        rotation.digest +
        "' WHERE id='" +
        a.sid +
        "'",
    );
    assert.equal((await bounded(closed))[0], 4401);
    assert.equal((await socket(beta.port, hosts[1], a.token)).status, 401);
    const next = await socket(alpha.port, hosts[0], rotation.token);
    assert.equal(next.status, 101);
    await subscribe(next);
    const revoked = once(next.connection, 'close');
    owner(
      "UPDATE ibeseech.account_sessions SET state='REVOKED',revoked_at=now(),sealed_provider=NULL WHERE id='" +
        a.sid +
        "'",
    );
    assert.equal((await bounded(revoked))[0], 4401);
    assert.equal(
      (await socket(alpha.port, hosts[0], rotation.token)).status,
      401,
    );
    admission[1].connection.close();

    // Five distinct live sessions for the same account race across the two
    // processes. The original 15s leases may outlive a revoked generation.
    await delay(15_100);
    const race = await Promise.all(
      extra.map((session, index) =>
        socket(
          index % 2 ? beta.port : alpha.port,
          hosts[index % 2],
          session.token,
        ),
      ),
    );
    // Admission's existing environment try-lock may reject a concurrent
    // attempt. At this point all contenders have one account lock and at
    // most four can win regardless of which worker serves them.
    const open = race.filter(({ status }) => status === 101);
    assert.equal(open.length, 4);
    assert.deepEqual(
      race.filter(({ status }) => status !== 101).map(({ status }) => status),
      [429],
    );
    const counts = owner(
      'SELECT count(*) FROM ibeseech.rt_connection WHERE generation IS NOT NULL AND lease_until>clock_timestamp()',
    );
    assert.equal(counts, '4');
    await Promise.all(
      open.map(async ({ connection }) => {
        const close = once(connection, 'close');
        connection.close();
        await bounded(close);
      }),
    );
    const deadline = performance.now() + 5_000;
    while (
      owner(
        'SELECT count(*) FROM ibeseech.rt_connection WHERE generation IS NOT NULL AND lease_until>clock_timestamp()',
      ) !== '0'
    ) {
      assert(performance.now() < deadline, 'expected orderly releases');
      await delay(10);
    }
    const timings = [];
    // Two earlier successful generations on the revoked session and four
    // successful race entries remain chargeable. Fill the remaining six.
    for (let index = 0; index < 6; index++) {
      const session = extra[index % extra.length];
      const { result, fence, ms } = await claim(session);
      assert.ok(result.lease);
      timings.push(elapsed(ms));
      await drop(session, fence);
    }
    const capped = await claim(extra[0]);
    assert.ok(capped.result.retry >= 1 && capped.result.retry <= 60);
    owner(
      "UPDATE ibeseech.rt_connection SET reset_at=clock_timestamp()-interval '1 second'",
    );
    const recovered = await claim(extra[0]);
    assert.ok(recovered.result.lease);
    await drop(extra[0], recovered.fence);
    for (let index = 1; index < 6; index++) {
      const attempt = await claim(extra[0]);
      assert.ok(attempt.result.lease);
      timings.push(elapsed(attempt.ms));
      await drop(extra[0], attempt.fence);
    }
    assert.equal((await claim(extra[0])).result.retry, 15);
    assert.equal(
      (await claim({ ...extra[1], digest: 'invalid' })).result,
      null,
    );

    // Test real expiry independently of the lease and accounting windows.
    owner(
      "UPDATE ibeseech.account_sessions SET expires_at=clock_timestamp() WHERE id='" +
        b.sid +
        "'",
    );
    // Beta served two reconnect attempts after the refill, leaving a token
    // to verify expired credentials independently of the ingress limit.
    assert.equal((await socket(beta.port, hosts[0], b.token)).status, 401);
    const saturation = Promise.all(
      Array.from({ length: 6 }, () =>
        socket(alpha.port, hosts[0], extra[0].token),
      ),
    );
    const ordinarySession = await http(
      alpha.port,
      '/auth/session',
      hosts[0],
      extra[0].token,
    );
    assert.equal(ordinarySession.status, 200);
    const overload = await saturation;
    assert(overload.some(({ status }) => status === 429));
    for (const attempt of overload) attempt.connection?.close();
    const peaks = JSON.parse(
      owner(`SELECT jsonb_build_object('observedRuntimeConnections',count(*),
      'maximumPerApplicationProcess',2) FROM pg_stat_activity
      WHERE usename='ibeseech_runtime' AND application_name<>'fixture-admission-measurement'`),
    );
    assert.ok(peaks.observedRuntimeConnections <= 8);
    const evidence = {
      build18Statuses: prior.map(({ status }) => status),
      disabledBuild19Statuses: fallback.map(({ status }) => status),
      enabledBuild19Statuses: admission.map(({ status }) => status),
      successfulHandshakeMs: [...admission, next, ...open].map(({ ms }) =>
        elapsed(ms),
      ),
      sharedProtectedQueryMs: timings,
      accountConcurrentSuccessful: open.length,
      accountConcurrentRejected: race.length - open.length,
      rotationAndRevocationCloseCode: 4401,
      expiredStatus: 401,
      restSessionDuringSocketSaturation: ordinarySession.status,
      socketSaturationStatuses: overload.map(({ status }) => status),
      connectionObservation: peaks,
    };
    writeFileSync(
      resolve(folder, 'shared-admission.json'),
      JSON.stringify(evidence, null, 2) + '\n',
    );
    console.log(JSON.stringify(evidence));
  } finally {
    for (const child of workerList) {
      if (child.connected) {
        const done = once(child, 'exit');
        child.disconnect();
        await bounded(done).catch(() => child.kill());
      }
    }
    await runtimeDb.end();
  }
}
