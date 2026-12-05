import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyPersistentLocation } from '../RT_LOC/database.mjs';
import { verifyApplications } from '../RT_2/applications.mjs';

export async function verifyLiveDiscovery(fixture) {
  const { owner, addMembers, folder, priorLocation, container } = fixture;
  if (process.env.IBESEECH_RT4_FOCUSED === '1') {
    if (!priorLocation) owner(addMembers(1, 2));
    owner(
      "UPDATE ibeseech.member_accepted_current SET observed_at=now()-interval '365 days', " +
        "accepted_at=now()-interval '365 days', evidence_expires_at=now()-interval '364 days'; " +
        'DELETE FROM ibeseech.device_dating_location;',
    );
  } else {
    await verifyPersistentLocation({
      ...fixture,
      skipApplications: true,
      verifyRealtimePairs: true,
    });
  }
  owner(addMembers(3, 3));
  const json = (sql) => JSON.parse(owner(sql));
  const actors = json(
    'SELECT jsonb_agg(to_jsonb(s) ORDER BY provider_session_id) FROM (SELECT id,account_id,provider_session_id FROM ibeseech.account_sessions) s',
  ).map((actor, index) => ({
    ...actor,
    generation: randomUUID(),
    digest: 'v1.' + String(index + 1).padStart(64, '0'),
  }));
  const [, subject, outsider] = actors;
  const viewer = actors[0];
  owner(`UPDATE ibeseech.member_profile_privacy SET paused=true WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${outsider.account_id}');
    INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,paused,verified_only,shown,last_operation)
    SELECT id,1,1,'standard',true,false,ARRAY[]::text[],gen_random_uuid() FROM ibeseech.member_profiles p WHERE account_id='${outsider.account_id}' AND NOT EXISTS
      (SELECT FROM ibeseech.member_profile_privacy v WHERE v.profile_id=p.id);
    UPDATE ibeseech.accounts SET onboarding_completed_at=NULL WHERE id='${subject.account_id}';
    DELETE FROM ibeseech.discovery_exposure; DELETE FROM ibeseech.discovery_query_budget;`);
  for (const a of [viewer, outsider]) {
    assert(
      json(
        `SELECT ibeseech.rt_connect('${a.id}','${a.account_id}','${a.digest}','local','${a.generation}')`,
      ).lease,
    );
  }
  const peers = [viewer, outsider].map((a) => ({
    sid: a.id,
    generation: a.generation,
    scope: 'sync',
    discovery: true,
    digest: a.digest,
    aid: a.account_id,
  }));
  const scan = () =>
    json(
      `SELECT coalesce(jsonb_agg(to_jsonb(r)),'[]') FROM ibeseech.rt_scan_live_discovery('local','${JSON.stringify(peers)}') r`,
    );
  owner(
    "UPDATE ibeseech.onboarding_drafts SET answers=jsonb_set(answers,'{firstName}',to_jsonb('Fixture renamed'::text)) " +
      "WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='" +
      subject.account_id +
      "')",
  );
  assert.equal(owner('SELECT count(*) FROM ibeseech.rt_discovery_change'), '1');
  owner("SELECT ibeseech.rt_sweep_live_discovery('local');");
  assert.equal(owner('SELECT count(*) FROM ibeseech.rt_discovery_change'), '1');
  owner('DELETE FROM ibeseech.rt_discovery_change;');
  const first = scan();
  assert.equal(first.length, 2);
  const count = (records, a) =>
    records.find((row) => row.fence === a.generation)?.hints?.length ?? 0;
  const subjectUpdate = `UPDATE ibeseech.accounts SET onboarding_completed_at=now() WHERE id='${subject.account_id}'`;
  owner(`BEGIN; ${subjectUpdate}; ROLLBACK;`);
  assert.equal(owner('SELECT count(*) FROM ibeseech.rt_discovery_change'), '0');
  const query = (omit = []) =>
    json(
      `SELECT ibeseech.discovery_query_live('${viewer.account_id}','${viewer.id}','${viewer.digest}','local','{}',NULL,NULL,10,NULL,NULL,NULL,'${JSON.stringify(omit)}')`,
    );
  assert.equal(query().items.length, 0);
  const before = owner(
    `SELECT last_seen_at||'/'||idle_deadline FROM ibeseech.account_sessions WHERE id='${viewer.id}'`,
  );
  const start = performance.now();
  owner(subjectUpdate);
  await delay(300);
  scan();
  await delay(350);
  const delivered = scan();
  const dispatchMs = performance.now() - start;
  assert.equal(count(delivered, viewer), 1);
  assert.equal(count(delivered, outsider), 0);
  const page = query();
  assert.equal(page.items.length, 1);
  const impressions = owner('SELECT count(*) FROM ibeseech.discovery_exposure');
  assert.equal(query([subject.account_id]).items.length, 0);
  assert.equal(
    owner('SELECT count(*) FROM ibeseech.discovery_exposure'),
    impressions,
  );
  assert.equal(
    owner(
      `SELECT last_seen_at||'/'||idle_deadline FROM ibeseech.account_sessions WHERE id='${viewer.id}'`,
    ),
    before,
  );

  owner(
    `INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id) VALUES ('${viewer.account_id}','${subject.account_id}')`,
  );
  await delay(300);
  scan();
  await delay(350);
  const blocked = scan();
  assert.equal(count(blocked, viewer), 1);
  assert.notDeepEqual(
    blocked.find((r) => r.fence === viewer.generation).hints,
    delivered.find((r) => r.fence === viewer.generation).hints,
  );
  assert.equal(count(blocked, outsider), 0);
  assert.equal(query().items.length, 0);
  owner(
    'DELETE FROM ibeseech.discovery_blocks; DELETE FROM ibeseech.discovery_query_budget;',
  );
  await verifyScopedRecovery({
    owner,
    json,
    viewer,
    subject,
    outsider,
    scan,
    count,
    container,
  });

  for (const a of [viewer, outsider]) {
    owner(`SELECT ibeseech.rt_disconnect('${a.id}','${a.generation}')`);
  }
  owner("SELECT ibeseech.rt_sweep_live_discovery('local');");
  assert.equal(owner('SELECT count(*) FROM ibeseech.rt_discovery_change'), '0');

  const results = {
    installation: priorLocation ? 'upgrade' : 'clean',
    dispatchMs,
    targetedViewers: 1,
    unrelatedViewers: 1,
    rollbackLeavesNoSignal: true,
    changeBetweenAdmissionAndSubscriptionPreserved: true,
    blockChangesSignal: true,
    explicitSelectedScopeAndRecovery: true,
    liveReadPreservesSessionActivity: true,
    reseedAvoidsDuplicateImpressions: true,
  };
  console.log(JSON.stringify(results));
  writeFileSync(
    resolve(folder, 'live-discovery-database.json'),
    JSON.stringify(results, null, 2) + '\n',
  );
  await verifyBurst({ owner, addMembers, folder });
  await verifyApplications({
    ...fixture,
    expectedSavedLocation: true,
    liveDiscovery: true,
  });
}

async function verifyScopedRecovery({
  owner,
  json,
  viewer,
  subject,
  outsider,
  scan,
  count,
  container,
}) {
  const account = (actor) => "'" + actor.account_id + "'";
  const profile = (actor) =>
    '(SELECT id FROM ibeseech.member_profiles WHERE account_id=' +
    account(actor) +
    ')';
  const scopeQuery = (slot, filters = {}) =>
    json(
      `SELECT ibeseech.discovery_query_live(${account(viewer)},'${viewer.id}','${viewer.digest}','local',
      '${JSON.stringify(filters)}',${slot ?? 'NULL'},NULL,10,NULL,NULL,NULL,'[]')`,
    );
  const actorHint = (actor) =>
    scan().find((row) => row.fence === actor.generation)?.hints;
  const tick = async () => {
    await delay(300);
    scan();
    await delay(320);
    return scan();
  };
  owner(`DELETE FROM ibeseech.discovery_exposure; DELETE FROM ibeseech.rt_dirty; DELETE FROM ibeseech.rt_discovery_change;
    UPDATE ibeseech.member_accepted_current
      SET coarse_cell=extensions.st_geogfromtext('POINT(-96.1 31.8)') WHERE profile_id=${profile(viewer)};
    INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
      VALUES (${account(viewer)},'local','gold','development_attestation',now()+interval '1 day');
    UPDATE ibeseech.member_location_state
      SET dating_mode='current',remote_slot=NULL,remote_version=NULL,remote_city_id=NULL
      WHERE profile_id IN (${profile(viewer)},${profile(subject)});
    INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
      VALUES (${profile(viewer)},1,'audit-fixture',1)
      ON CONFLICT(profile_id,slot) DO UPDATE SET version=excluded.version,city_id=excluded.city_id;
    INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,paused,verified_only,shown,last_operation)
      VALUES (${profile(subject)},1,1,'standard',false,false,ARRAY['city'],gen_random_uuid())
      ON CONFLICT(profile_id) DO UPDATE SET shown=ARRAY['city'],paused=false;
    INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,paused,verified_only,shown,last_operation)
      VALUES (${profile(viewer)},1,1,'standard',false,false,ARRAY['city'],gen_random_uuid())
      ON CONFLICT(profile_id) DO UPDATE SET shown=ARRAY['city'],paused=false;
    UPDATE ibeseech.accounts SET onboarding_completed_at=NULL WHERE id=${account(subject)};
    DELETE FROM ibeseech.rt_discovery_change;`);
  assert.equal(scopeQuery(1).outcome, 'ok');
  assert.equal(
    owner(
      `SELECT discovery_slot FROM ibeseech.rt_connection WHERE session_id='${viewer.id}';`,
    ),
    '1',
  );
  assert.equal(scopeQuery(1).items.length, 0);
  owner(
    `UPDATE ibeseech.accounts SET onboarding_completed_at=now() WHERE id=${account(subject)};`,
  );
  const queued = owner(
    "SELECT count(*) FROM ibeseech.rt_discovery_change WHERE environment='local';",
  );
  const scoped =
    owner(`SELECT jsonb_build_array(discovery_slot,discovery_scope_generation=generation,
      discovery_generation=generation) FROM ibeseech.rt_connection WHERE session_id='${viewer.id}';`);
  let targeted = await tick();
  for (let retry = 0; retry < 3 && count(targeted, viewer) === 0; retry++)
    targeted = await tick();
  const visible = scopeQuery(1);
  if (!count(targeted, viewer) || visible.items?.length !== 1) {
    console.log(
      JSON.stringify({
        explicitScopeDiagnostic: true,
        activeSocketCount: targeted.length,
        queued,
        scoped,
        eligible: visible.items?.length,
        outcome: visible.outcome,
        pairs: owner(`SELECT count(*) FROM ibeseech.rt_discovery_pairs('local',
        jsonb_build_array(jsonb_build_object('aid',${account(viewer)},'slot',1)),ARRAY[${account(subject)}::uuid]);`),
        pending: owner('SELECT count(*) FROM ibeseech.rt_discovery_change;'),
        dirty: owner(
          `SELECT count(*) FROM ibeseech.rt_dirty WHERE account_id=${account(viewer)};`,
        ),
      }),
    );
  }
  assert.equal(count(targeted, viewer), 1);
  assert.equal(count(targeted, outsider), 0);
  assert.equal(visible.items.length, 1);
  assert.equal(scopeQuery(null).items.length, 0);
  // Authorized Search filters remain authoritative for a broader dirty scope.
  assert.equal(scopeQuery(1, { age: [18, 20] }).items.length, 0);
  owner(`UPDATE ibeseech.discovery_exposure SET shown_at=now()-interval '6 minutes';
    DELETE FROM ibeseech.rt_dirty;
    UPDATE ibeseech.member_profile_privacy SET paused=true WHERE profile_id=${profile(subject)};`);
  assert.equal(count(await tick(), viewer), 0);
  assert.equal(scopeQuery(1).items.length, 0);

  // Charge to the configured boundary without creating extra feed snapshots or impressions.
  owner(`WITH policy AS (
    SELECT ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current())->'queryBudget' AS value
  ), settings AS (
    SELECT (value->>'windowSeconds')::integer AS seconds,(value->>'maxRequests')::integer AS maximum
    FROM policy
  )
  INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
  SELECT ${account(viewer)},to_timestamp(floor(extract(epoch FROM statement_timestamp())/seconds)*seconds),maximum
  FROM settings ON CONFLICT(account_id,window_start) DO UPDATE SET requests=excluded.requests;`);
  const limited = scopeQuery(1);
  assert.equal(limited.outcome, 'rate_limited');
  assert(
    Number.isInteger(limited.retryAfterSeconds) &&
      limited.retryAfterSeconds > 0 &&
      limited.retryAfterSeconds <= 3600,
  );
  owner('DELETE FROM ibeseech.discovery_query_budget;');

  const before = actorHint(viewer);
  owner(
    "UPDATE ibeseech.rt_discovery_clock SET scanned_at=now()-interval '75 seconds' WHERE environment='local';",
  );
  await tick();
  await delay(320);
  assert.notDeepEqual(actorHint(viewer), before);

  // Leave a private job queued while a different database process owns dirty admission.
  owner(`DELETE FROM ibeseech.rt_discovery_change; DELETE FROM ibeseech.rt_dirty;
    SELECT ibeseech.rt_discovery_note('local',${account(viewer)},false);`);
  const locked = separateWorker(
    container,
    `BEGIN;
    SELECT pg_advisory_xact_lock(30573,1); SELECT 'admission held'; SELECT pg_sleep(2); COMMIT;`,
    'admission held',
  );
  await locked.ready;
  assert.equal(count(scan(), viewer), 0);
  assert.equal(
    owner('SELECT count(*) FROM ibeseech.rt_discovery_change;'),
    '1',
  );
  await locked.done;
  assert.equal(count(await tick(), viewer), 1);

  // Fill private slots and verify one bounded recovery entry represents the rest.
  owner(`DELETE FROM ibeseech.rt_discovery_change;
    DO $fixture$ BEGIN FOR job IN 1..160 LOOP
      PERFORM ibeseech.rt_discovery_note('local',gen_random_uuid(),true);
    END LOOP; END $fixture$;`);
  assert.equal(
    owner(
      "SELECT count(*) FROM ibeseech.rt_discovery_change WHERE environment='local';",
    ),
    '129',
  );
  assert.equal(
    owner(
      "SELECT count(*) FROM ibeseech.rt_discovery_change WHERE environment='local' AND slot=0;",
    ),
    '1',
  );

  owner('DELETE FROM ibeseech.rt_discovery_change;');
  const insert = `DO $fixture$ BEGIN FOR job IN 1..80 LOOP
    PERFORM ibeseech.rt_discovery_note('local',gen_random_uuid(),true);
  END LOOP; END $fixture$;`;
  await Promise.all([
    separateWorker(container, insert).done,
    separateWorker(container, insert).done,
  ]);
  assert.equal(
    owner(
      "SELECT count(*) FROM ibeseech.rt_discovery_change WHERE environment='local';",
    ),
    '129',
  );

  owner(`DELETE FROM ibeseech.rt_discovery_change; DELETE FROM ibeseech.rt_dirty;
    UPDATE ibeseech.member_accepted_current SET coarse_cell=(SELECT center FROM ibeseech.location_city_reference
      WHERE version='audit-fixture' AND geoname_id=1) WHERE profile_id=${profile(viewer)};
    UPDATE ibeseech.member_profile_privacy SET paused=false,shown=ibeseech.discovery_default_shown()
      WHERE profile_id IN (${profile(viewer)},${profile(subject)});
    DELETE FROM ibeseech.discovery_selected_locations WHERE profile_id=${profile(viewer)};
    DELETE FROM ibeseech.discovery_entitlement_evidence WHERE account_id=${account(viewer)};
    DELETE FROM ibeseech.discovery_query_budget; DELETE FROM ibeseech.rt_discovery_change;`);
}

function separateWorker(container, sql, marker) {
  assert.match(container, /^[a-f0-9]{12,64}$/);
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
  const done = once(worker, 'exit').then(([status]) => assert.equal(status, 0));
  let ready;
  if (marker) {
    ready = Promise.race([
      new Promise((resolve) => {
        let output = '';
        worker.stdout.on('data', (data) => {
          output += data;
          if (output.includes(marker)) resolve();
        });
      }),
      done.then(() => {
        throw new Error('Fixture lock marker was not observed');
      }),
    ]);
  } else {
    worker.stdout.resume();
  }
  worker.stderr.resume();
  worker.stdin.end('SET ROLE ibeseech_migrator;\n' + sql);
  return { ready, done };
}

async function verifyBurst({ owner, addMembers, folder }) {
  owner(addMembers(4, 20));
  const run = (sql) => JSON.parse(owner(sql));
  const viewers =
    run(`SELECT jsonb_agg(jsonb_build_object('sid',s.id,'aid',s.account_id,
    'digest',s.access_digest,'generation',gen_random_uuid(),'discovery',true))
    FROM ibeseech.account_sessions s WHERE s.provider_session_id LIKE 'audit-%';`);
  assert.equal(viewers.length, 20);
  const admissions = owner(
    viewers
      .map(
        (actor) =>
          `SELECT ibeseech.rt_connect('${actor.sid}','${actor.aid}','${actor.digest}','local','${actor.generation}');`,
      )
      .join('\n'),
  )
    .split(/\r?\n/)
    .map((row) => JSON.parse(row));
  assert.equal(admissions.length, 20);
  assert(admissions.every((row) => row.lease));
  const scan = `SELECT * FROM ibeseech.rt_scan_live_discovery('local','${JSON.stringify(viewers)}')`;
  assert.equal(owner(`SELECT count(*) FROM (${scan}) g;`), '20');
  owner(`UPDATE ibeseech.onboarding_drafts d SET answers=jsonb_set(d.answers,'{aboutMe}',to_jsonb('Burst revision'::text))
    FROM ibeseech.member_profiles p JOIN ibeseech.provider_identities i USING(account_id)
    WHERE d.profile_id=p.id AND i.subject IN (SELECT 'audit-'||n FROM generate_series(4,13)n);`);
  assert.equal(
    owner('SELECT count(*) FROM ibeseech.rt_discovery_change'),
    '10',
  );
  await delay(275);
  const samples = [];
  const backlog = [10];
  for (let turn = 0; turn < 3; turn++) {
    const [plan] = run(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${scan};`);
    samples.push({
      executionMs: plan['Execution Time'],
      sharedHits: plan.Plan['Shared Hit Blocks'],
      rows: plan.Plan['Actual Rows'],
    });
    backlog.push(
      Number(owner('SELECT count(*) FROM ibeseech.rt_discovery_change')),
    );
  }
  assert.deepEqual(backlog, [10, 6, 2, 0]);
  assert(samples.every((sample) => sample.rows === 20));
  owner(`SELECT ibeseech.rt_disconnect(p.sid,p.generation)
    FROM jsonb_to_recordset('${JSON.stringify(viewers)}') p(sid uuid,generation uuid);
    DELETE FROM ibeseech.rt_dirty;
    UPDATE ibeseech.accounts SET onboarding_completed_at=NULL WHERE id IN (
      SELECT account_id FROM ibeseech.provider_identities WHERE subject IN (SELECT 'audit-'||n FROM generate_series(4,20)n)
    );`);
  writeFileSync(
    resolve(folder, 'live-discovery-burst.json'),
    JSON.stringify({ viewers: 20, backlog, samples }, null, 2) + '\n',
  );
  console.log(JSON.stringify({ viewers: 20, backlog, samples }));
}
