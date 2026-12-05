import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { mock } from 'node:test';
import pg from 'pg';
import { WebSocket } from 'ws';
import { RealtimeGateway } from '../../../apps/api/dist/realtime/gateway.js';
import { RealtimeStore } from '../../../apps/api/dist/realtime/store.js';

class FixtureSocket extends EventEmitter {
  readyState = WebSocket.OPEN;
  bufferedAmount = 0;
  send(_message, complete) {
    complete();
  }
  ping() {
    this.emit('pong');
  }
  close() {
    this.readyState = WebSocket.CLOSED;
    this.emit('close');
  }
  terminate() {
    this.close();
  }
}

export async function verifyIdleHour({ folder, owner, port, fixturePassword }) {
  // This isolated fixture previously filled its outbox to test admission.
  owner('DELETE FROM ibeseech.rt_outbox;');
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port: Number(port),
    user: 'postgres',
    database: 'audit_schema',
    password: fixturePassword,
    options:
      '-c role=ibeseech_runtime -c lock_timeout=250 -c statement_timeout=4000',
    max: 2,
    connectionTimeoutMillis: 5000,
    query_timeout: 4750,
  });
  const actors = JSON.parse(
    owner(`SELECT jsonb_agg(jsonb_build_object('sid',id,'aid',account_id,'digest',access_digest)
     ORDER BY provider_session_id) FROM ibeseech.account_sessions
     WHERE provider_session_id ~ '^audit-1[01][0-9]$';`),
  );
  assert.equal(actors.length, 20);
  const report = [];
  const counts = {};
  let activeSql = 0;
  let maximumSql = 0;
  const database = {
    client: {
      $queryRaw: async (parts, ...args) => {
        const sql = parts.reduce(
          (result, part, index) => result + (index ? '$' + index : '') + part,
          '',
        );
        const name = /ibeseech.rt_([a-z_]+)/.exec(sql)?.[1];
        counts[name] = (counts[name] ?? 0) + 1;
        activeSql++;
        maximumSql = Math.max(maximumSql, activeSql);
        try {
          return (await pool.query(sql, args)).rows;
        } finally {
          activeSql--;
        }
      },
    },
  };
  const store = new RealtimeStore(database, 'local');
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    for (const sockets of [0, 1, 10, 20]) {
      const transport = new RealtimeGateway(
        createServer(),
        {},
        store,
        24,
        false,
      );
      const peers = [];
      try {
        for (const actor of actors.slice(0, sockets)) {
          const owned = { ...actor, generation: randomUUID() };
          const result = await store.connect(owned);
          assert.ok(result?.lease);
          const ws = new FixtureSocket();
          transport.attach(ws, owned, result.until, result.lease);
          transport.command(
            [...transport.peers.values()].at(-1),
            Buffer.from(
              JSON.stringify({
                v: 1,
                kind: 'control',
                type: 'subscribe',
                scope: 'sync',
              }),
            ),
            false,
          );
          peers.push(owned);
        }
        for (const name of Object.keys(counts)) delete counts[name];
        maximumSql = 0;
        const start = performance.now();
        for (let second = 0; second < 3600; second++) {
          mock.timers.tick(1000);
          // Quiesce every scheduled lane before advancing another second.
          // Each scheduled call still traverses the real PostgreSQL pool.
          await setImmediate();
          while (transport.work.pending) {
            await transport.work.pending;
            await setImmediate();
          }
        }
        console.log(
          JSON.stringify({
            sockets,
            calls: counts,
            peers: transport.peers.size,
            maximumSql,
          }),
        );
        assert.equal(transport.peers.size, sockets);
        assert.equal(counts.scan ?? 0, sockets ? 3600 : 0);
        assert.equal(counts.claim, 121);
        assert.equal(counts.sweep, 60);
        assert.equal(counts.finish ?? 0, 0);
        assert.equal(maximumSql, 1);
        report.push({
          sockets,
          calls: { ...counts },
          total: Object.values(counts).reduce((a, b) => a + b, 0),
          maximumSql,
          wallMilliseconds: performance.now() - start,
        });
      } finally {
        await transport.close();
        for (const actor of peers) await store.disconnect(actor);
      }
    }
    writeFileSync(
      resolve(folder, 'realtime-idle-hour.json'),
      JSON.stringify(
        {
          method:
            '3,600 one-second advances on the production scheduler with real PostgreSQL calls, one disposable pool, fixed idle subscriptions and wall-clock database leases. This measures operation counts per scheduler-hour, not production wall-hour latency.',
          report,
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    mock.timers.reset();
    await pool.end();
  }
}
