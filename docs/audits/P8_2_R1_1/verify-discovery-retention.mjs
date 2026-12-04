import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';

export async function verifyDiscoveryRetention({
  folder,
  container,
  docker,
  owner,
  psql,
  addMembers,
  queries,
  candidatePath,
}) {
  owner(addMembers(1, 20));
  const account = (id) =>
    `(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-${id}')`;
  const profile = (id) =>
    `(SELECT id FROM ibeseech.member_profiles WHERE account_id=${account(id)})`;
  const session = (id) =>
    `(SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-${id}')`;
  const managed = [
    'discovery_query_budget',
    'discovery_exposure',
    'discovery_location_change_budget',
    'discovery_distance_disclosures',
    'discovery_page_snapshots',
    'discovery_media_leases',
  ];
  const tables = [
    ...managed,
    'discovery_page_keys',
    'accounts',
    'account_sessions',
    'member_profiles',
    'legal_receipts',
    'authorization_audit',
    'auth_security_events',
    'onboarding_drafts',
    'device_dating_location',
  ];
  const fingerprints = (db, names) =>
    psql(
      'SET ROLE ibeseech_migrator;\n' +
        names
          .map(
            (table) =>
              `SELECT count(*),md5(coalesce(string_agg(t::text,',' ORDER BY t::text),'')) FROM ibeseech.${table} t;`,
          )
          .join('\n'),
      'postgres',
      db,
    );
  // Reconstruct a single reviewed prefix with populated operational and member tables.
  const before = fingerprints('audit_schema', tables);
  const migration = readFileSync(candidatePath);
  owner(migration.toString());
  assert.equal(fingerprints('audit_schema', tables), before);
  const assertDenied = (role, sql) =>
    assert.throws(
      () => psql(`SET ROLE ${role};\n${sql}`, 'postgres', 'audit_schema'),
      /permission denied/,
    );
  for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
    for (const name of [...managed, 'discovery_page_keys'])
      assertDenied(role, `SELECT 1 FROM ibeseech.${name};`);
    assertDenied(role, 'SELECT ibeseech.discovery_retention_request_ready();');
    assertDenied(
      role,
      'SELECT * FROM ibeseech.discovery_prune_snapshots(now());',
    );
  }
  assertDenied(
    'ibeseech_staff_runtime',
    "SELECT * FROM ibeseech.discovery_retention_sweep('query_budget');",
  );
  assert.throws(
    () =>
      psql(
        "SET ROLE ibeseech_runtime; SELECT * FROM ibeseech.discovery_retention_sweep('accounts');",
        'postgres',
        'audit_schema',
      ),
    /Unsupported Discovery retention category/,
  );
  const sweep = (category, prefix = '') =>
    `${prefix} SELECT row_to_json(s) FROM ibeseech.discovery_retention_sweep('${category}') s;`;
  const read = (sql) => JSON.parse(owner(sql));
  const run = (sql) => owner(`BEGIN;\n${sql}\nROLLBACK;`);
  const reports = {};

  const key = '109932ee-197c-487c-9f50-b801ea698881';
  const freshKey = '109932ee-197c-487c-9f50-b801ea698882';
  const seedExpired = `
    INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
      VALUES(${account(1)},now()-interval '3615 seconds',1),(${account(1)},now()-interval '3601 seconds',1);
    INSERT INTO ibeseech.discovery_location_change_budget(account_id,window_start,changes)
      VALUES(${account(1)},now()-interval '3615 seconds',1),(${account(1)},now()-interval '3601 seconds',1);
    INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
      VALUES(${account(1)},${account(2)},now()-interval '168 hours 15 seconds'),
        (${account(1)},${account(2)},now()-interval '168 hours 1 second');
    INSERT INTO ibeseech.discovery_distance_disclosures(viewer_id,subject_id,epoch_start,band_miles)
      VALUES(${account(1)},${account(2)},now()-interval '168 hours 15 seconds',25),
        (${account(1)},${account(2)},now()-interval '168 hours 1 second',25);
    INSERT INTO ibeseech.discovery_page_snapshots VALUES
      ('${key}',${account(1)},${session(1)},'[]',now()-interval '15 seconds'),
      ('${freshKey}',${account(1)},${session(1)},'[]',now()-interval '1 second');
    INSERT INTO ibeseech.discovery_page_keys(snapshot_id,key,subject_id)
      SELECT '${key}',n,gen_random_uuid() FROM generate_series(1,301)n;
    INSERT INTO ibeseech.discovery_page_keys(snapshot_id,key,subject_id)
      VALUES('${freshKey}',1,${account(2)});
    INSERT INTO ibeseech.discovery_media_leases(environment,viewer_id,session_id,subject_id,media_id,attempt_id,expires_at)
      SELECT 'local',${account(1)},${session(1)},${account(2)},m.id,m.attempt_id,now()-age
      FROM (SELECT id,attempt_id FROM ibeseech.profile_media WHERE profile_id=${profile(2)} LIMIT 1) m
      CROSS JOIN (VALUES(interval '15 seconds'),(interval '1 second')) a(age);
  `;
  const bounded = run(
    seedExpired +
      [
        'query_budget',
        'location_budget',
        'exposure',
        'distance_disclosures',
        'media_leases',
        'page_snapshots',
        'page_snapshots',
      ]
        .map((c) => sweep(c))
        .join('\n') +
      `SELECT (SELECT count(*) FROM ibeseech.discovery_page_snapshots),(SELECT count(*) FROM ibeseech.discovery_page_keys);`,
  );
  const parts = bounded.split('\n');
  assert.equal(parts.pop(), '1|1');
  const results = parts.map(JSON.parse);
  assert.deepEqual(
    results.map((r) => r.deleted_rows),
    [1, 1, 1, 1, 1, 200, 102],
  );
  assert.deepEqual(
    results.map((r) => r.batch_saturated),
    [false, false, false, false, false, true, false],
  );

  const stale = run(`
    SELECT ibeseech.discovery_query(
      ${account(1)},${session(1)},'v1.'||lpad('1',64,'0'),'local','{}',NULL,NULL,10,NULL,NULL,NULL
    ) INTO TEMP TABLE retention_page;
    UPDATE ibeseech.discovery_page_snapshots s SET expires_at=clock_timestamp()-interval '1 second'
    FROM retention_page p WHERE s.id=(p.discovery_query->>'snapshotId')::uuid;
    ${sweep('page_snapshots')}
    SELECT ibeseech.discovery_query(${account(1)},${session(1)},'v1.'||lpad('1',64,'0'),'local','{}',
      NULL,NULL,10,(discovery_query->>'snapshotId')::uuid,(discovery_query->>'nextKey')::bigint,NULL)->>'outcome'
      FROM retention_page;
    SELECT ${queries.mediaAuthorization.slice(7)} INTO TEMP TABLE retention_grant;
    UPDATE ibeseech.discovery_media_leases l SET expires_at=clock_timestamp()-interval '1 second'
    FROM retention_grant g WHERE l.id=(g.discovery_media_issue->>'leaseId')::uuid;
    ${sweep('media_leases')}
    SELECT ibeseech.discovery_media_redeem(${account(1)},${session(1)},'v1.'||lpad('1',64,'0'),'local',
      (discovery_media_issue->>'leaseId')::uuid)->>'outcome' FROM retention_grant;`);
  const expired = stale.split('\n');
  assert.equal(JSON.parse(expired[0]).deleted_rows, 0);
  assert.equal(expired[1], 'conflict');
  assert.equal(JSON.parse(expired[2]).deleted_rows, 0);
  assert.equal(expired[3], 'denied');

  const heldPins = `SELECT count(*) FROM pg_locks WHERE pid=pg_backend_pid()
    AND locktype='advisory' AND classid=19267 AND objsubid=2 AND granted;`;
  assert.deepEqual(
    run(`${queries.mediaAuthorization};${heldPins}`)
      .split('\n')
      .map((line, i) => (i === 0 ? JSON.parse(line).outcome : line)),
    ['ok', '1'],
  );
  assert.deepEqual(
    run(`SELECT ibeseech.discovery_media_redeem(${account(1)},${session(1)},
      'v1.'||lpad('1',64,'0'),'local',gen_random_uuid())->>'outcome';${heldPins}`).split(
      '\n',
    ),
    ['denied', '1'],
  );

  const publish = (settings) => `WITH new_version AS (
    INSERT INTO ibeseech.discovery_policy_versions(settings,previous_revision,reason)
    SELECT ${settings},revision,'Synthetic retention replay' FROM ibeseech.discovery_policy_versions
    WHERE revision=ibeseech.discovery_policy_current() RETURNING revision)
    UPDATE ibeseech.discovery_policy_head SET revision=(SELECT revision FROM new_version);`;
  const policy = run(`
    ${publish("jsonb_set(jsonb_set(jsonb_set(settings,'{queryBudget,windowSeconds}','3600'),'{fairExposure,windowHours}','168'),'{distance,disclosureEpochHours}','168')")}
    SELECT revision INTO TEMP TABLE retention_wide FROM ibeseech.discovery_policy_head;
    INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
      VALUES(${account(1)},date_trunc('hour',statement_timestamp(),'UTC'),60);
    INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
      VALUES(${account(1)},'local','gold','development_attestation',now()+interval '1 hour');
    INSERT INTO ibeseech.discovery_location_change_budget(account_id,window_start,changes)
      VALUES(${account(1)},date_trunc('hour',statement_timestamp(),'UTC'),4);

    INSERT INTO ibeseech.discovery_distance_disclosures(viewer_id,subject_id,epoch_start,band_miles)
      VALUES(${account(1)},${account(2)},now()-interval '167 hours',25);
    INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
      VALUES(${account(1)},${account(2)},now()-interval '167 hours');
    ${publish("jsonb_set(jsonb_set(jsonb_set(settings,'{queryBudget,windowSeconds}','60'),'{fairExposure,windowHours}','24'),'{distance,disclosureEpochHours}','24')")}
    ${sweep('query_budget')} ${sweep('exposure')} ${sweep('distance_disclosures')} ${sweep('location_budget')}
    ${publish('(SELECT settings FROM ibeseech.discovery_policy_versions WHERE revision=(SELECT revision FROM retention_wide))')}
    SELECT ibeseech.discovery_location_set(${account(1)},${session(1)},'v1.'||lpad('1',64,'0'),'local',gen_random_uuid(),'[1]');
    ${queries.discoveryFirst};
    DELETE FROM ibeseech.discovery_query_budget WHERE account_id=${account(1)};
    ${queries.discoveryDetail};
    SELECT count(*) FROM ibeseech.discovery_exposure WHERE subject_id=${account(2)};
  `).split('\n');
  assert(
    policy.slice(0, 4).every((line) => JSON.parse(line).deleted_rows === 0),
  );
  assert.equal(JSON.parse(policy[4]).outcome, 'rate_limited');
  assert.equal(JSON.parse(policy[5]).outcome, 'rate_limited');
  assert.equal(JSON.parse(policy[6]).items[0].distanceWithinMiles, 25);
  assert.equal(policy[7], '1');

  const runtimeArgs = `'${owner('SELECT ' + account(1) + ';')}','${owner('SELECT ' + session(1) + ';')}','v1.'||lpad('1',64,'0'),'local'`;
  const runtimeQuery = `SELECT ibeseech.discovery_query(${runtimeArgs},'{}',NULL,NULL,10,NULL,NULL,NULL)`;
  const holder = spawn('docker', [
    'exec',
    '-i',
    container,
    'psql',
    '-XqAt',
    '-U',
    'postgres',
    '-d',
    'audit_schema',
    '-v',
    'ON_ERROR_STOP=1',
  ]);
  const closed = once(holder, 'close');
  const stream = createInterface({ input: holder.stdout, crlfDelay: Infinity });
  const ready = once(stream, 'line', {
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  owner(`INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
    VALUES(${account(1)},now()-interval '3620 seconds',1),(${account(1)},now()-interval '3900 seconds',1);
    INSERT INTO ibeseech.discovery_distance_disclosures(viewer_id,subject_id,epoch_start,band_miles)
    VALUES(${account(1)},${account(2)},now()-interval '168 hours 20 seconds',25),
      (${account(1)},${account(2)},now()-interval '168 hours 300 seconds',25);`);
  try {
    holder.stdin.write(
      `BEGIN; SET LOCAL ROLE ibeseech_runtime;
       DO $$ BEGIN PERFORM pg_advisory_xact_lock_shared(19267,floor(extract(epoch FROM now()-interval '120 seconds'))::integer); END $$;
       ${runtimeQuery};\n`,
    );
    assert.equal(JSON.parse((await ready)[0]).outcome, 'ok');
    assert.equal(
      owner(`SELECT count(*) FROM pg_locks
      WHERE locktype='advisory' AND classid=19267 AND objsubid=2 AND granted;`),
      '2',
    );
    for (const category of ['query_budget', 'distance_disclosures']) {
      const row = read(sweep(category));
      assert.equal(row.outcome, 'ok');
      assert.equal(row.deleted_rows, 1);
      assert(row.oldest_eligible_age_seconds >= 15);
    }
    assert.equal(read(sweep('page_snapshots')).outcome, 'ok');
  } finally {
    holder.stdin.end('ROLLBACK;\n');
    assert.equal((await closed)[0], 0);
  }
  assert.equal(read(sweep('query_budget')).deleted_rows, 1);
  assert.equal(read(sweep('distance_disclosures')).deleted_rows, 1);
  owner(`INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
    VALUES(${account(1)},${account(2)},now()-interval '169 hours');`);
  const worker = spawn('docker', [
    'exec',
    '-i',
    container,
    'psql',
    '-XqAt',
    '-U',
    'postgres',
    '-d',
    'audit_schema',
    '-v',
    'ON_ERROR_STOP=1',
  ]);
  const workerClosed = once(worker, 'close');
  const workerLines = createInterface({
    input: worker.stdout,
    crlfDelay: Infinity,
  });
  const workerReady = once(workerLines, 'line', {
    signal: globalThis.AbortSignal.timeout(10_000),
  });
  try {
    worker.stdin
      .write(`BEGIN; SET LOCAL ROLE ibeseech_runtime; ${sweep('exposure')}
`);
    assert.equal(JSON.parse((await workerReady)[0]).deleted_rows, 1);
    assert.equal(read(sweep('exposure')).outcome, 'busy');
    assert.equal(read(sweep('media_leases')).outcome, 'ok');
  } finally {
    worker.stdin.end('ROLLBACK;\n');
    assert.equal((await workerClosed)[0], 0);
  }
  assert.equal(read(sweep('exposure')).deleted_rows, 1);
  // Use an intentionally unlimited synthetic caller to establish the guard
  // independently of the production pool's configured statement timeout.
  owner(`SET statement_timeout=0; SET ROLE ibeseech_runtime;
    DO $$ DECLARE result jsonb;
    BEGIN
      PERFORM pg_sleep(5.1);
      result := ${runtimeQuery.slice(7)};
      IF result->>'outcome'<>'unavailable' THEN RAISE EXCEPTION 'stale request passed the fence'; END IF;
    END $$;`);

  const dependencies = owner(`SELECT conrelid::regclass::text,confdeltype
    FROM pg_constraint WHERE contype='f' AND confrelid='ibeseech.accounts'::regclass
      AND conrelid IN ('ibeseech.discovery_query_budget'::regclass,'ibeseech.discovery_location_change_budget'::regclass,
        'ibeseech.discovery_exposure'::regclass,'ibeseech.discovery_distance_disclosures'::regclass,
        'ibeseech.discovery_media_leases'::regclass)
    ORDER BY 1,2;`);
  assert.equal(dependencies.split('\n').length, 8);
  assert.equal(
    dependencies.split('\n').filter((l) => l.endsWith('|r')).length,
    6,
  );
  assert.equal(
    dependencies.split('\n').filter((l) => l.endsWith('|c')).length,
    2,
  );

  const deletable = 'b43cc9ca-9abe-4047-9ffc-63ae440c01ac';
  const removable = run(`
    INSERT INTO ibeseech.accounts(id) VALUES ('${deletable}');
    INSERT INTO ibeseech.discovery_query_budget VALUES ('${deletable}',now()-interval '2 hours',1);
    INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
      VALUES ('${deletable}',${account(1)},now()-interval '8 days'),
        (${account(1)},'${deletable}',now()-interval '8 days');
    DO $$ BEGIN
      BEGIN
        DELETE FROM ibeseech.accounts WHERE id='${deletable}';
        RAISE EXCEPTION 'account deleted before protected dependencies';
      EXCEPTION WHEN foreign_key_violation THEN NULL; END;
    END $$;
    ${sweep('query_budget')} ${sweep('exposure')}
    DELETE FROM ibeseech.accounts WHERE id='${deletable}';
    SELECT NOT EXISTS(SELECT FROM ibeseech.accounts WHERE id='${deletable}');
  `).split('\n');
  assert.deepEqual(
    removable.slice(0, 2).map((line) => JSON.parse(line).deleted_rows),
    [1, 2],
  );
  assert.equal(removable[2], 't');

  // Restore logged app tables from a disposable archive and verify that
  // maintenance can reconcile old rows without touching the current rows.
  owner(
    seedExpired
      .replaceAll('3601 seconds', '60 seconds')
      .replaceAll('168 hours 1 second', '1 hour'),
  );
  const durable = tables.filter(
    (name) =>
      ![
        'discovery_page_snapshots',
        'discovery_page_keys',
        'device_dating_location',
      ].includes(name),
  );
  const source = fingerprints('audit_schema', durable);
  docker([
    'exec',
    container,
    'pg_dump',
    '-U',
    'postgres',
    '-d',
    'audit_schema',
    '--schema=ibeseech',
    '--no-unlogged-table-data',
    '-Fc',
    '-f',
    '/tmp/r13c-retention.dump',
  ]);
  psql('CREATE DATABASE retention_restore;');
  psql(
    'CREATE SCHEMA extensions; CREATE EXTENSION postgis WITH SCHEMA extensions;',
    'postgres',
    'retention_restore',
  );
  docker([
    'exec',
    container,
    'pg_restore',
    '-U',
    'postgres',
    '-d',
    'retention_restore',
    '--single-transaction',
    '--exit-on-error',
    '/tmp/r13c-retention.dump',
  ]);
  assert.equal(fingerprints('retention_restore', durable), source);
  const restored = (category) =>
    JSON.parse(
      psql(
        'SET ROLE ibeseech_runtime;' + sweep(category),
        'postgres',
        'retention_restore',
      ),
    );
  const legitimate = psql(
    'SELECT count(*) FROM ibeseech.legal_receipts;',
    'postgres',
    'retention_restore',
  );
  assert.equal(restored('query_budget').deleted_rows, 1);
  assert.equal(restored('exposure').deleted_rows, 1);
  assert.equal(restored('page_snapshots').deleted_rows, 0);
  assert.equal(
    psql(
      'SELECT count(*) FROM ibeseech.legal_receipts;',
      'postgres',
      'retention_restore',
    ),
    legitimate,
  );

  // Each category starts above its limit. Keep inputs and relation statistics
  // synthetic. The timed samples roll back, then ten real local batches commit.
  owner(`INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
      SELECT ${account(1)},now()-interval '3 hours'-n*interval '1 second',1 FROM generate_series(1,20000)n;
    INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
      SELECT ${account(1)},${account(2)},now()-interval '8 days'-n*interval '1 second' FROM generate_series(1,20000)n;
    INSERT INTO ibeseech.discovery_location_change_budget(account_id,window_start,changes)
      SELECT ${account(1)},now()-interval '3 hours'-n*interval '1 second',1 FROM generate_series(1,20000)n;
    INSERT INTO ibeseech.discovery_distance_disclosures(viewer_id,subject_id,epoch_start,band_miles)
      SELECT ${account(1)},${account(2)},now()-interval '8 days'-n*interval '1 second',25 FROM generate_series(1,20000)n;
    INSERT INTO ibeseech.discovery_page_snapshots
      SELECT gen_random_uuid(),${account(1)},${session(1)},'[]',now()-n*interval '1 second'-interval '1 hour'
        FROM generate_series(1,20000)n;
    INSERT INTO ibeseech.discovery_media_leases(environment,viewer_id,session_id,subject_id,media_id,attempt_id,expires_at)
      SELECT 'local',${account(1)},${session(1)},${account(2)},m.id,m.attempt_id,now()-n*interval '1 second'-interval '1 hour'
      FROM (SELECT id,attempt_id FROM ibeseech.profile_media WHERE profile_id=${profile(2)} LIMIT 1) m
      CROSS JOIN generate_series(1,20000)n;`);
  psql(
    managed.map((table) => `ANALYZE ibeseech.${table};`).join(''),
    'postgres',
    'audit_schema',
  );
  const expectedIndexes = {
    query_budget: 'discovery_query_budget_retention_idx',
    exposure: 'discovery_exposure_retention_idx',
    location_budget: 'discovery_location_budget_retention_idx',
    distance_disclosures: 'discovery_distance_retention_idx',
    page_snapshots: 'discovery_page_snapshot_expiry',
    media_leases: 'discovery_media_lease_expiry_idx',
  };
  for (const category of [
    'query_budget',
    'exposure',
    'location_budget',
    'distance_disclosures',
    'page_snapshots',
    'media_leases',
  ]) {
    const query = `SELECT * FROM ibeseech.discovery_retention_sweep('${category}')`;
    const samples = Array.from(
      { length: 5 },
      () =>
        JSON.parse(
          run('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + query + ';'),
        )[0],
    );
    const trace = spawnSync(
      'docker',
      [
        'exec',
        '-i',
        container,
        'psql',
        '-XqAt',
        '-U',
        'postgres',
        '-d',
        'audit_schema',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      {
        input: `BEGIN; LOAD 'auto_explain'; SET client_min_messages=log; SET auto_explain.log_min_duration=0;
        SET auto_explain.log_analyze=on; SET auto_explain.log_buffers=on; SET auto_explain.log_nested_statements=on;
        SET auto_explain.log_format=json; SET ROLE ibeseech_runtime; ${query}; ROLLBACK;`,
        encoding: 'utf8',
        maxBuffer: 12 * 1024 * 1024,
      },
    );
    assert.equal(trace.status, 0, trace.stderr);
    const plans = [
      ...trace.stderr.matchAll(
        /LOG:\s+duration: .*? plan:\r?\n(\{[\s\S]*?^\})/gm,
      ),
    ].map((m) => JSON.parse(m[1]));
    assert(plans.length >= 2);
    const result = JSON.parse(run(sweep(category)));
    assert.equal(result.batch_saturated, true);
    assert(JSON.stringify(plans).includes(expectedIndexes[category]), category);
    reports[category] = {
      result,
      samples: samples.map((plan) => ({
        milliseconds: plan['Execution Time'],
        sharedHits: plan.Plan['Shared Hit Blocks'],
        sharedReads: plan.Plan['Shared Read Blocks'],
      })),
      nestedPlans: plans,
    };
  }
  const throughput = {};
  for (const category of Object.keys(expectedIndexes)) {
    const started = performance.now();
    let rows = 0;
    for (let batch = 0; batch < 10; batch++)
      rows += read(sweep(category)).deleted_rows;
    assert.equal(rows, 10 * reports[category].result.deleted_rows);
    throughput[category] = {
      committedBatches: 10,
      rows,
      localClientElapsedMs: performance.now() - started,
    };
  }
  writeFileSync(
    resolve(folder, 'retention.json'),
    JSON.stringify(
      {
        migrationSha256: createHash('sha256').update(migration).digest('hex'),
        bounded: results,
        staleCursor: expired[1],
        expiredLease: expired[3],
        rollbackPinMiles: 25,
        rollbackQuota: 'rate_limited',
        rollbackLocationQuota: 'rate_limited',
        guardedConcurrency: true,
        roleIsolation: true,
        foreignKeyDependencies: dependencies.split('\n'),
        restored: true,
        measurements: reports,
        throughput,
      },
      null,
      2,
    ) + '\n',
  );
}
