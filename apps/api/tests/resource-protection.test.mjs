import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from 'node:net';
import test from 'node:test';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { createRequestBudget } from '../dist/common/request-budget.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';

const env = { APP_ENV: 'local', APP_NAME: 'iBeseech', PORT: '3000' };
const limits = (overrides) =>
  readApiConfiguration({ ...env, ...overrides }).httpResources;

function server(t, overrides) {
  const app = new FoundationAdapter(
    undefined,
    true,
    limits(overrides),
  ).getInstance();
  t.after(() => app.close());
  app.get('/health/ready', () => ({ status: 'ready' }));
  app.get('/health', () => ({ status: 'alive' }));
  app.post('/fixture', () => ({ status: 'accepted' }));
  return app;
}

function assertError(response, status, code) {
  assert.equal(response.statusCode, status);
  assert.equal(response.json().code, code);
  assert.match(response.json().requestId, /^[0-9a-f-]{36}$/);
  assert.equal(response.headers['x-request-id'], response.json().requestId);
  assert.equal(response.headers['x-robots-tag'], 'noindex, nofollow');
}

test('limits are validated, immutable and do not echo invalid input', () => {
  assert.equal(limits().HTTP_MAX_BODY_BYTES, 16_384);
  assert(Object.isFrozen(limits()));
  assert.equal(limits({ HTTP_MAX_BODY_BYTES: '256' }).HTTP_MAX_BODY_BYTES, 256);
  for (const overrides of [
    { HTTP_MAX_BODY_BYTES: '255' },
    { HTTP_MAX_BODY_BYTES: '65537' },
    { HTTP_MAX_URL_BYTES: '1e3' },
    { HTTP_MAX_URL_BYTES: 'fixture-private' },
    { HTTP_RECEIPT_TIMEOUT_MS: '7000' },
    { HTTP_HANDLER_TIMEOUT_MS: '12000' },
    { HTTP_GENERAL_REQUESTS_PER_WINDOW: '0' },
    { HTTP_READINESS_CONCURRENCY: '33' },
  ]) {
    assert.throws(() => limits(overrides), {
      message: 'API application configuration is invalid.',
    });
  }
});

test('rejects oversized whole URLs and bodies with safe correlated error envelopes', async (t) => {
  const app = server(t, {
    HTTP_MAX_URL_BYTES: '256',
    HTTP_MAX_BODY_BYTES: '256',
  });
  const privateMarker = 'untrusted-fixture';
  const url = '/missing?q=' + privateMarker.repeat(30);
  const uri = await app.inject({
    url,
    headers: { 'x-request-id': privateMarker },
  });
  assertError(uri, 414, 'URI_TOO_LONG');
  assert(!uri.body.includes(privateMarker));
  const body = await app.inject({
    method: 'POST',
    url: '/fixture',
    payload: { value: privateMarker.repeat(30) },
  });
  assertError(body, 413, 'PAYLOAD_TOO_LARGE');
  assert(!body.body.includes(privateMarker));
  assert.equal((await app.inject('/health')).statusCode, 200);
});

test('separate process quotas cap readiness too and ignore spoofed forwarding headers', async (t) => {
  const app = server(t, {
    HTTP_GENERAL_REQUESTS_PER_WINDOW: '10',
    HTTP_READINESS_REQUESTS_PER_WINDOW: '5',
  });
  for (let index = 0; index < 10; index++) {
    assert.equal((await app.inject('/health')).statusCode, 200);
  }
  const denied = await app.inject({
    url: '/health',
    headers: {
      'x-forwarded-for': '203.0.113.9',
      forwarded: 'for=203.0.113.8',
      'x-real-ip': '203.0.113.7',
    },
  });
  assertError(denied, 429, 'RATE_LIMIT_EXCEEDED');
  assert.equal(+denied.headers['retry-after'], denied.json().retryAfterSeconds);
  assert(
    denied.json().retryAfterSeconds >= 1 &&
      denied.json().retryAfterSeconds <= 10,
  );
  assertError(
    await app.inject('/health/ready?alternate=true'),
    429,
    'RATE_LIMIT_EXCEEDED',
  );
  for (let index = 0; index < 5; index++) {
    assert.equal((await app.inject('/health/ready')).statusCode, 200);
  }
  assertError(await app.inject('/health/ready'), 429, 'RATE_LIMIT_EXCEEDED');
});

test('two fixed buckets recover without storing request keys or resetting active counts', () => {
  let clock = 0;
  const admit = createRequestBudget(
    limits({
      HTTP_GENERAL_REQUESTS_PER_WINDOW: '10',
      HTTP_GENERAL_CONCURRENCY: '2',
    }),
    () => clock,
  );
  const first = admit(false);
  const second = admit(false);
  assert.equal(admit(false).retryAfterSeconds, 1);
  clock = 10_000;
  assert.equal(admit(false).retryAfterSeconds, 1);
  first.release();
  for (let index = 0; index < 10; index++) admit(false).release();
  assert.equal(admit(false).retryAfterSeconds, 10);
  assert.equal(typeof admit(true).release, 'function');
  second.release();
  clock = 20_000;
  assert.equal(typeof admit(false).release, 'function');
});

test('handler deadline sends safe 503, signals cancellation and frees concurrent admission', async (t) => {
  const app = server(t, {
    HTTP_RECEIPT_TIMEOUT_MS: '500',
    HTTP_HANDLER_TIMEOUT_MS: '700',
    HTTP_CONNECTION_TIMEOUT_MS: '1500',
    HTTP_GENERAL_CONCURRENCY: '2',
  });
  let entered = 0;
  let cancelled = 0;
  const twoActive = Promise.withResolvers();
  app.get('/work', async (request) => {
    if (++entered === 2) twoActive.resolve();
    await once(request.signal, 'abort');
    cancelled++;
    return { status: 'finished' };
  });
  const responses = [
    app.inject('/work').then((r) => r),
    app.inject('/work').then((r) => r),
  ];
  await twoActive.promise;
  assertError(await app.inject('/health'), 429, 'RATE_LIMIT_EXCEEDED');
  for (const response of await Promise.all(responses))
    assertError(response, 503, 'SERVICE_UNAVAILABLE');
  assert.equal(cancelled, 2);
  assert.equal((await app.inject('/health')).statusCode, 200);
});

test('native receipt deadline closes an incomplete loopback request and frees the socket', async (t) => {
  const app = server(t, {
    HTTP_RECEIPT_TIMEOUT_MS: '500',
    HTTP_HANDLER_TIMEOUT_MS: '1600',
    HTTP_CONNECTION_TIMEOUT_MS: '3000',
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const port = app.server.address().port;
  const socket = createConnection({ host: '127.0.0.1', port });
  t.after(() => socket.destroy());
  const closed = once(socket, 'close', {
    signal: globalThis.AbortSignal.timeout(4_000),
  });
  let response = '';
  socket.setEncoding('utf8').on('data', (data) => {
    response += data;
  });
  await once(socket, 'connect');
  socket.write(
    'POST /fixture HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 12\r\n\r\n{',
  );
  await closed;
  assert.match(response, /^HTTP\/1\.1 408 /);
  assert.equal((await app.inject('/health')).statusCode, 200);
});
