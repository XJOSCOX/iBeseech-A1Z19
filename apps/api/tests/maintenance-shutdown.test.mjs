import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { PassThrough } from 'node:stream';
import {
  DeviceLocationRetention,
  DEVICE_LOCATION_RETENTION,
} from '../dist/auth/onboarding-drafts.js';
import {
  closeApiApplication,
  createApiApplication,
} from '../dist/bootstrap.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import { ProfileMedia, PROFILE_MEDIA } from '../dist/media/profile-media.js';
import { S3MediaStorage } from '../dist/media/s3-media-storage.js';

const interval = 60_000;
const turn = () => new Promise((resolve) => globalThis.setImmediate(resolve));
const configuration = readApiConfiguration({
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3000',
  LOG_LEVEL: 'info',
});
const privateError = new Error(
  'private asset key, bearer token and precise coordinates',
);
const asset = {
  id: 'original-fixture',
  account_id: 'account-fixture',
  kind: 'photo',
  member_storage: true,
};
const jobs = (originals = [asset], derivatives = []) => [
  { result: { originals, derivatives } },
];
const owner = {
  accountId: 'account-fixture',
  id: 'session-fixture',
  accessDigest: 'digest-fixture',
  environment: 'local',
};
const logsFor = () => {
  const logs = [];
  return {
    logs,
    logger: new BackendLogger(configuration, (line) => logs.push(line)),
  };
};
const events = (logs) => logs.map((line) => JSON.parse(line).event);

test('location failures emit one redacted transition per incident and skip overlapping ticks', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { logs, logger } = logsFor();
  let calls = 0;
  const pending = Promise.withResolvers();
  const worker = new DeviceLocationRetention(
    () => ({
      async $executeRaw() {
        calls++;
        if (calls === 1) return pending.promise;
        if (calls === 2 || calls === 3) throw privateError;
      },
    }),
    logger,
  );
  t.after(() => worker.beforeApplicationShutdown());
  t.mock.timers.tick(interval);
  await turn();
  t.mock.timers.tick(interval * 2);
  await turn();
  assert.equal(calls, 1);
  pending.reject(privateError);
  await turn();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(interval);
    await turn();
  }
  assert.equal(calls, 4);
  assert.deepEqual(events(logs), [
    'location.cleanup.failed',
    'location.cleanup.recovered',
  ]);
  assert(!logs.join('').includes(privateError.message));
  await worker.beforeApplicationShutdown();
  t.mock.timers.tick(interval);
  await turn();
  assert.equal(calls, 4);
});

test('media provider timeout and failed DB acknowledgement leave the same keys eligible for safe retry', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { logs, logger } = logsFor();
  const keys = [];
  const acks = [];
  let originalCleaned = false;
  let derivativeCleaned = false;
  const derivative = { ...asset, id: 'derivative-fixture' };
  const media = new ProfileMedia(
    () => ({
      async $queryRaw(parts, ...args) {
        assert.match(parts.join(''), /profile_media_storage_cleanup/);
        if (!args.length)
          return jobs(
            originalCleaned ? [] : [asset],
            derivativeCleaned ? [] : [derivative],
          );
        acks.push(args);
        if (args[1]) {
          if (acks.filter(([, id]) => id).length === 1) throw privateError;
          derivativeCleaned = true;
        } else {
          originalCleaned = true;
        }
        return jobs();
      },
    }),
    {
      async delete(path, signal) {
        assert(!signal.aborted);
        keys.push(path);
        if (
          path.includes('/quarantine/') &&
          keys.filter((key) => key.includes('/quarantine/')).length === 1
        )
          throw new globalThis.DOMException(
            privateError.message,
            'TimeoutError',
          );
      },
    },
    undefined,
    logger,
  );
  t.after(() => media.onApplicationShutdown());
  t.mock.timers.tick(interval);
  await turn();
  assert.deepEqual(acks, [[null, 'derivative-fixture']]);
  assert(!originalCleaned && !derivativeCleaned);
  t.mock.timers.tick(interval);
  await turn();
  assert.deepEqual(acks, [
    [null, 'derivative-fixture'],
    ['original-fixture', null],
    [null, 'derivative-fixture'],
  ]);
  assert.deepEqual(keys.slice(0, 2), keys.slice(2));
  assert(originalCleaned && derivativeCleaned);
  assert.deepEqual(events(logs), [
    'media.cleanup.failed',
    'media.cleanup.recovered',
  ]);
  assert(!logs.join('').includes(privateError.message));
  assert(!logs.join('').includes(asset.account_id));
});

test('shutdown timeout fences an uncooperative media deletion and never acknowledges it late', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { logs, logger } = logsFor();
  const pending = Promise.withResolvers();
  let polls = 0;
  let deletes = 0;
  let acks = 0;
  let closed = 0;
  let signal;
  const media = new ProfileMedia(
    () => ({
      async $queryRaw(_parts, ...args) {
        if (args.length) acks++;
        else polls++;
        return jobs();
      },
    }),
    {
      async delete(_path, cancellation) {
        signal = cancellation;
        deletes++;
        await pending.promise;
      },
      close() {
        closed++;
      },
    },
    undefined,
    logger,
    100,
  );
  t.mock.timers.tick(interval);
  await turn();
  t.mock.timers.tick(interval * 2);
  await turn();
  assert.equal(polls, 1);
  assert.equal(deletes, 1);
  const shutdown = media.onApplicationShutdown();
  await turn();
  assert(signal.aborted);
  assert.equal(closed, 0);
  t.mock.timers.tick(100);
  await turn();
  assert.equal(closed, 1);
  assert.deepEqual(events(logs), ['media.maintenance.drain_timed_out']);
  pending.resolve();
  await shutdown;
  assert.equal(acks, 0);
  t.mock.timers.tick(interval);
  await media.onApplicationShutdown();
  assert.equal(closed, 1);
  assert.equal(polls, 1);
});

test('location shutdown is bounded and does not schedule new SQL after a stalled query', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { logs, logger } = logsFor();
  const pending = Promise.withResolvers();
  let calls = 0;
  const worker = new DeviceLocationRetention(
    () => ({
      async $executeRaw() {
        calls++;
        return pending.promise;
      },
    }),
    logger,
    100,
  );
  t.mock.timers.tick(interval);
  await turn();
  const shutdown = worker.beforeApplicationShutdown();
  t.mock.timers.tick(100);
  await shutdown;
  assert.deepEqual(events(logs), ['location.cleanup.drain_timed_out']);
  pending.resolve();
  t.mock.timers.tick(interval);
  await turn();
  assert.equal(calls, 1);
});

for (const timesOut of [false, true]) {
  const phase = timesOut ? 'after disposal begins' : 'before disposal';
  test(`Nest settles maintenance ${phase}`, { timeout: 8_000 }, (t) =>
    checkNestDrain(t, timesOut),
  );
}

async function checkNestDrain(t, timesOut) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const order = [];
  const { logger, logs } = logsFor();
  const processingStarted = Promise.withResolvers();
  const discovery = Promise.withResolvers();
  let discoveryQueries = 0;
  const lateTeardownStarted = Promise.withResolvers();
  const finishLateTeardown = Promise.withResolvers();
  const lateStream = new PassThrough({
    destroy(error, done) {
      lateTeardownStarted.resolve();
      void finishLateTeardown.promise.then(() => done(error));
    },
  });
  let complete = false;
  let writes = 0;
  let acks = 0;
  let releases = 0;
  const location = Promise.withResolvers();
  const deletion = Promise.withResolvers();
  const processing = Promise.withResolvers();
  const release = Promise.withResolvers();
  let deletionSignal;
  let processingSignal;
  t.mock.method(S3MediaStorage.prototype, 'delete', async (_path, signal) => {
    deletionSignal = signal;
    await deletion.promise;
    order.push('delete-settled');
  });
  t.mock.method(
    S3MediaStorage.prototype,
    'fetchOriginal',
    async (_path, _bytes, signal) => {
      processingSignal = signal;
      processingStarted.resolve();
      return processing.promise;
    },
  );
  t.mock.method(S3MediaStorage.prototype, 'writeDerivative', async () => {
    writes++;
  });
  t.mock.method(S3MediaStorage.prototype, 'close', () => {
    order.push('storage-disposed');
  });
  const app = await createApiApplication(
    readApiConfiguration({
      APP_NAME: 'iBeseech',
      APP_ENV: 'local',
      PORT: '3000',
      LOG_LEVEL: 'info',
      HTTP_RECEIPT_TIMEOUT_MS: '500',
      HTTP_HANDLER_TIMEOUT_MS: '750',
    }),
    async () => ({
      client: {
        async $executeRaw() {
          await location.promise;
          order.push('location-settled');
        },
        async $queryRaw(parts, ...args) {
          if (parts[0].includes('discovery_retention_sweep')) {
            discoveryQueries++;
            if (timesOut) return discovery.promise;
            return [
              {
                outcome: 'ok',
                oldest_eligible_age_seconds: null,
                batch_saturated: false,
              },
            ];
          }
          if (parts[0].includes('auth_credential_attempt_sweep'))
            return [
              {
                outcome: 'ok',
                oldest_eligible_age_seconds: null,
                batch_saturated: false,
              },
            ];
          if (parts[0].includes('profile_media_storage_cleanup')) {
            if (args.length) acks++;
            return jobs();
          }
          if (args[4] === 'claim')
            return [
              {
                result: {
                  outcome: 'ok',
                  policy: {},
                  selected: {
                    ...asset,
                    state: 'processing',
                    attempt_id: 'attempt-fixture',
                    declared_bytes: 64,
                    kind: 'photo',
                  },
                },
              },
            ];
          assert.equal(args[4], 'release');
          releases++;
          await release.promise;
          order.push('processing-settled');
          return [{ result: { outcome: 'ok' } }];
        },
      },
      async close() {
        order.push('database-disposed');
      },
    }),
    logger,
    undefined,
    {
      APP_NAME: 'iBeseech',
      APP_ENV: 'local',
      PORT: '3000',
      LOG_LEVEL: 'info',
      PROFILE_MEDIA_STORAGE: 'local',
      PROFILE_MEDIA_S3_ENDPOINT: 'http://127.0.0.1:9000',
      PROFILE_MEDIA_S3_REGION: 'us-east-1',
      PROFILE_MEDIA_S3_BUCKET: 'fixture-media',
      PROFILE_MEDIA_S3_ACCESS_KEY_ID: 'fixture_access_only',
      PROFILE_MEDIA_S3_SECRET_ACCESS_KEY: 'fixture_secret_only_123456789',
    },
  );
  assert(app.get(DEVICE_LOCATION_RETENTION));
  const media = app.get(PROFILE_MEDIA);
  assert(media);
  const fastify = app.getHttpAdapter().getInstance();
  let closing;
  try {
    await media.access(owner, {
      action: 'finalize',
      id: asset.id,
      parameters: {},
    });
    t.mock.timers.tick(interval);
    await turn();
    await processingStarted.promise;
    assert(deletionSignal && processingSignal);
    closing = closeApiApplication(app).then(() => {
      complete = true;
    });
    await turn();
    assert(deletionSignal.aborted && processingSignal.aborted);
    assert.equal(
      (await fastify.inject({ method: 'GET', url: '/health/ready' }))
        .statusCode,
      503,
    );
    await assert.rejects(
      media.access(owner, {
        action: 'finalize',
        id: asset.id,
        parameters: {},
      }),
      { code: 'SERVICE_UNAVAILABLE' },
    );
    if (timesOut) {
      t.mock.timers.tick(750);
      await turn();
      assert.equal(complete, false);
      assert.deepEqual(order.slice().sort(), [
        'database-disposed',
        'storage-disposed',
      ]);
      assert(events(logs).includes('location.cleanup.drain_timed_out'));
      assert(events(logs).includes('media.maintenance.drain_timed_out'));
      location.reject(privateError);
      deletion.reject(privateError);
      await turn();
      assert.equal(complete, false);
      processing.resolve(lateStream);
      await lateTeardownStarted.promise;
      assert.equal(complete, false);
      finishLateTeardown.resolve();
      await turn();
      assert.equal(complete, false);
      discovery.reject(privateError);
      await closing;
      assert.equal(discoveryQueries, 1);
      assert(events(logs).includes('operational.retention.drain_timed_out'));
      assert(lateStream.destroyed);
      assert.equal(writes, 0);
      assert.equal(acks, 0);
      assert.equal(releases, 0);
      assert(!events(logs).includes('location.cleanup.failed'));
      assert(!logs.join('').includes(privateError.message));
      return;
    }
    deletion.resolve();
    processing.reject(privateError);
    location.resolve();
    await turn();
    assert.deepEqual(order, ['delete-settled', 'location-settled']);
    release.resolve();
    await closing;
    assert.equal(order[2], 'processing-settled');
    assert.deepEqual(order.slice(3).sort(), [
      'database-disposed',
      'storage-disposed',
    ]);
  } finally {
    deletion.resolve();
    processing.resolve(null);
    location.resolve();
    release.resolve();
    finishLateTeardown.resolve();
    discovery.resolve([]);
    lateStream.destroy();
    await (closing ?? closeApiApplication(app));
  }
}

test('adapter drains an admitted handler even after its client disconnects', async () => {
  const adapter = new FoundationAdapter();
  const fastify = adapter.getInstance();
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const disconnected = new globalThis.AbortController();
  let closed = false;
  let closing;
  fastify.get('/audit-pending', async () => {
    started.resolve();
    await finish.promise;
    return { ok: true };
  });
  try {
    const origin = await fastify.listen({ port: 0, host: '127.0.0.1' });
    const request = globalThis.fetch(origin + '/audit-pending', {
      signal: disconnected.signal,
    });
    void request.catch(() => undefined);
    await started.promise;
    disconnected.abort();
    await assert.rejects(request, { name: 'AbortError' });
    adapter.beginShutdown();
    closing = adapter.close().then(() => {
      closed = true;
    });
    await turn();
    assert.equal(closed, false);
  } finally {
    finish.resolve();
    await (closing ?? adapter.close());
  }
  assert.equal(closed, true);
});
