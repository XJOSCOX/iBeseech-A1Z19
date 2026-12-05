import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyPersistentLocation } from '../RT_LOC/database.mjs';
import { verifyApplications } from '../RT_2/applications.mjs';

export async function verifyLiveDiscovery(fixture) {
  const { owner, addMembers, folder, priorLocation } = fixture;
  if (process.env.IBESEECH_RT4_FOCUSED === '1') {
    if (!priorLocation) owner(addMembers(1, 2));
    owner(
      "UPDATE ibeseech.member_accepted_current SET observed_at=now()-interval '365 days', " +
        "accepted_at=now()-interval '365 days', evidence_expires_at=now()-interval '364 days'; " +
        'DELETE FROM ibeseech.device_dating_location;',
    );
  } else {
    await verifyPersistentLocation({ ...fixture, skipApplications: true });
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

async function verifyBurst({ owner, addMembers, folder }) {
  owner(addMembers(4, 20));
  const run = (sql) => JSON.parse(owner(sql));
  const viewers =
    run(`SELECT jsonb_agg(jsonb_build_object('sid',s.id,'aid',s.account_id,
    'digest',s.access_digest,'generation',gen_random_uuid(),'discovery',true))
    FROM ibeseech.account_sessions s WHERE s.provider_session_id LIKE 'audit-%';`);
  assert.equal(viewers.length, 20);
  for (const actor of viewers) {
    assert(
      run(
        `SELECT ibeseech.rt_connect('${actor.sid}','${actor.aid}','${actor.digest}','local','${actor.generation}');`,
      ).lease,
    );
  }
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
