import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { cpuUsage } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction) =>
    sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1),
  };
}

// The instrumented PG pool belongs to the disposable local Build 18 process.
// Observe checkout events and timings without reading connection settings or SQL.
export async function profileSharedPool(read, container) {
  assert.match(container, /^[a-f0-9]{12,64}$/);
  const databaseCpuMicros = () => {
    try {
      const stats = execFileSync(
        'docker',
        ['exec', container, 'cat', '/sys/fs/cgroup/cpu.stat'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      );
      const counter = stats.match(/^usage_usec (\d+)$/m)?.[1];
      return counter ? Number(counter) : null;
    } catch {
      return null;
    }
  };
  const dbStart = databaseCpuMicros();
  const request = new AsyncLocalStorage();
  const original = pg.Pool.prototype.connect;
  const acquisitions = { rest: [], worker: [] };
  let occupancy = 0;
  let simultaneousRestAndWorker = false;
  let waiting = 0;
  const borrowing = { rest: 0, worker: 0 };
  pg.Pool.prototype.connect = function instrumentConnect(callback) {
    const kind = request.getStore() ?? 'worker';
    const start = performance.now();
    const pool = this;
    const operation = original.call(pool, (error, client, release) => {
      acquisitions[kind].push(performance.now() - start);
      if (error) {
        callback?.(error);
        return;
      }
      borrowing[kind]++;
      occupancy = Math.max(occupancy, pool.totalCount - pool.idleCount);
      waiting = Math.max(waiting, pool.waitingCount);
      if (borrowing.rest > 0 && borrowing.worker > 0)
        simultaneousRestAndWorker = true;
      client.release = (failure) => {
        client.release = release;
        borrowing[kind]--;
        release(failure);
      };
      callback?.(null, client, client.release);
    });
    waiting = Math.max(waiting, pool.waitingCount);
    return operation;
  };
  // Prisma acquires both in callback and Promise form. Delegate both to the
  // same callback observer, leaving the production class untouched after the sample.
  const callbackConnect = pg.Pool.prototype.connect;
  pg.Pool.prototype.connect = function connect(callback) {
    if (typeof callback === 'function')
      return callbackConnect.call(this, callback);
    return new Promise((resolve, reject) => {
      callbackConnect.call(this, (error, client) =>
        error ? reject(error) : resolve(client),
      );
    });
  };
  const startCpu = cpuUsage();
  const start = performance.now();
  const latencies = [];
  const statuses = {};
  try {
    for (let group = 0; group < 8; group++) {
      await Promise.all(
        Array.from({ length: 3 }, () =>
          request.run('rest', async () => {
            const started = performance.now();
            const response = await read();
            latencies.push(performance.now() - started);
            statuses[response.statusCode] =
              (statuses[response.statusCode] ?? 0) + 1;
          }),
        ),
      );
      await delay(200);
    }
  } finally {
    pg.Pool.prototype.connect = original;
  }
  assert.deepEqual(statuses, { 200: 24 });
  assert(acquisitions.rest.length > 0);
  assert(acquisitions.worker.length > 0);
  assert(occupancy <= 2);
  const elapsedMs = performance.now() - start;
  const measuredNodeCpu = cpuUsage(startCpu);
  const dbEnd = databaseCpuMicros();
  return {
    databaseContainerCpuMicros:
      dbStart !== null && dbEnd !== null ? dbEnd - dbStart : null,
    sampledActiveConnections: occupancy,
    sampledPoolQueue: waiting,
    simultaneousRestAndWorker,
    acquisitionMs: {
      rest: summarize(acquisitions.rest),
      worker: summarize(acquisitions.worker),
    },
    restMs: summarize(latencies),
    statuses,
    elapsedMs,
    nodeCpuMicros: measuredNodeCpu,
  };
}
