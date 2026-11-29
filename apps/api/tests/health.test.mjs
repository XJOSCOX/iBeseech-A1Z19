import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';
import { createApiApplication } from '../dist/bootstrap.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import { HealthService } from '../dist/health/health.service.js';

const sentinel = 'synthetic-private-health-fixture';
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

async function fixture(t, runQuery, level = 'info') {
  const configuration = readApiConfiguration({
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3100',
    LOG_LEVEL: level,
  });
  const logs = [];
  const queries = [];
  let opened = 0;
  let closed = 0;
  const logger = new BackendLogger(configuration, (line) => logs.push(line));
  const app = await createApiApplication(
    configuration,
    async () => {
      opened++;
      return {
        client: {
          $queryRaw(text, ...parameters) {
            queries.push({
              text: Array.from(text).join('$parameter'),
              parameters,
            });
            return runQuery();
          },
        },
        async close() {
          closed++;
        },
      };
    },
    logger,
  );
  t.after(async () => {
    await app.close();
    assert.equal(opened, 1);
    assert.equal(closed, 1);
  });
  return {
    health: app.get(HealthService),
    http: app.getHttpAdapter().getInstance(),
    queries,
    logs,
  };
}

function responseId(result) {
  const id = result.headers['x-request-id'];
  assert.match(id, uuid);
  return id;
}

function assertUnavailable(result) {
  assert.equal(result.statusCode, 503);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.deepEqual(result.json(), {
    statusCode: 503,
    code: 'SERVICE_UNAVAILABLE',
    messageKey: 'error.service_unavailable',
    message: 'Service unavailable.',
    requestId: responseId(result),
    retryable: true,
  });
}

test('general health and liveness are minimal, correlated and independent of the database', async (t) => {
  const { http, queries, logs } = await fixture(t, () => {
    throw new Error(sentinel);
  });
  for (const url of ['/health', '/health/live']) {
    const result = await http.inject(url);
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), { status: 'alive' });
    assert.equal(result.headers['cache-control'], 'no-store');
    responseId(result);
  }
  assert.equal(queries.length, 0);
  assert.equal(
    logs.some((line) => JSON.parse(line).event === 'http.request.completed'),
    false,
  );
});

test('concurrent readiness requests share one read-only query and a short cache', async (t) => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { http, queries } = await fixture(t, () => {
    started.resolve();
    return pending.promise;
  });
  const responses = Array.from({ length: 20 }, () =>
    http.inject({
      url: '/health/ready',
      headers: { 'x-request-id': sentinel },
    }),
  );
  // Light-my-request injection is lazy until its then method is invoked.
  const joined = Promise.all(responses);
  await started.promise;
  assert.equal(queries.length, 1);
  pending.resolve([{ ready: 1 }]);
  const ids = new Set();
  for (const result of await joined) {
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), { status: 'ready' });
    assert.equal(result.headers['cache-control'], 'no-store');
    ids.add(responseId(result));
  }
  assert.equal(ids.size, 20);
  assert.equal((await http.inject('/health/ready')).statusCode, 200);
  assert.equal(queries.length, 1);
  assert.match(queries[0].text, /^\s*SELECT \$parameter::integer AS ready\s*$/);
  assert.deepEqual(queries[0].parameters, [1]);
});

test('database failures are redacted, cached briefly and recover without restarting', async (t) => {
  let available = false;
  const { http, queries, logs } = await fixture(t, () => {
    if (!available) throw new Error(sentinel);
    return [{ ready: 1 }];
  });
  const unavailable = await http.inject({
    url: '/health/ready?probe=' + sentinel,
    headers: {
      authorization: 'Bearer ' + sentinel,
      cookie: 'sample=' + sentinel,
    },
  });
  assertUnavailable(unavailable);
  assertUnavailable(await http.inject('/health/ready'));
  assert.equal(queries.length, 1);
  assert.equal((await http.inject('/health/live')).statusCode, 200);
  const record = logs
    .map((line) => JSON.parse(line))
    .find((log) => log.requestId === responseId(unavailable));
  assert.equal(record.level, 'error');
  assert.equal(record.route, '/health/ready');
  assert.equal(record.errorCode, 'SERVICE_UNAVAILABLE');
  assert.ok(logs.every((line) => !line.includes(sentinel)));
  available = true;
  await delay(1_080);
  assert.equal((await http.inject('/health/ready')).statusCode, 200);
  assert.equal(queries.length, 2);
});

test('deadline returns 503 while holding the single probe slot until the query settles', async (t) => {
  const pending = Promise.withResolvers();
  let slow = true;
  const { http, queries } = await fixture(t, () =>
    slow ? pending.promise : [{ ready: 1 }],
  );
  const started = performance.now();
  assertUnavailable(await http.inject('/health/ready'));
  assert.ok(performance.now() - started < 3_000);
  await delay(1_080);
  const repeated = await Promise.all(
    Array.from({ length: 5 }, () => http.inject('/health/ready')),
  );
  repeated.forEach(assertUnavailable);
  assert.equal(queries.length, 1);
  slow = false;
  pending.resolve([{ ready: 1 }]);
  await pending.promise;
  await setImmediate();
  assert.equal((await http.inject('/health/ready')).statusCode, 200);
  assert.equal(queries.length, 2);
});

test('shutdown fails pending and future readiness even if the database later responds', async (t) => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { http, health, queries } = await fixture(t, () => {
    started.resolve();
    return pending.promise;
  });
  const waiting = http.inject('/health/ready').then((result) => result);
  await started.promise;
  health.beginShutdown();
  assertUnavailable(await waiting);
  pending.resolve([{ ready: 1 }]);
  assertUnavailable(await http.inject('/health/ready'));
  assert.equal((await http.inject('/health/live')).statusCode, 200);
  assert.equal(queries.length, 1);
});

test('routine health completions use trace and unknown routes retain the standardized 404', async (t) => {
  const { http, logs } = await fixture(t, () => [{ ready: 1 }], 'trace');
  for (const path of ['/health', '/health/live', '/health/ready']) {
    const result = await http.inject(path + '?' + sentinel);
    const completion = logs
      .map((line) => JSON.parse(line))
      .find((log) => log.requestId === responseId(result));
    assert.equal(completion.level, 'trace');
    assert.equal(completion.route, path);
  }
  const unknown = await http.inject('/health/unknown');
  assert.equal(unknown.statusCode, 404);
  assert.equal(unknown.json().code, 'RESOURCE_NOT_FOUND');
  assert.equal(unknown.json().requestId, responseId(unknown));
  assert.ok(logs.every((line) => !line.includes(sentinel)));
});
