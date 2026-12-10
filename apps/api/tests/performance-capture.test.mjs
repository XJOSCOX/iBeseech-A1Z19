import assert from 'node:assert/strict';
import { request } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { readPerformanceCapture } from '@ibeseech/configuration/server';
import { measurePerformance, startPerformanceStage } from '@ibeseech/database';
import { safeAuthError } from '../dist/auth/member-session-service.js';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { BackendPerformanceCapture } from '../dist/common/logging/performance-capture.js';
import { createRequestId } from '../dist/common/request-correlation.js';

const build = '1-dev-abcdef012345';
const route = '/auth/discovery/query';
const expiryAt = (now, seconds) =>
  new Date(now + seconds * 1000).toISOString().replace('.000Z', 'Z');
const config = (now, seconds = 60) => ({
  APP_ENV: 'development',
  PERFORMANCE_CAPTURE_ENABLED: 'true',
  PERFORMANCE_CAPTURE_EXPIRES_AT: expiryAt(now, seconds),
  PERFORMANCE_CAPTURE_ANDROID_BUILD: build,
});

function fixture(t, duration = 60000) {
  const events = [];
  const logger = new BackendLogger(undefined, (line) =>
    events.push(JSON.parse(line)),
  );
  const capture = new BackendPerformanceCapture(
    { expiresAt: Date.now() + duration, androidBuild: build },
    { version: 1, build: 22, gitRevision: 'a'.repeat(40) },
    logger,
  );
  t.after(() => capture.close());
  return { capture, events };
}

test('capture arms only in Development with a pinned Android build and nearby UTC expiry', () => {
  const now = Date.UTC(2026, 11, 10);
  const input = config(now);
  assert.deepEqual(readPerformanceCapture(input, now), {
    expiresAt: now + 60000,
    androidBuild: build,
  });
  for (const [changes, time] of [
    [{ APP_ENV: 'local' }, now],
    [{ APP_ENV: 'production' }, now],
    [{ PERFORMANCE_CAPTURE_ENABLED: 'false' }, now],
    [{ PERFORMANCE_CAPTURE_ANDROID_BUILD: 'member@example.invalid' }, now],
    [{ PERFORMANCE_CAPTURE_EXPIRES_AT: undefined }, now],
    [config(now, 901), now],
    [input, now + 60000],
  ])
    assert.equal(
      readPerformanceCapture({ ...input, ...changes }, time),
      undefined,
    );
});

test('bounds active samples and stage memory, omits late stages, and reports dropped samples at expiry', async (t) => {
  const { capture, events } = fixture(t, 80);
  const finish = [];
  const id = createRequestId();
  let late;
  for (let n = 0; n < 9; n++) {
    capture.run(
      route,
      id,
      build,
      (complete) => finish.push(complete),
      () => {
        if (n === 0) {
          for (let stage = 0; stage < 36; stage++)
            startPerformanceStage('pool_acquire')?.();
          assert.equal(typeof startPerformanceStage('dependency'), 'function');
        } else if (n === 1) late = startPerformanceStage('transaction_start');
        else if (n === 8)
          assert.equal(startPerformanceStage('protected_sql'), undefined);
      },
    );
  }
  assert.equal(finish.length, 8);
  finish[0]('complete', 200);
  finish[1]('interrupted');
  late?.(new Error('private detail after response'));
  assert.equal(events[0].stages.length, 36);
  assert.equal(events[1].stages[0].durationMs, undefined);
  await wait(100);
  assert.equal(events[2].event, 'performance.capture.finished');
  assert.equal(events[2].dropped, 7);
  assert.equal(events[2].truncatedStages, 1);
  finish[2]('complete', 200);
  assert.equal(events.length, 3);
});

test('captures a real response and preserves public errors, request ID custody and sensitive-value redaction', async (t) => {
  const { capture, events } = fixture(t);
  const adapter = new FoundationAdapter(
    undefined,
    false,
    undefined,
    undefined,
    capture,
  );
  t.after(() => adapter.close());
  const fastify = adapter.getInstance();
  const unsafe = 'private-marker-0966';
  fastify.post(route, async () => {
    try {
      await measurePerformance('protected_sql', () =>
        Promise.reject(
          Object.assign(new Error('Raw database message ' + unsafe), {
            code: 'P2010',
            meta: { code: '55P03', detail: unsafe },
            accountId: unsafe,
          }),
        ),
      );
    } catch (error) {
      throw safeAuthError(error);
    }
  });
  const origin = await fastify.listen({ host: '127.0.0.1', port: 0 });
  const response = await globalThis.fetch(origin + route, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + unsafe,
      'x-request-id': unsafe,
      'x-ibeseech-android-build': unsafe,
    },
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, 'DEPENDENCY_UNAVAILABLE');
  const sample = events[0];
  assert.equal(sample.requestId, response.headers.get('x-request-id'));
  assert.notEqual(sample.requestId, unsafe);
  assert.equal(sample.androidBuild, 'unverified');
  assert.equal(sample.backendRevision, 'a'.repeat(40));
  assert.equal(sample.outcome, 'complete');
  assert.deepEqual(
    sample.stages.map(({ failure }) => failure),
    [
      { category: 'postgres', postgres: '55P03', prisma: 'P2010' },
      { category: 'postgres', postgres: '55P03', prisma: 'P2010' },
    ],
  );
  assert(!JSON.stringify(events).includes(unsafe));
});

test('ends a disconnected request once and discards its late dependency result', async (t) => {
  const { capture, events } = fixture(t);
  const adapter = new FoundationAdapter(
    undefined,
    false,
    undefined,
    undefined,
    capture,
  );
  t.after(() => adapter.close());
  const fastify = adapter.getInstance();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  fastify.post(route, async () => {
    await measurePerformance('authentication', async () => {
      entered.resolve();
      await release.promise;
    });
    return {};
  });
  const origin = await fastify.listen({ host: '127.0.0.1', port: 0 });
  const req = request(origin + route, {
    method: 'POST',
    headers: { 'x-ibeseech-android-build': build },
  });
  req.on('error', () => undefined);
  req.end();
  try {
    await entered.promise;
    req.destroy();
    for (let attempt = 0; events.length === 0 && attempt < 20; attempt++)
      await wait(10);
    assert.equal(events.length, 1);
    assert.equal(events[0].outcome, 'interrupted');
    assert.equal(events[0].androidBuild, build);
    assert.equal(events[0].stages[0].durationMs, undefined);
  } finally {
    release.resolve();
  }
  await wait(20);
  assert.equal(events.length, 1);
});
