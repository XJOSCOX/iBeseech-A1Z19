import 'reflect-metadata';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { mock } from 'node:test';
import { createApiApplication } from '../../../apps/api/dist/bootstrap.js';
import { readApiConfiguration } from '../../../apps/api/dist/config/api-configuration.js';
import { DeviceLocationRetention } from '../../../apps/api/dist/auth/onboarding-drafts.js';

import { ProfileMedia } from '../../../apps/api/dist/media/profile-media.js';

const directory = resolve(process.argv[2] ?? '.tmp/p82-r11');
mkdirSync(directory, { recursive: true });
const result = {
  environment:
    'Windows, Nest/Fastify inject, local deterministic database connector, outbound TCP denied',
};
let attempts = 0;
mock.timers.enable({ apis: ['setInterval'] });
try {
  const retention = new DeviceLocationRetention(() => ({
    async $executeRaw() {
      attempts++;
      if (attempts === 1) throw new Error('synthetic cleanup failure');
    },
  }));
  mock.timers.tick(60_000);
  await new Promise((done) => setImmediate(done));
  assert.equal(attempts, 1);
  mock.timers.tick(60_000);
  await new Promise((done) => setImmediate(done));
  assert.equal(attempts, 2);
  await retention.onApplicationShutdown();
  mock.timers.tick(60_000);
  assert.equal(attempts, 2);
  result.retentionFailure = {
    rejectedFirstCall: true,
    retriedNextTick: true,
    stoppedOnShutdown: true,
    typedFailureSignal: false,
  };

  let deleteStarted = false;
  let deleteFinished = false;
  let release;
  const pendingDelete = new Promise((resolve) => {
    release = resolve;
  });
  const media = new ProfileMedia(
    () => ({
      async $queryRaw(parts) {
        if (parts.join('').includes('NULL,NULL,true')) {
          return [
            {
              result: {
                originals: [
                  {
                    account_id: 'synthetic-account',
                    id: 'synthetic-media',
                    original_mime: 'image/jpeg',
                  },
                ],
                derivatives: [],
              },
            },
          ];
        }
        return [{ result: {} }];
      },
    }),
    {
      async delete() {
        deleteStarted = true;
        await pendingDelete;
        deleteFinished = true;
      },
    },
  );
  mock.timers.tick(60_000);
  await new Promise((done) => setImmediate(done));
  assert(deleteStarted);
  try {
    await media.onApplicationShutdown();
    assert.equal(deleteFinished, false);
    result.mediaShutdown = {
      cleanupStarted: true,
      shutdownReturnedDuringDeletion: true,
    };
  } finally {
    release();
    await new Promise((done) => setImmediate(done));
  }
  assert(deleteFinished);
} finally {
  mock.timers.reset();
}

const outbound = mock.method(Socket.prototype, 'connect', () => {
  throw new Error('Outbound TCP is forbidden in this audit fixture.');
});
try {
  const configuration = readApiConfiguration({
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3000',
    LOG_LEVEL: 'error',
  });
  const samples = [];
  for (let iteration = 0; iteration < 5; iteration++) {
    const start = performance.now();
    const cpu = process.cpuUsage();
    const memoryBefore = process.memoryUsage().rss;
    let databaseCalls = 0;
    let closed = 0;
    const app = await createApiApplication(configuration, async () => ({
      client: {
        async $queryRaw() {
          databaseCalls++;
          return [{ ready: 1 }];
        },
      },
      async close() {
        closed++;
      },
    }));
    const initialized = performance.now();
    const fastify = app.getHttpAdapter().getInstance();
    assert.equal(app.getHttpServer().listening, false);
    try {
      const ready = await fastify.inject({
        method: 'GET',
        url: '/health/ready',
      });
      const firstReady = performance.now();
      assert.equal(ready.statusCode, 200);
      const burst = await Promise.all(
        Array.from({ length: 4 }, () =>
          fastify.inject({ method: 'GET', url: '/health/ready' }),
        ),
      );
      assert(burst.every((response) => response.statusCode === 200));
      const readinessCompleted = performance.now();
      const protectedRoutes = await Promise.all(
        [
          '/auth/member/location',
          '/auth/member/location/export',
          '/internal/staff/v1',
        ].map((url) =>
          fastify.inject({
            method: url.includes('/internal') ? 'POST' : 'GET',
            url,
          }),
        ),
      );
      // Local module without the authentication dependency may deny as unavailable.
      assert(
        protectedRoutes.every((response) =>
          [401, 404, 503].includes(response.statusCode),
        ),
      );
      samples.push({
        startupMs: initialized - start,
        firstReadinessMs: firstReady - initialized,
        cachedReadinessBurstMs: readinessCompleted - firstReady,
        databaseCalls,
        responseBytes: Buffer.byteLength(ready.body),
        cpuMicroseconds: process.cpuUsage(cpu),
        rssDeltaBytes: process.memoryUsage().rss - memoryBefore,
        unsignedOrUnavailableRouteStatuses: protectedRoutes.map(
          (response) => response.statusCode,
        ),
      });
    } finally {
      await app.close();
    }
    assert.equal(closed, 1);
  }
  result.samples = samples;
  result.outboundConnections = outbound.mock.callCount();
  assert.equal(result.outboundConnections, 0);
} finally {
  outbound.mock.restore();
}
writeFileSync(
  resolve(directory, 'api-diagnostics.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify(result));
