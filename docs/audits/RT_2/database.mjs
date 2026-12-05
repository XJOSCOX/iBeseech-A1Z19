import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { verifyIdleHour } from './idle-hour.mjs';
import pg from 'pg';
import { verifyResourceIsolation } from './pressure.mjs';
import { verifyApplications } from './applications.mjs';

export async function verifyRealtime({
  folder,
  psql,
  owner,
  addMembers,
  port,
  fixturePassword,
  seeded,
}) {
  if (!seeded) owner(addMembers(1, 2));
  const run = (sql) =>
    psql('SET ROLE ibeseech_runtime;\n' + sql, 'postgres', 'audit_schema');
  const fixture = owner(`SELECT account_id||','||id||','||access_digest
    FROM ibeseech.account_sessions WHERE provider_session_id='audit-1';`).split(
    ',',
  );
  const [aid, sid, digest] = fixture;
  const fence = randomUUID();
  const staleFence = randomUUID();
  const argumentsSql = `'${sid}','${aid}','${digest}','local'`;
  const connect = (generation = fence, args = argumentsSql) =>
    JSON.parse(
      run(
        `SELECT coalesce(ibeseech.rt_connect(${args},'${generation}'),'null');`,
      ),
    );
  const scan = () =>
    JSON.parse(
      run(`SELECT coalesce(jsonb_agg(x),'[]')
    FROM ibeseech.rt_scan('local','[{"sid":"${sid}","aid":"${aid}","digest":"${digest}","generation":"${fence}","after_revision":"0"}]') x;`),
    );
  const admission = (key, rev) =>
    `ibeseech.rt_admit('local','${aid}','account','${key}',${rev})`;
  const first = randomUUID();
  const second = randomUUID();
  const measurements = {};
  const time = (label, operation) => {
    const start = performance.now();
    const value = operation();
    measurements[label] = Math.round((performance.now() - start) * 100) / 100;
    return value;
  };
  assert.equal(
    run(`SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='ibeseech' AND c.relkind='r' AND c.relname LIKE 'rt_%' AND c.relforcerowsecurity
      AND NOT has_table_privilege('ibeseech_runtime',c.oid,'SELECT')
      AND NOT has_table_privilege('ibeseech_staff_runtime',c.oid,'SELECT');`),
    '5',
  );
  assert.ok(time('connectionRoundTripMs', () => connect())?.until);
  owner(`UPDATE ibeseech.rt_connection SET lease_until=clock_timestamp()-interval '1 second'
    WHERE session_id='${sid}';`);
  assert.deepEqual(scan(), []);
  assert.ok(connect(staleFence)?.until);
  run(`SELECT ibeseech.rt_disconnect('${sid}','${fence}');`);
  assert.deepEqual(scan(), []);
  run(`SELECT ibeseech.rt_disconnect('${sid}','${staleFence}');`);
  assert.ok(connect()?.until);
  assert.equal(connect(staleFence)?.retry, 15);
  assert.equal(
    connect(staleFence, argumentsSql.replace("'local'", "'development'")),
    null,
  );
  assert.equal(
    connect(staleFence, argumentsSql.replace(digest, 'incorrect')),
    null,
  );
  assert.equal(time('authorizationRoundTripMs', scan).length, 1);
  assert.equal(
    run(
      `BEGIN; SELECT ${admission(first, 1)}; ROLLBACK; SELECT count(*) FROM ibeseech.rt_claim('local','${staleFence}');`,
    )
      .split('\n')
      .at(-1),
    '0',
  );
  const event = run(`SELECT ${admission(first, 1)};`);
  assert.match(event, /^[a-f0-9-]{36}$/);
  assert.equal(run(`SELECT ${admission(first, 1)};`), event);
  assert.throws(() => run(`SELECT ${admission(first, 2)};`));
  const next = run(`SELECT ${admission(second, 2)};`);
  assert.equal(
    time('claimRoundTripMs', () =>
      run(`SELECT * FROM ibeseech.rt_claim('local','${staleFence}');`),
    ),
    event,
  );
  assert.equal(
    run(`SELECT count(*) FROM ibeseech.rt_claim('local','${fence}');`),
    '0',
  );
  // Simulate claim-owner death without introducing a test delay.
  owner(
    `UPDATE ibeseech.rt_outbox SET claim_until=clock_timestamp()-interval '1 second' WHERE id='${event}';`,
  );
  assert.equal(
    run(`SELECT * FROM ibeseech.rt_claim('local','${fence}');`),
    event,
  );
  assert.equal(
    run(
      `SELECT ibeseech.rt_finish('local','${staleFence}',ARRAY['${event}'::uuid],true);`,
    ),
    '0',
  );
  assert.equal(
    time('publicationRoundTripMs', () =>
      run(
        `SELECT ibeseech.rt_finish('local','${fence}',ARRAY['${event}'::uuid],true);`,
      ),
    ),
    '1',
  );
  assert.equal(
    run(`SELECT * FROM ibeseech.rt_claim('local','${fence}');`),
    next,
  );
  assert.equal(scan()[0].events[0].event_id, event);
  assert.equal(scan()[0].published, '1');
  owner(`UPDATE ibeseech.rt_outbox SET published_at=now()-interval '25 hours'
    WHERE id='${event}';`);
  const expired = scan()[0];
  assert.equal(expired.published, '1');
  assert.deepEqual(expired.events, []);
  owner(
    `UPDATE ibeseech.rt_outbox SET published_at=now() WHERE id='${event}';`,
  );
  assert.equal(
    run(`SELECT ibeseech.rt_mark_dirty('local','${aid}','sync');`),
    't',
  );
  owner(
    `UPDATE ibeseech.rt_dirty SET due_at=clock_timestamp()-interval '1 second';`,
  );
  assert.equal(scan()[0].hints[0].scope, 'sync');
  assert.equal(
    time('build17DiscoveryRoundTripMs', () =>
      JSON.parse(
        run(`SELECT ibeseech.discovery_query(
    '${aid}','${sid}','${digest}','local','{}',NULL,NULL,10,NULL,NULL,NULL);`),
      ),
    ).items.length,
    1,
  );
  owner(`UPDATE ibeseech.account_sessions SET access_digest='v1.'||repeat('f',64)
    WHERE id='${sid}';`);
  assert.deepEqual(scan(), []);
  assert.equal(connect(), null);
  assert.equal(
    run(
      `SELECT count(*) FROM ibeseech.rt_replay('local','${sid}','${aid}','${digest}','${fence}','account',0);`,
    ),
    '0',
  );
  // Fill the bounded queue under the owning role to test the exact cap
  // without resubmitting thousands of equivalent fixture calls.
  owner(`INSERT INTO ibeseech.rt_outbox(environment,account_id,scope,operation,revision,created_at,ready_at)
    SELECT 'local','${aid}','account',gen_random_uuid(),n+2,now(),now() FROM generate_series(1,2046)n;`);
  assert.throws(() => run(`SELECT ${admission(randomUUID(), 3000)};`));
  owner(
    `UPDATE ibeseech.rt_outbox SET published_at=now()-interval '25 hours',claim_id=NULL,claim_until=NULL WHERE id='${event}';`,
  );
  assert.equal(run(`SELECT ibeseech.rt_sweep('local');`), '');
  assert.equal(
    owner(`SELECT count(*) FROM ibeseech.rt_outbox WHERE id='${event}';`),
    '0',
  );
  assert.equal(
    owner(`SELECT published FROM ibeseech.rt_stream WHERE environment='local'
    AND account_id='${aid}';`),
    '1',
  );
  assert.throws(() => run(`SELECT ${admission(first, 1)};`));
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
  await verifyResourceIsolation({ folder, pool, owner, port, fixturePassword });
  if (seeded) await verifyApplications({ folder, psql, owner, port });
  if (seeded && process.env.IBESEECH_RT_HOUR_FIXTURE === 'true') {
    owner(addMembers(100, 119));
    await verifyIdleHour({ folder, owner, port, fixturePassword });
  }
  const result = {
    installation: seeded ? '59-to-60' : 'clean',
    measurements,
    timingScope:
      'Single local Docker exec and psql round trip per sample, includes process launch',
  };
  writeFileSync(
    resolve(folder, 'realtime-database.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  console.log(JSON.stringify(result));
}
