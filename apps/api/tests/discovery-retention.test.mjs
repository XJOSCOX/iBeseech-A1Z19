import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { discoveryRetentionCategories } from '../dist/common/logging/log-events.js';
import { DiscoveryRetention } from '../dist/discovery/discovery-retention.js';

const minute = 60_000;
const healthy = {
  outcome: 'ok',
  oldest_eligible_age_seconds: null,
  batch_saturated: false,
};
const privateError = new Error(
  'synthetic private row, account and credentials',
);

function diagnostics() {
  const records = [];
  const logger = new BackendLogger(undefined, (line) =>
    records.push(JSON.parse(line)),
  );
  return { records, logger };
}

test('Discovery sweeps are serial, isolate failures, and report bounded redacted outcomes', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { records, logger } = diagnostics();
  const calls = [];
  const first = Promise.withResolvers();
  let tick = 1;
  const worker = new DiscoveryRetention(
    () => ({
      async $queryRaw(_sql, category) {
        calls.push(category);
        if (category === 'query_budget') {
          if (tick === 1) return first.promise;
          if (tick === 2) throw privateError;
          if (tick === 3) return [{ outcome: 'busy' }];
        }
        if (category === 'exposure' && tick === 1)
          return [
            {
              ...healthy,
              oldest_eligible_age_seconds: 61,
              batch_saturated: true,
            },
          ];
        return [healthy];
      },
    }),
    logger,
  );
  t.after(() => worker.beforeApplicationShutdown());
  t.mock.timers.tick(minute);
  await setImmediate();
  t.mock.timers.tick(2 * minute);
  assert.deepEqual(calls, ['query_budget']);
  first.reject(privateError);
  await setImmediate();
  assert.deepEqual(calls, discoveryRetentionCategories);
  for (tick = 2; tick <= 4; tick++) {
    t.mock.timers.tick(minute);
    await setImmediate();
  }
  assert.deepEqual(
    records.map(({ event, category }) => [event, category]),
    [
      ['discovery.retention.failed', 'query_budget'],
      ['discovery.retention.backlog', 'exposure'],
      ['discovery.retention.contended', 'query_budget'],
      ['discovery.retention.recovered', 'query_budget'],
    ],
  );
  assert.equal(records[1].oldestEligibleAgeSeconds, 61);
  assert.equal(records[1].batchSaturated, true);
  assert(!JSON.stringify(records).includes(privateError.message));
  assert.equal(calls.length, 4 * discoveryRetentionCategories.length);
});

test('Discovery shutdown fences later categories and owns late failures after the drain expires', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { records, logger } = diagnostics();
  const pending = Promise.withResolvers();
  const calls = [];
  const worker = new DiscoveryRetention(
    () => ({
      async $queryRaw(_sql, category) {
        calls.push(category);
        return pending.promise;
      },
    }),
    logger,
    100,
  );
  t.mock.timers.tick(minute);
  const drained = worker.beforeApplicationShutdown();
  t.mock.timers.tick(100);
  await drained;
  let settled = false;
  const done = worker.waitForPendingMaintenance().then(() => {
    settled = true;
  });
  await setImmediate();
  assert.equal(settled, false);
  pending.reject(privateError);
  await done;
  t.mock.timers.tick(minute);
  assert.deepEqual(calls, ['query_budget']);
  assert.deepEqual(
    records.map(({ event }) => event),
    ['discovery.retention.drain_timed_out'],
  );
});

test('repeated busy sweeps remain visible with bounded redacted counts and reset on progress', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { records, logger } = diagnostics();
  let tick = 1;
  const calls = [];
  const worker = new DiscoveryRetention(
    () => ({
      async $queryRaw(_sql, category) {
        calls.push(category);
        if (category === 'query_budget' && tick !== 9)
          return [{ outcome: 'busy', detail: privateError.message }];
        return [healthy];
      },
    }),
    logger,
  );
  t.after(() => worker.beforeApplicationShutdown());
  for (; tick <= 10; tick++) {
    t.mock.timers.tick(minute);
    await setImmediate();
  }
  assert.deepEqual(
    records.map(({ event, category, consecutiveBusySweeps }) => [
      event,
      category,
      consecutiveBusySweeps,
    ]),
    [1, 2, 4, 8, 1].map((count) => [
      'discovery.retention.contended',
      'query_budget',
      count,
    ]),
  );
  assert(!JSON.stringify(records).includes(privateError.message));
  assert.equal(calls.length, 10 * discoveryRetentionCategories.length);
});
