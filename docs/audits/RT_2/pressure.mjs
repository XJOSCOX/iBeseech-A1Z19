import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import process from 'node:process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

export async function verifyResourceIsolation({
  folder,
  pool,
  owner,
  port,
  fixturePassword,
}) {
  const rows = (await pool.query('SELECT 1')).rows;
  assert.equal(rows.length, 1);
  const [aid, sid, digest] =
    owner(`SELECT account_id||','||id||','||access_digest
    FROM ibeseech.account_sessions WHERE provider_session_id='audit-2';`).split(
      ',',
    );
  const ownerFence = randomUUID();
  const alternate = randomUUID();
  const args = [sid, aid, digest, 'local'];
  const fork = promisify(execFile);
  const child = new URL('./fence-worker.mjs', import.meta.url);
  const outcomes = await Promise.all(
    [ownerFence, alternate].map(async (generation) => {
      const copy = await fork(process.execPath, [fileURLToPath(child)], {
        env: {
          ...process.env,
          IBESEECH_RT_FIXTURE_PASSWORD: fixturePassword,
          IBESEECH_RT_FIXTURE_PORT: port,
          IBESEECH_RT_FIXTURE_ACTOR: JSON.stringify([...args, generation]),
        },
        timeout: 8_000,
      });
      return copy.stdout.trim();
    }),
  );
  assert.equal(outcomes.filter((value) => value === 'admitted').length, 1);
  assert.equal(outcomes.filter((value) => value === 'denied').length, 1);
  const fence = outcomes[0] === 'admitted' ? ownerFence : alternate;

  // The runtime scan cannot treat a lease being changed by another
  // transaction as fresh authorization, and must not wait for its lock.
  const ownerConnection = await pool.connect();
  let lockedScanMs;
  try {
    await ownerConnection.query('BEGIN');
    await ownerConnection.query('SET LOCAL ROLE ibeseech_migrator');
    await ownerConnection.query(
      'SELECT session_id FROM ibeseech.rt_connection WHERE session_id=$1 FOR UPDATE',
      [sid],
    );
    const start = performance.now();
    const locked = await pool.query('SELECT * FROM ibeseech.rt_scan($1,$2)', [
      'local',
      JSON.stringify([
        { sid, aid, digest, generation: fence, after_revision: '0' },
      ]),
    ]);
    lockedScanMs = performance.now() - start;
    assert.equal(locked.rowCount, 0);
  } finally {
    await ownerConnection.query('ROLLBACK');
    ownerConnection.release();
  }

  const baseline = [];
  const concurrent = [];
  const acquire = [];
  const scanTimes = [];
  const claimTimes = [];
  const finishTimes = [];
  let occupancy = 0;
  let rtBorrowers = 0;
  async function sample(sql, params, measure, rt = false) {
    const start = performance.now();
    const client = await pool.connect();
    const heldAt = performance.now();
    if (rt) rtBorrowers++;
    occupancy = Math.max(occupancy, pool.totalCount - pool.idleCount);
    assert.ok(rtBorrowers <= 1);
    acquire.push(heldAt - start);
    try {
      const result = await client.query(sql, params);
      measure.push(performance.now() - start);
      return result.rows;
    } finally {
      if (rt) rtBorrowers--;
      client.release();
    }
  }
  const memberQuery =
    "SELECT ibeseech.discovery_query($1,$2,$3,$4,'{}',NULL,NULL,10,NULL,NULL,NULL) result";
  async function restTraffic(measure) {
    for (let i = 0; i < 8; i++) {
      const [row] = await sample(
        memberQuery,
        [aid, sid, digest, 'local'],
        measure,
      );
      assert.equal(row.result.items.length, 1);
    }
  }
  async function restingPeerTraffic() {
    const peer = [{ sid, aid, digest, generation: fence, after_revision: '0' }];
    for (let i = 0; i < 12; i++) {
      const [state] = await sample(
        'SELECT * FROM ibeseech.rt_scan($1,$2)',
        ['local', JSON.stringify(peer)],
        scanTimes,
        true,
      );
      assert.equal(state.fence, fence);
      if (i % 4 === 0) {
        const batch = randomUUID();
        const claimed = await sample(
          'SELECT * FROM ibeseech.rt_claim($1,$2) id',
          ['local', batch],
          claimTimes,
          true,
        );
        if (claimed.length)
          await sample(
            'SELECT ibeseech.rt_finish($1,$2,$3,true)',
            ['local', batch, claimed.map(({ id }) => id)],
            finishTimes,
            true,
          );
      }
    }
  }
  try {
    owner(`INSERT INTO ibeseech.rt_stream(environment,account_id,admitted) VALUES ('local','${aid}',1);
      INSERT INTO ibeseech.rt_outbox(environment,account_id,scope,operation,revision,created_at,ready_at)
      VALUES ('local','${aid}','account',gen_random_uuid(),1,now(),now());`);
    await restTraffic(baseline);
    await Promise.all([restTraffic(concurrent), restingPeerTraffic()]);
    // Hold a synthetic advisory lock in one process-equivalent connection.
    // The second borrower must fail by the configured upstream lock deadline.
    const blocker = await pool.connect();
    const start = performance.now();
    try {
      await blocker.query('BEGIN');
      // Runtime cannot invoke the private raw lock routine. Hold the same
      // role-independent lock using its public PostgreSQL advisory primitive.
      await blocker.query('SELECT pg_advisory_xact_lock(89485,1)');
      await assert.rejects(
        pool.query('SELECT pg_advisory_xact_lock(89485,1)'),
        { code: '55P03' },
      );
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    const values = {
      scenario:
        'Two-member local SQL fixture, pg pool max=2, one serial RT borrower. REST is the real Build 17 Discovery function.',
      baseline,
      concurrent,
      acquire,
      scanTimes,
      claimTimes,
      finishTimes,
      occupancy,
      lockedScanMs,
      independentProcesses: outcomes.length,
      controlledAdvisoryContentionMs: performance.now() - start,
    };
    writeFileSync(
      resolve(folder, 'realtime-pressure.json'),
      JSON.stringify(values, null, 2) + '\n',
    );
  } finally {
    await pool.end();
  }
}
