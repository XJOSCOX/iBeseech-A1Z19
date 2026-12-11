import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { Agent, request as httpRequest } from 'node:http';
import { Test } from '@nestjs/testing';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import {
  AuthController,
  AUTHENTICATION,
} from '../dist/auth/auth-controller.js';
import { AdmissionMemberAuthority } from '../dist/auth/admission-member-authority.js';
import { MemberSessionService } from '../dist/auth/member-session-service.js';
import { OnboardingDrafts } from '../dist/auth/onboarding-drafts.js';
import { PostgresSessionStore } from '../dist/auth/postgres-session-store.js';
import { SessionCredentials } from '../dist/auth/session-credentials.js';
import { DiscoveryService } from '../dist/discovery/discovery-service.js';
import { HttpErrorFilter } from '../dist/common/errors/http-error-handler.js';
import { ApplicationError } from '../dist/common/errors/application-error.js';

function fixture({
  initialRoute = 'member_eligible',
  transition,
  oversized = false,
  metadataFailure,
  beforeRead,
  sharedDevelopmentBudget = false,
} = {}) {
  const now = Date.now();
  const id = randomUUID();
  const accountId = randomUUID();
  const credentials = new SessionCredentials(randomBytes(32), randomBytes(32));
  const access = credentials.create(id, 'access');
  const record = {
    id,
    accountId,
    createdAt: now,
    lastActivityAt: now,
    state: 'active',
    accessUntil: now + 60_000,
    accessDigest: access.digest,
    principal: { environment: 'local', issuer: 'fixture', subject: 'fixture' },
  };
  const calls = [];
  const allowances = [];
  let transactions = 0;
  const sql = {
    async $queryRaw(strings) {
      const operation = /ibeseech\.([a-z_]+)/.exec(strings.join(''))?.[1];
      calls.push(operation);
      await beforeRead?.(calls.length, (transition) => {
        if (transition === 'rotated') {
          record.accessDigest = credentials.create(id, 'access').digest;
        } else if (transition === 'expired') {
          record.accessUntil = now;
        } else {
          record.state = transition;
        }
      });
      switch (operation) {
        case 'read_sessions':
          return [{ record }];
        case 'password_account_routing':
          return [{ accountId, routing: initialRoute }];
        case 'member_location_command':
          return [
            {
              result: {
                outcome: 'ok',
                location: {
                  refresh: {},
                  marker: oversized ? 'x'.repeat(16_384) : 'fixture',
                },
              },
            },
          ];
        case 'discovery_capabilities':
          if (metadataFailure) throw new ApplicationError(metadataFailure);
          if (transition) record.state = transition;
          return [
            { result: { outcome: 'ok', locationReady: true, tier: 'free' } },
          ];
        default:
          throw new Error('Unexpected operation');
      }
    },
    async $transaction(work) {
      transactions++;
      return work(sql);
    },
  };
  const sessions = new MemberSessionService(
    {},
    new AdmissionMemberAuthority(sql),
    new PostgresSessionStore(sql),
    credentials,
    async () => {},
    () => now,
    'local',
    (operation) => allowances.push(operation),
  );
  const options = {
    policy: { password: true, environment: 'local' },
    sharedDevelopmentBudget,
    limits: { consume: (op, scope) => allowances.push(op + ':' + scope) },
    sessions,
    onboarding: new OnboardingDrafts(() => sql),
    discovery: new DiscoveryService(() => sql, randomBytes(32)),
  };
  const controller = new AuthController(options);
  const request = (url, body, token = access.token) => ({
    url: '/auth/' + url,
    body,
    headers: { authorization: 'Bearer ' + token },
    signal: new globalThis.AbortController().signal,
  });
  const reply = { hasHeader: () => true, raw: { destroyed: false } };
  const body = { locationPermission: 'approximate' };
  return {
    calls,
    allowances,
    controller,
    options,
    access: access.token,
    get transactions() {
      return transactions;
    },
    bootstrap: (input = body, token) =>
      controller.startupContext(
        input,
        request('startup/v1', input, token),
        reply,
      ),
    async legacy() {
      return {
        session: await controller.restore(request('session/restore'), reply),
        location: await controller.memberLocation(
          request('member/location'),
          reply,
        ),
        capabilities: await controller.discoveryCapabilities(
          request('discovery/capabilities'),
          reply,
        ),
      };
    },
  };
}

test('startup composes the legacy protected reads with matching authority and budgets', async () => {
  const baseline = fixture();
  const candidate = fixture();
  const old = await baseline.legacy();
  const current = await candidate.bootstrap();
  assert.equal(current.version, 1);
  assert.equal(current.session.routing, old.session.routing);
  assert.deepEqual(current.location, old.location);
  assert.deepEqual(current.capabilities, old.capabilities);
  assert.deepEqual(candidate.allowances, baseline.allowances);
  assert.equal(baseline.transactions, 4);
  assert.equal(candidate.transactions, 2);
  assert.equal(baseline.calls.length, 7);
  assert.equal(candidate.calls.length, 5);
  assert.deepEqual(candidate.calls, [
    'read_sessions',
    'password_account_routing',
    'member_location_command',
    'discovery_capabilities',
    'read_sessions',
  ]);
  assert.equal(Object.hasOwn(current.session, 'accessDigest'), false);
});

test('startup is strict, route-specific, bounded and fails closed at its final session fence', async () => {
  const rejected = fixture();
  await assert.rejects(
    rejected.bootstrap({ locationPermission: 'approximate', filters: {} }),
    { code: 'VALIDATION_FAILED' },
  );
  await assert.rejects(rejected.bootstrap({ locationPermission: 'none' }), {
    code: 'VALIDATION_FAILED',
  });
  await assert.rejects(rejected.bootstrap(undefined, 'invalid'), {
    code: 'AUTHENTICATION_REQUIRED',
  });
  assert.deepEqual(rejected.calls, []);
  for (const initialRoute of [
    'legal_required',
    'onboarding_required',
    'ineligible',
  ]) {
    const scoped = fixture({ initialRoute });
    assert.deepEqual(Object.keys(await scoped.bootstrap()), [
      'version',
      'session',
    ]);
    assert.equal(scoped.calls.length, 3);
  }
  const dashboard = await fixture({
    initialRoute: 'dashboard_ready',
  }).bootstrap();
  assert.ok(dashboard.location);
  assert.equal(dashboard.capabilities, undefined);
  const oversized = await fixture({ oversized: true }).bootstrap();
  assert.deepEqual(Object.keys(oversized), ['version', 'session']);
  const partial = await fixture({
    metadataFailure: 'DEPENDENCY_TIMEOUT',
  }).bootstrap();
  assert.equal(partial.session.routing, 'member_eligible');
  assert.ok(partial.location);
  assert.equal(partial.capabilities, undefined);
  await assert.rejects(
    fixture({ metadataFailure: 'RATE_LIMIT_EXCEEDED' }).bootstrap(),
    {
      code: 'RATE_LIMIT_EXCEEDED',
    },
  );
  await assert.rejects(fixture({ transition: 'revoked' }).bootstrap(), {
    code: 'AUTHENTICATION_REQUIRED',
  });
});

test('startup metadata saves two requests on matched loopback HTTP paths', async (t) => {
  const delay = 2;
  const sampleCount = 8;
  async function measure(candidate) {
    const f = fixture();
    const server = new FoundationAdapter().getInstance();
    try {
      for (const [method, path, handler] of [
        [
          'POST',
          'startup/v1',
          (request, reply) =>
            f.controller.startupContext(request.body, request, reply),
        ],
        [
          'POST',
          'session/restore',
          (request, reply) => f.controller.restore(request, reply),
        ],
        [
          'GET',
          'member/location',
          (request, reply) => f.controller.memberLocation(request, reply),
        ],
        [
          'GET',
          'discovery/capabilities',
          (request, reply) =>
            f.controller.discoveryCapabilities(request, reply),
        ],
      ]) {
        server.route({
          method,
          url: '/auth/' + path,
          async handler(request, reply) {
            await wait(delay);
            return handler(request, reply);
          },
        });
      }
      const origin = await server.listen({ port: 0, host: '127.0.0.1' });
      const request = async (path, method, body) => {
        const response = await globalThis.fetch(origin + '/auth/' + path, {
          method,
          headers: {
            authorization: 'Bearer ' + f.access,
            ...(body && { 'content-type': 'application/json' }),
          },
          ...(body && { body: JSON.stringify(body) }),
        });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return (await response.arrayBuffer()).byteLength;
      };
      const launch = async () =>
        candidate
          ? await request('startup/v1', 'POST', {
              locationPermission: 'approximate',
            })
          : (await request('session/restore', 'POST')) +
            (await request('member/location', 'GET')) +
            (await request('discovery/capabilities', 'GET'));
      await launch();
      const startCalls = f.calls.length;
      const startTransactions = f.transactions;
      const startCpu = process.cpuUsage();
      const startHeap = process.memoryUsage().heapUsed;
      const samples = [];
      for (let i = 0; i < sampleCount; i++) {
        const started = performance.now();
        const bytes = await launch();
        samples.push({ ms: +(performance.now() - started).toFixed(2), bytes });
      }
      return {
        samples,
        protectedCalls: (f.calls.length - startCalls) / sampleCount,
        transactions: (f.transactions - startTransactions) / sampleCount,
        cpuUs: process.cpuUsage(startCpu),
        heapDeltaBytes: process.memoryUsage().heapUsed - startHeap,
      };
    } finally {
      await server.close();
    }
  }
  const baseline = await measure(false);
  const candidate = await measure(true);
  assert.equal(baseline.protectedCalls, 7);
  assert.equal(candidate.protectedCalls, 5);
  assert.equal(baseline.transactions, 4);
  assert.equal(candidate.transactions, 2);
  t.diagnostic(
    JSON.stringify({
      fixture: 'synthetic loopback with 2 ms injected per request',
      sampleCount,
      baseline,
      candidate,
    }),
  );
});

const startupStages = [
  'read_sessions',
  'password_account_routing',
  'member_location_command',
  'discovery_capabilities',
  'read_sessions',
];

async function listenForStartup(fixtureState, deadlineMs = 7000) {
  const config = readApiConfiguration({
    APP_ENV: 'local',
    APP_NAME: 'iBeseech',
    PORT: '3000',
    HTTP_RECEIPT_TIMEOUT_MS: deadlineMs === 7000 ? '5000' : '500',
    HTTP_HANDLER_TIMEOUT_MS: String(deadlineMs),
  });
  const adapter = new FoundationAdapter(undefined, true, config.httpResources);
  const module = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [{ provide: AUTHENTICATION, useValue: fixtureState.options }],
  }).compile();
  const app = module.createNestApplication(adapter, {
    logger: false,
    rawBody: true,
  });
  app.useGlobalFilters(new HttpErrorFilter());
  const closed = Promise.withResolvers();
  const completions = [];
  const http = adapter.getInstance();
  http.addHook('onRequest', (request, reply, done) => {
    if (request.url === '/auth/startup/v1')
      reply.raw.once('close', closed.resolve);
    done();
  });
  http.addHook('onResponse', (request, reply, done) => {
    completions.push({ url: request.url, status: reply.statusCode });
    done();
  });
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  return { app, origin, closed, completions };
}

function sendRequest(origin, token, method, path, body, options = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const request = httpRequest(origin + '/auth/' + path, {
      method,
      signal: options.signal,
      agent: options.agent,
      headers: {
        authorization: 'Bearer ' + token,
        ...(options.host && { host: options.host }),
        ...(payload && {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
        }),
      },
    });
    request.once('error', reject);
    request.once('response', (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.once('error', reject);
      response.once('end', () => {
        try {
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
          });
        } catch (error) {
          reject(error);
        }
      });
    });
    request.end(payload);
  });
}

const sendStartup = (origin, token, options) =>
  sendRequest(
    origin,
    token,
    'POST',
    'startup/v1',
    { locationPermission: 'approximate' },
    options,
  );

test('Nest startup admits complete bodies on both approved Development hosts and keeps legacy contracts', async (t) => {
  const f = fixture({ sharedDevelopmentBudget: true });
  const { app, origin } = await listenForStartup(f);
  t.after(() => app.close());
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  for (const host of [
    'api-dev.ibeseech.com',
    'ibeseech-api-dev.onrender.com',
  ]) {
    const options = { host, agent };
    const current = await sendStartup(origin, f.access, options);
    assert.equal(current.status, 200);
    assert.equal(current.headers['cache-control'], 'no-store');
    assert.equal(current.headers['x-robots-tag'], 'noindex, nofollow');
    assert.ok(current.headers['x-request-id']);
    const restore = await sendRequest(
      origin,
      f.access,
      'POST',
      'session/restore',
      undefined,
      options,
    );
    const location = await sendRequest(
      origin,
      f.access,
      'GET',
      'member/location',
      undefined,
      options,
    );
    const discovery = await sendRequest(
      origin,
      f.access,
      'GET',
      'discovery/capabilities',
      undefined,
      options,
    );
    assert.deepEqual(
      [restore.status, location.status, discovery.status],
      [200, 200, 200],
    );
    assert.deepEqual(current.body.session, restore.body);
    assert.deepEqual(current.body.location, location.body);
    assert.deepEqual(current.body.capabilities, discovery.body);
  }
  assert.equal(
    f.allowances.filter((scope) => scope === 'restore:development-shared')
      .length,
    4,
  );
});

for (const [stage, name] of [
  [1, 'initial session read'],
  [2, 'account routing'],
  [3, 'location'],
  [4, 'capabilities'],
  [5, 'final session verification'],
]) {
  for (const disconnect of [false, true]) {
    test(
      'Nest startup stops after ' +
        (disconnect ? 'disconnect during ' : 'deadline during ') +
        name,
      { timeout: 12000 },
      async (t) => {
        const entered = Promise.withResolvers();
        const release = Promise.withResolvers();
        const f = fixture({
          async beforeRead(index) {
            if (index !== stage) return;
            entered.resolve();
            await release.promise;
          },
        });
        // One stalled operation uses the production-equivalent 7 s deadline.
        const deadlineMs = stage === 5 && !disconnect ? 7000 : 750;
        const { app, origin, closed, completions } = await listenForStartup(
          f,
          deadlineMs,
        );
        const client = new globalThis.AbortController();
        t.after(async () => {
          release.resolve();
          client.abort();
          await app.close();
        });
        const started = performance.now();
        const pending = sendStartup(origin, f.access, {
          signal: client.signal,
        });
        pending.catch(() => {});
        await entered.promise;
        if (disconnect) {
          client.abort();
          await assert.rejects(pending, { name: 'AbortError' });
        } else {
          const response = await pending;
          assert.equal(response.status, 503);
          assert.equal(response.body.code, 'SERVICE_UNAVAILABLE');
          assert.equal(
            response.body.requestId,
            response.headers['x-request-id'],
          );
          assert.equal(Object.hasOwn(response.body, 'location'), false);
          assert.ok(performance.now() - started >= deadlineMs - 25);
        }
        await closed.promise;
        const draining = app.close();
        let drained = false;
        void draining.then(() => {
          drained = true;
        });
        await wait(0);
        assert.equal(drained, false);
        release.resolve();
        await draining;
        assert.deepEqual(f.calls, startupStages.slice(0, stage));
        assert.deepEqual(
          completions,
          disconnect ? [] : [{ url: '/auth/startup/v1', status: 503 }],
        );
      },
    );
  }
}

for (const transition of ['rotated', 'revoked', 'expired']) {
  test(
    'Nest startup withholds context after a session is ' +
      transition +
      ' at the final fence',
    async (t) => {
      const f = fixture({
        beforeRead(index, rotateOrRevoke) {
          if (index === startupStages.length) rotateOrRevoke(transition);
        },
      });
      const { app, origin } = await listenForStartup(f);
      t.after(() => app.close());
      const result = await sendStartup(origin, f.access);
      assert.equal(result.status, 401);
      assert.equal(result.body.code, 'AUTHENTICATION_REQUIRED');
      assert.equal(Object.hasOwn(result.body, 'location'), false);
      assert.equal(Object.hasOwn(result.body, 'capabilities'), false);
      assert.deepEqual(f.calls, startupStages);
    },
  );
}

test('Nest session-only startup still rechecks the session before replying', async (t) => {
  const f = fixture({
    initialRoute: 'legal_required',
    beforeRead(index, transition) {
      if (index === 3) transition('revoked');
    },
  });
  const { app, origin } = await listenForStartup(f);
  t.after(() => app.close());
  const result = await sendStartup(origin, f.access);
  assert.equal(result.status, 401);
  assert.equal(result.body.code, 'AUTHENTICATION_REQUIRED');
  assert.deepEqual(f.calls, [
    'read_sessions',
    'password_account_routing',
    'read_sessions',
  ]);
});

test(
  'concurrent startup holds restore slots until cancelled work settles',
  { timeout: 10000 },
  async (t) => {
    const fourEntered = Promise.withResolvers();
    const release = Promise.withResolvers();
    let entered = 0;
    const f = fixture({
      async beforeRead() {
        if (++entered === 4) fourEntered.resolve();
        await release.promise;
      },
    });
    const { app, origin, closed } = await listenForStartup(f);
    const client = new globalThis.AbortController();
    t.after(async () => {
      release.resolve();
      client.abort();
      await app.close();
    });
    const cancelled = sendStartup(origin, f.access, { signal: client.signal });
    cancelled.catch(() => {});
    const remaining = Promise.all(
      Array.from({ length: 3 }, () => sendStartup(origin, f.access)),
    );
    remaining.catch(() => {});
    await fourEntered.promise;
    client.abort();
    await assert.rejects(cancelled, { name: 'AbortError' });
    await closed.promise;
    const occupied = await sendStartup(origin, f.access);
    assert.equal(occupied.status, 429);
    assert.equal(f.calls.length, 4);
    release.resolve();
    assert.deepEqual(
      (await remaining).map(({ status }) => status),
      [200, 200, 200],
    );
    assert.equal((await sendStartup(origin, f.access)).status, 200);
  },
);
