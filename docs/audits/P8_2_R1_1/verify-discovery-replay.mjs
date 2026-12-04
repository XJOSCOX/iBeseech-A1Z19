import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

export async function verifyDiscoveryReplay({
  folder,
  container,
  owner,
  psql,
  addMembers,
  queries,
  candidatePath,
}) {
  owner(addMembers(1, 20));
  psql('CREATE DATABASE replay_candidate TEMPLATE audit_schema;');
  psql(
    'SET ROLE ibeseech_migrator;\n' + readFileSync(candidatePath, 'utf8'),
    'postgres',
    'replay_candidate',
  );
  const evidence = {};
  const open = (database) => {
    const child = spawn('docker', [
      'exec',
      '-i',
      container,
      'psql',
      '-XqAt',
      '-U',
      'postgres',
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
    ]);
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const done = new Promise((resolve, reject) => {
      let stderr = '';
      child.stderr.setEncoding('utf8').on('data', (s) => (stderr += s));
      child.once('error', reject);
      child.once('close', (code) =>
        code === 0 ? resolve() : reject(new Error(stderr)),
      );
    });
    void done.catch(() => {});
    return { child, lines, done };
  };
  const waitFor = async (read, expected) => {
    const deadline = Date.now() + 10_000;
    do {
      if (read() === expected) return;
      await delay(30);
    } while (Date.now() < deadline);
    throw new Error('Timed out waiting for the local request lock');
  };
  const target =
    "(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-2')";
  const viewer =
    "(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-1')";
  const subjectProfile =
    '(SELECT id FROM ibeseech.member_profiles WHERE account_id=' + target + ')';

  async function queuedRequest(database, request, change) {
    const holder = open(database);
    const waiting = open(database);
    const reply = [];
    let held = false;
    holder.lines.on('line', (line) => {
      if (line === 'ready') held = true;
    });
    waiting.lines.on('line', (line) => reply.push(line));
    try {
      holder.child.stdin.write(`BEGIN; SET LOCAL ROLE ibeseech_migrator;
        DO $$ BEGIN PERFORM ibeseech.lock_session_account(${viewer}); END $$;
        \\echo ready
      `);
      await waitFor(() => held, true);
      waiting.child.stdin.end(`SET application_name='discovery-perf-replay';
      SET ROLE ibeseech_migrator; ${request};`);
      await waitFor(
        () =>
          psql(
            "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='discovery-perf-replay' AND wait_event_type='Lock');",
            'postgres',
            database,
          ),
        't',
      );
      holder.child.stdin.end(change + ' COMMIT;');
      await Promise.all([holder.done, waiting.done]);
    } finally {
      if (holder.child.exitCode === null && !holder.child.stdin.writableEnded)
        holder.child.stdin.end('ROLLBACK;');
      if (waiting.child.exitCode === null) waiting.child.kill();
    }
    return JSON.parse(reply.join('\n'));
  }

  for (const database of ['audit_schema', 'replay_candidate']) {
    const run = (sql) => psql(sql, 'postgres', database);
    const sql = (statement) => run('SET ROLE ibeseech_migrator;\n' + statement);
    const doPage = (call) => JSON.parse(sql(call + ';'));
    const first = doPage(queries.discoveryFirst);
    const id = first.snapshotId;
    assert(id && first.nextKey === 10);
    const ids = (items) => items.map(({ id }) => id);
    const keys = sql(`
      SELECT jsonb_agg(subject_id ORDER BY key) FROM ibeseech.discovery_page_keys
      WHERE snapshot_id='${id}';
    `);
    assert.deepEqual(JSON.parse(keys).slice(0, 10), ids(first.items));
    const expected = JSON.parse(
      sql(`
      SELECT jsonb_agg(account_id ORDER BY sha256(convert_to('${id}'||account_id::text,'UTF8')),account_id)
      FROM ibeseech.provider_identities WHERE subject<>'audit-1';
    `),
    );
    assert.deepEqual(
      JSON.parse(keys),
      expected,
      'Expected the unchanged tie-break with equal synthetic scores',
    );
    const next = queries.discoveryFirst.replace(
      '10,NULL,NULL,NULL)',
      `10,'${id}'::uuid,10,NULL)`,
    );
    const second = doPage(next);
    assert.deepEqual(ids(second.items), expected.slice(10));
    assert.deepEqual(
      doPage(next),
      second,
      'Cursor replay must return the same page',
    );
    assert.equal(
      sql('SELECT count(*) FROM ibeseech.discovery_exposure;'),
      '19',
    );

    // Equal impressions and identical locations isolate the original interest weight.
    const changeInterests = (value) =>
      sql(`UPDATE ibeseech.onboarding_drafts d
      SET answers=jsonb_set(d.answers,'{interests}',to_jsonb('${value}'::text))
      FROM ibeseech.member_profiles p WHERE p.id=d.profile_id AND p.account_id=${target};`);
    changeInterests('sports');
    const weighted = doPage(queries.discoveryFirst);
    assert.equal(
      sql(`SELECT subject_id=${target} FROM ibeseech.discovery_page_keys
        WHERE snapshot_id='${weighted.snapshotId}' ORDER BY key DESC LIMIT 1;`),
      't',
    );
    changeInterests('music');
    sql(
      `UPDATE ibeseech.accounts SET lifecycle='SUSPENDED' WHERE id=${target};`,
    );
    assert.deepEqual(doPage(queries.discoveryDetail).items, []);
    assert.equal(doPage(queries.mediaAuthorization).outcome, 'denied');
    sql(`UPDATE ibeseech.accounts SET lifecycle='ACTIVE' WHERE id=${target};`);
    sql(`UPDATE ibeseech.device_dating_location
      SET coarse_point=extensions.st_geogfromtext('POINT(-97.52 30.28)'),
        approximate_cell_point=extensions.st_geogfromtext('POINT(-97.52 30.28)')
      WHERE profile_id=${subjectProfile};`);
    assert.equal(doPage(queries.discoveryDetail).items.length, 1);
    const afterPreference = await queuedRequest(
      database,
      queries.discoveryDetail,
      `INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
        VALUES(${subjectProfile},1,1,'{"radius":5}');`,
    );
    assert.deepEqual(afterPreference.items, []);
    const reverseQuery = queries.discoveryDetail
      .replaceAll("'audit-1'", "'audit-viewer'")
      .replaceAll("'audit-2'", "'audit-1'")
      .replaceAll("'audit-viewer'", "'audit-2'")
      .replace("lpad('1',64", "lpad('2',64");
    assert.deepEqual(doPage(reverseQuery).items, []);
    assert.equal(doPage(queries.mediaAuthorization).outcome, 'denied');

    // Reproduce a policy commit while a continuation is already waiting.
    // That admitted request retains its observed revision. A later one must
    // reject the same cursor once the new revision is visible.
    const inFlightPolicy = await queuedRequest(
      database,
      next,
      `WITH new_policy AS (
      INSERT INTO ibeseech.discovery_policy_versions(settings,previous_revision,reason)
      SELECT settings,revision,'Synthetic replay publication' FROM ibeseech.discovery_policy_versions
      WHERE revision=ibeseech.discovery_policy_current() RETURNING revision)
      UPDATE ibeseech.discovery_policy_head SET revision=(SELECT revision FROM new_policy);`,
    );
    assert.equal(inFlightPolicy.outcome, 'ok');
    assert.equal(inFlightPolicy.revision, first.revision);
    assert.equal(doPage(next).outcome, 'conflict');
    sql(
      "DELETE FROM ibeseech.discovery_active_markets WHERE environment='local' AND country_code='US';",
    );
    assert.equal(doPage(queries.discoveryFirst).outcome, 'unavailable');
    assert.equal(doPage(queries.mediaAuthorization).outcome, 'denied');
    sql(
      "INSERT INTO ibeseech.discovery_active_markets(environment,country_code) VALUES ('local','US');",
    );

    const subjectSql = (n) =>
      `(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-${n}')`;
    const accountArgs = (n) =>
      `${subjectSql(n)},(SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-${n}'),
        'v1.'||lpad('${n}',64,'0'),'local'`;
    const detail = (actor, subject) =>
      doPage(
        `SELECT ibeseech.discovery_query(${accountArgs(actor)},'{}',NULL,${subjectSql(subject)},10,NULL,NULL,NULL)`,
      ).items[0];
    const paidSearch = (n) =>
      doPage(
        `SELECT ibeseech.discovery_query(${accountArgs(n)},'{"recentlyActive":true}',NULL,NULL,10,NULL,NULL,NULL)`,
      ).outcome;
    assert.equal(paidSearch(1), 'invalid');
    sql(`DELETE FROM ibeseech.dating_preferences WHERE profile_id=${subjectProfile};
      UPDATE ibeseech.device_dating_location SET coarse_point=extensions.st_geogfromtext('POINT(-96.2 30.28)'),
        approximate_cell_point=extensions.st_geogfromtext('POINT(-96.2 30.28)') WHERE profile_id=${subjectProfile};
      INSERT INTO ibeseech.member_location_state(profile_id,dating_mode,home_version,home_city_id,home_market,
        home_point,home_uncertainty_metres,home_confirmed_at,home_evidence_revision)
        SELECT ${subjectProfile},'home',version,geoname_id,market_code,center,3200,statement_timestamp(),0
        FROM ibeseech.location_city_reference WHERE version='audit-fixture' AND geoname_id=1;
      INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
        VALUES(${subjectProfile},1,'audit-fixture',1);
      INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
        VALUES(${subjectSql(2)},'local','gold','development_attestation',now()+interval '1 day'),
          (${subjectSql(4)},'local','platinum','development_attestation',now()+interval '1 day');
    `);
    assert(detail(1, 2), 'Home can match even with far Current evidence');
    const lease = doPage(queries.mediaAuthorization);
    assert.equal(lease.outcome, 'ok');
    const redeem = () =>
      doPage(
        `SELECT ibeseech.discovery_media_redeem(${accountArgs(1)},'${lease.leaseId}')`,
      );
    assert.equal(redeem().outcome, 'ok');
    sql(
      `INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id) VALUES(${target},${viewer});`,
    );
    assert.equal(detail(1, 2), undefined);
    assert.equal(detail(2, 1), undefined);
    assert.equal(redeem().outcome, 'denied');
    assert.equal(doPage(queries.mediaAuthorization).outcome, 'denied');
    sql(
      `DELETE FROM ibeseech.discovery_blocks WHERE blocker_id=${target} AND blocked_id=${viewer};`,
    );

    sql(`UPDATE ibeseech.member_location_state SET dating_mode='current',remote_slot=1,remote_version='audit-fixture',remote_city_id=1
      WHERE profile_id=${subjectProfile};`);
    assert(
      detail(1, 2),
      'Entitled remote origin can match even with far Current evidence',
    );
    assert.equal(paidSearch(2), 'ok');
    assert.equal(paidSearch(4), 'ok');
    const viewerProfile =
      '(SELECT id FROM ibeseech.member_profiles WHERE account_id=' +
      viewer +
      ')';
    // Exercise all nine exact ordered origins, with each authenticated member
    // taking a turn as the viewer. All chosen positions are safely in range.
    sql(`UPDATE ibeseech.device_dating_location l SET coarse_point=c.center,approximate_cell_point=c.center
        FROM ibeseech.location_city_reference c WHERE l.profile_id=${subjectProfile}
          AND c.version='audit-fixture' AND c.geoname_id=1;
      INSERT INTO ibeseech.member_location_state(profile_id,dating_mode,home_version,home_city_id,home_market,
        home_point,home_uncertainty_metres,home_confirmed_at,home_evidence_revision)
        SELECT ${viewerProfile},'home',version,geoname_id,market_code,center,3200,statement_timestamp(),0
        FROM ibeseech.location_city_reference WHERE version='audit-fixture' AND geoname_id=1;
      INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
        VALUES(${viewerProfile},1,'audit-fixture',1);
      INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
        VALUES(${viewer},'local','platinum','development_attestation',now()+interval '1 day');`);
    const useOrigin = (profile, kind) =>
      sql(`UPDATE ibeseech.member_location_state SET
      dating_mode='${kind === 'home' ? 'home' : 'current'}',
      remote_slot=${kind === 'remote' ? '1' : 'NULL'},
      remote_version=${kind === 'remote' ? "'audit-fixture'" : 'NULL'},
      remote_city_id=${kind === 'remote' ? '1' : 'NULL'} WHERE profile_id=${profile};`);
    const origins = [];
    for (const left of ['home', 'current', 'remote']) {
      useOrigin(viewerProfile, left);
      for (const right of ['home', 'current', 'remote']) {
        useOrigin(subjectProfile, right);
        const observed =
          sql(`SELECT a.kind,b.kind FROM ibeseech.location_origin(${viewerProfile},'local',NULL) a
          CROSS JOIN ibeseech.location_origin(${subjectProfile},'local',NULL) b;`);
        assert.equal(observed, `${left}|${right}`);
        for (const [a, b] of [
          [1, 2],
          [2, 1],
        ]) {
          const delivered = detail(a, b);
          assert(delivered);
          if (left !== 'current' || right !== 'current')
            assert.equal(delivered.distanceWithinMiles, undefined);
        }
        origins.push(observed);
      }
    }
    useOrigin(viewerProfile, 'current');
    sql(`UPDATE ibeseech.device_dating_location SET coarse_point=extensions.st_geogfromtext('POINT(-96.2 30.28)'),
      approximate_cell_point=extensions.st_geogfromtext('POINT(-96.2 30.28)') WHERE profile_id=${subjectProfile};`);
    sql(`UPDATE ibeseech.discovery_entitlement_evidence SET revoked_at=statement_timestamp() WHERE account_id=${subjectSql(2)};
      `);
    assert.equal(detail(1, 2), undefined);
    assert.equal(paidSearch(2), 'invalid');
    const photoIssuer = 'f0000000-7000-4000-8000-000000000001';
    const identityIssuer = 'f0000000-7000-4000-8000-000000000002';
    sql(`DELETE FROM ibeseech.member_location_state WHERE profile_id=${subjectProfile};
      UPDATE ibeseech.device_dating_location l SET coarse_point=c.center,approximate_cell_point=c.center
        FROM ibeseech.location_city_reference c WHERE l.profile_id=${subjectProfile}
          AND c.version='audit-fixture' AND c.geoname_id=1;
      UPDATE ibeseech.onboarding_drafts d SET answers=answers||'{"sex":"man","datingPreference":"women"}'
        FROM ibeseech.member_profiles p WHERE p.id=d.profile_id AND p.account_id IN (${subjectSql(3)},${subjectSql(4)});
      INSERT INTO ibeseech.verification_trusted_issuers(id,environment,level)
      VALUES ('${photoIssuer}','local','photo'),('${identityIssuer}','local','identity');`);
    for (const member of [3, 4, 5, 6]) {
      for (const level of [4, 6].includes(member)
        ? ['photo', 'identity']
        : ['photo']) {
        const approval =
          doPage(`SELECT ibeseech.verification_record_approval('local',${subjectSql(member)},
          '${level === 'photo' ? photoIssuer : identityIssuer}','${level}',sha256(convert_to('${member}-${level}','UTF8')),
          now()-interval '1 hour',${level === 'photo' ? 'NULL' : "now()+interval '6 months'"},NULL,NULL,NULL,gen_random_uuid())`);
        assert(approval.id);
      }
    }
    const cohorts = [];
    const viewerCohort = [1, 3, 4];
    const subjectCohort = [2, 5, 6];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) {
        const delivered = detail(viewerCohort[i], subjectCohort[j]);
        assert.equal(Boolean(delivered), (i === 0) === (j === 0));
        if (delivered) {
          assert.equal(delivered.photoVerified, j >= 1);
          assert.equal(delivered.identityVerified, j === 2);
        }
        cohorts.push(Boolean(delivered));
      }
    sql(`INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,verified_only,paused,shown,last_operation,results_identity_only)
      SELECT id,1,1,'standard',account_id=${subjectSql(5)},false,ibeseech.discovery_default_shown(),gen_random_uuid(),account_id=${subjectSql(3)}
      FROM ibeseech.member_profiles WHERE account_id IN (${subjectSql(3)},${subjectSql(5)})
      ON CONFLICT(profile_id) DO UPDATE SET verified_only=excluded.verified_only,results_identity_only=excluded.results_identity_only;`);
    assert.equal(detail(3, 5), undefined);
    assert(detail(3, 6));
    assert(detail(4, 5));
    sql(`UPDATE ibeseech.member_profile_privacy SET results_identity_only=false
      WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id=${subjectSql(3)});`);
    assert.equal(
      detail(3, 5),
      undefined,
      'Subject inbound Level 2 remains effective independently',
    );
    sql(`UPDATE ibeseech.member_profile_privacy SET verified_only=false,paused=true
      WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id=${subjectSql(5)});`);
    assert.equal(detail(4, 5), undefined);

    evidence[database] = {
      rankedProfiles: expected.length,
      pageSizes: [first.items.length, second.items.length],
      impressions: 19,
      replayStable: true,
      weightedRanking: true,
      restrictedAccountDenial: true,
      reciprocalBlockAndLeaseDenial: true,
      reciprocalRadiusCommit: true,
      deniedMedia: true,
      inFlightPolicyRevisionStable: true,
      stalePolicyCursor: 'conflict',
      marketDenial: true,
      farCurrentWithHomeAndRemote: true,
      orderedOrigins: origins,
      entitlementAndPrivacyParity: true,
      cohorts,
      profiles: [...first.items, ...second.items].sort((a, b) =>
        a.id.localeCompare(b.id),
      ),
    };
  }
  assert.deepEqual(evidence.audit_schema, evidence.replay_candidate);
  delete evidence.audit_schema.profiles;
  delete evidence.replay_candidate.profiles;
  writeFileSync(
    resolve(folder, 'replay.json'),
    JSON.stringify(evidence, null, 2) + '\n',
  );
}
