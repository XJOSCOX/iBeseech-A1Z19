import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { AuthController } from '../dist/auth/auth-controller.js';
import { AdmissionMemberAuthority } from '../dist/auth/admission-member-authority.js';
import { MemberSessionService } from '../dist/auth/member-session-service.js';
import { OnboardingDrafts } from '../dist/auth/onboarding-drafts.js';
import { PostgresSessionStore } from '../dist/auth/postgres-session-store.js';
import { SessionCredentials } from '../dist/auth/session-credentials.js';
import { DiscoveryService } from '../dist/discovery/discovery-service.js';
import { ApplicationError } from '../dist/common/errors/application-error.js';

function fixture({
  initialRoute = 'member_eligible',
  transition,
  oversized = false,
  metadataFailure,
  holdCapabilities,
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
          await holdCapabilities?.();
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
  const controller = new AuthController({
    policy: { password: true, environment: 'local' },
    limits: { consume: (op, scope) => allowances.push(op + ':' + scope) },
    sessions,
    onboarding: new OnboardingDrafts(() => sql),
    discovery: new DiscoveryService(() => sql, randomBytes(32)),
  });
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
  assert.equal(candidate.transactions, 3);
  assert.equal(baseline.calls.length, 7);
  assert.equal(candidate.calls.length, 6);
  assert.deepEqual(candidate.calls, [
    'read_sessions',
    'password_account_routing',
    'read_sessions',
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
  assert.equal(candidate.protectedCalls, 6);
  assert.equal(baseline.transactions, 4);
  assert.equal(candidate.transactions, 3);
  t.diagnostic(
    JSON.stringify({
      fixture: 'synthetic loopback with 2 ms injected per request',
      sampleCount,
      baseline,
      candidate,
    }),
  );
});

for (const disconnect of [false, true]) {
  test(
    'startup stops before its final read after ' +
      (disconnect ? 'disconnect' : 'response deadline'),
    { timeout: 5000 },
    async () => {
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      const closed = Promise.withResolvers();
      const completed = Promise.withResolvers();
      const fixtureState = fixture({
        async holdCapabilities() {
          entered.resolve();
          await release.promise;
        },
      });
      const configuration = readApiConfiguration({
        APP_ENV: 'local',
        APP_NAME: 'iBeseech',
        PORT: '3000',
      });
      const app = new FoundationAdapter(undefined, false, {
        ...configuration.httpResources,
        HTTP_HANDLER_TIMEOUT_MS: 500,
      }).getInstance();
      app.post('/auth/startup/v1', async (request, reply) => {
        reply.raw.once('close', closed.resolve);
        try {
          return await fixtureState.controller.startupContext(
            request.body,
            request,
            reply,
          );
        } finally {
          completed.resolve();
        }
      });
      const origin = await app.listen({ port: 0, host: '127.0.0.1' });
      const client = new globalThis.AbortController();
      try {
        const response = globalThis.fetch(origin + '/auth/startup/v1', {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + fixtureState.access,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ locationPermission: 'approximate' }),
          signal: client.signal,
        });
        response.catch(() => {});
        await entered.promise;
        if (disconnect) {
          client.abort();
          await assert.rejects(response, { name: 'AbortError' });
        } else {
          const unavailable = await response;
          assert.equal(unavailable.status, 503);
          assert.equal((await unavailable.json()).code, 'SERVICE_UNAVAILABLE');
        }
        await closed.promise;
        release.resolve();
        await completed.promise;
        assert.equal(fixtureState.calls.at(-1), 'discovery_capabilities');
        assert.equal(fixtureState.transactions, 2);
      } finally {
        release.resolve();
        client.abort();
        await app.close();
      }
    },
  );
}
