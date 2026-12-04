import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import process from 'node:process';

const migrationName = '20261202000800_protected_location_management';

export async function verifyLocationManagement({
  names,
  migration,
  container,
  owner,
  member,
  args,
  query,
  issue,
  redeem,
  tester,
  partner,
  profile,
  clean,
  upgraded,
  fingerprint,
}) {
  assert.equal(names.indexOf(migrationName), 48);
  const before = fingerprint(upgraded);
  const originalEvidence = (db) =>
    owner(
      `
    SELECT profile_id,version,city_id,observed_at,expires_at,region_code,precise_point,coarse_point
    FROM ibeseech.device_dating_location ORDER BY profile_id;`,
      db,
    );
  const evidenceBefore = originalEvidence(upgraded);
  for (const db of [clean, upgraded]) {
    owner(migration(migrationName), db);
    assert.equal(
      owner('SELECT count(*) FROM ibeseech.member_location_state;', db),
      '0',
    );
    assert.equal(
      owner(
        `SELECT count(*) FROM pg_class WHERE oid IN
      ('ibeseech.member_location_state'::regclass,'ibeseech.location_challenges'::regclass,
      'ibeseech.location_request_budget'::regclass,'ibeseech.location_choice_operations'::regclass,
      'ibeseech.location_policy_versions'::regclass,'ibeseech.location_policy_drafts'::regclass)
      AND relrowsecurity AND relforcerowsecurity;`,
        db,
      ),
      '6',
    );
    for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
      assert.equal(
        owner(
          `SELECT has_table_privilege('${role}','ibeseech.member_location_state','SELECT'),
        has_function_privilege('${role}','ibeseech.location_origin(uuid,text,integer)','EXECUTE'),
        has_function_privilege('${role}','ibeseech.purge_member_location(uuid)','EXECUTE');`,
          db,
        ),
        'f|f|f',
      );
    }
  }
  assert.equal(originalEvidence(upgraded), evidenceBefore);
  assert.equal(fingerprint(upgraded), before);
  const marketMigration = '20261203000100_market_management';
  assert.equal(names.indexOf(marketMigration), 49);
  for (const db of [clean, upgraded]) {
    const registry = () =>
      owner(
        'SELECT * FROM ibeseech.discovery_active_markets ORDER BY environment,country_code;',
        db,
      );
    const originalRegistry = registry();
    owner(migration(marketMigration), db);
    assert.equal(registry(), originalRegistry);
    assert.equal(
      owner(
        `
      SELECT count(*) FROM pg_class
      WHERE oid IN ('ibeseech.market_drafts'::regclass,'ibeseech.market_publications'::regclass)
        AND relrowsecurity AND relforcerowsecurity;`,
        db,
      ),
      '2',
    );
    for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
      assert.equal(
        owner(
          `
        SELECT has_table_privilege('${role}','ibeseech.discovery_active_markets','INSERT'),
          has_table_privilege('${role}','ibeseech.market_drafts','SELECT'),
          has_function_privilege('${role}','ibeseech.staff_market_configuration(text,text,text,jsonb)','EXECUTE');`,
          db,
        ),
        'f|f|f',
      );
    }
  }
  assert.equal(fingerprint(upgraded), before);
  assert.equal(originalEvidence(upgraded), evidenceBefore);
  owner(
    "INSERT INTO ibeseech.discovery_active_markets(environment,country_code) VALUES('local','US') ON CONFLICT DO NOTHING;",
  );
  const command = (actor, action, payload = {}, op = randomUUID()) =>
    `SELECT ibeseech.member_location_command(${args(actor)},'fixture1','${op}','${action}','${JSON.stringify(payload)}');`;
  const call = (...input) => JSON.parse(member(command(...input)));
  const makeChallenge = (actor, op, renew = false, precision = 'precise') =>
    call(actor, 'challenge', { precision, renew }, op);
  const makeProof = (
    challenge,
    coords = { latitudeE5: 3027000, longitudeE5: -9774000 },
  ) => ({
    challenge,
    fixAgeMs: 0,
    accuracyMetres: 50,
    ...coords,
  });
  assert.equal(call(tester, 'state').location.current.state, 'saved');
  assert.equal(call(tester, 'state').location.home, null);
  assert.equal(
    call({ ...tester, digest: partner.digest }, 'state').outcome,
    'denied',
  );
  assert.equal(
    owner(`SELECT ibeseech.location_is_fresh(2::smallint,'2026-01-01 00:00 UTC','2026-01-02 00:00 UTC',15,'2026-01-01 00:29:59.999 UTC'),
    ibeseech.location_is_fresh(2::smallint,'2026-01-01 00:00 UTC','2026-01-02 00:00 UTC',15,'2026-01-01 00:30 UTC'),
    ibeseech.location_is_fresh(2::smallint,'2026-01-01 00:00 UTC','2026-01-02 00:00 UTC',15,'2026-01-02 00:00 UTC'),
    ibeseech.location_is_fresh(1::smallint,'2026-01-01 00:00 UTC','2026-01-02 00:00 UTC',15,'2026-01-01 00:00 UTC');`),
    't|f|f|t',
  );
  assert.equal(
    owner(`SELECT ibeseech.location_trip_transition(false,50*1609.344,52*1609.344,50),
    ibeseech.location_trip_transition(false,49*1609.344,52*1609.344,50),
    ibeseech.location_trip_transition(true,38*1609.344,40*1609.344,50),
    ibeseech.location_trip_transition(true,39*1609.344,41*1609.344,50);`),
    't|f|f|t',
  );

  const operation = randomUUID();
  const first = makeChallenge(tester, operation);
  assert.equal(first.outcome, 'ok');
  assert.equal(makeChallenge(tester, operation).challenge, first.challenge);
  assert.equal(
    call(partner, 'submit', makeProof(first.challenge), operation).outcome,
    'challenge_expired',
  );
  const firstProof = makeProof(first.challenge);
  const accepted = call(tester, 'submit', firstProof, operation);
  assert.equal(accepted.outcome, 'ok');
  assert.equal(accepted.location.current.state, 'fresh');
  const replay = call(tester, 'submit', firstProof, operation);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.location.revisions, accepted.location.revisions);
  assert.equal(
    call(tester, 'submit', { ...firstProof, longitudeE5: -9775000 }, operation)
      .outcome,
    'conflict',
  );

  const legacy = (actor, field, payload) =>
    JSON.parse(
      member(
        `SELECT ibeseech.dating_preferences_with_location(${args(actor)},1,'${randomUUID()}',0,
      '${field}','${JSON.stringify(payload)}','fixture1');`,
      ),
    );
  const legacyChallenge = legacy(partner, 'deviceChallenge', 'explicit');
  assert.ok(legacyChallenge.challenge);
  const legacyRefreshed = legacy(partner, 'deviceFix', {
    challenge: legacyChallenge.challenge,
    capturedAtMs: Date.now(),
    latitudeE5: 3027000,
    longitudeE5: -9774000,
  });
  assert.equal(legacyRefreshed.deviceCity.code, '1');
  assert.ok(legacy(partner, 'deviceChallenge', 'automatic').challenge);

  const initial = accepted.location.revisions;
  const deferred = call(tester, 'deferHome', {
    choiceRevision: initial.choice,
  });
  assert.equal(deferred.location.homeDeferred, true);
  const confirmed = call(tester, 'confirmHome', {
    choiceRevision: deferred.location.revisions.choice,
    currentRevision: initial.current,
    tripRevision: initial.trip,
  });
  assert.equal(confirmed.outcome, 'ok');
  assert.equal(confirmed.location.home.area, 'Fixture One');
  assert.equal(confirmed.location.homeDeferred, false);
  assert.equal(JSON.stringify(confirmed).includes('-97.74'), false);

  const secondSession = {
    ...tester,
    session: randomUUID(),
    digest: `v1.${'b'.repeat(64)}`,
  };
  owner(`INSERT INTO ibeseech.account_sessions(id,account_id,identity_id,provider_session_id,original_method,
    environment,state,created_at,last_seen_at,expires_at,access_digest,refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
    SELECT '${secondSession.session}',account_id,identity_id,'location-second','PASSWORD',environment,state,created_at,last_seen_at,
      expires_at,'${secondSession.digest}',refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline
    FROM ibeseech.account_sessions WHERE id='${tester.session}';`);
  assert.deepEqual(
    call(secondSession, 'state').location.home,
    confirmed.location.home,
  );
  assert.equal(
    call(secondSession, 'clear', { reason: 'permission' }).location.current
      .state,
    'fresh',
  );

  const staleId = randomUUID();
  const stale = makeChallenge(secondSession, staleId);
  assert.equal(stale.outcome, 'ok');
  const travelOp = randomUUID();
  const travel = makeChallenge(tester, travelOp);
  assert.equal(travel.outcome, 'ok');
  owner(`UPDATE ibeseech.location_market_reference SET boundary=extensions.st_multi(
    extensions.st_geomfromtext('POLYGON((-99 29,-96 29,-96 32,-99 32,-99 29))',4326))
    WHERE version='fixture1';
    INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
      VALUES ('fixture1',2,'US-TX','Fixture Two',extensions.st_setsrid(extensions.st_makepoint(-97.74,31.55),4326)::extensions.geography);`);
  const travelled = call(
    tester,
    'submit',
    makeProof(travel.challenge, { latitudeE5: 3150000, longitudeE5: -9774000 }),
    travelOp,
  );
  assert.equal(travelled.outcome, 'ok');
  assert.ok(travelled.location.trip);
  assert.equal(travelled.location.dating.kind, 'home');
  assert.equal(
    call(secondSession, 'submit', makeProof(stale.challenge), staleId).outcome,
    'conflict',
  );
  const travelChoice = {
    choiceRevision: travelled.location.revisions.choice,
    tripRevision: travelled.location.revisions.trip,
    currentRevision: travelled.location.revisions.current,
    mode: 'current',
  };
  assert.equal(call(secondSession, 'chooseTrip', travelChoice).outcome, 'ok');
  assert.equal(call(tester, 'state').location.dating.kind, 'current');

  const originalTrip = call(tester, 'state').location;
  const keptHome = call(secondSession, 'chooseTrip', {
    choiceRevision: originalTrip.revisions.choice,
    currentRevision: originalTrip.revisions.current,
    tripRevision: originalTrip.revisions.trip,
    mode: 'home',
  }).location;
  const policyRevision = (revision, overrides, source = null) =>
    owner(`INSERT INTO ibeseech.location_policy_versions(environment,revision,settings,action,source_revision)
      VALUES('local',${revision},ibeseech.location_policy_default() || '${JSON.stringify(overrides)}',
        '${source === null ? 'publish' : 'rollback'}',${source ?? 'NULL'});`);
  for (const [revision, overrides, source] of [
    [2, { coldLaunch: false, defaultMode: 'current' }, null],
    [3, {}, 1],
  ]) {
    policyRevision(revision, overrides, source);
    const unchanged = call(tester, 'state').location;
    assert.equal(unchanged.dating.kind, 'home');
    assert.equal(unchanged.trip.choice, 'home');
    assert.equal(unchanged.revisions.trip, keptHome.revisions.trip);
  }

  policyRevision(4, { travelDetection: false });
  assert.equal(call(tester, 'state').location.dating.kind, 'current');
  assert.equal(call(tester, 'state').location.trip, null);
  const beforeResumeOp = randomUUID();
  const beforeResumeProof = makeChallenge(secondSession, beforeResumeOp);
  owner(`UPDATE ibeseech.location_challenges SET issued_at=statement_timestamp()-interval '20 seconds'
    WHERE operation_id='${beforeResumeOp}';
    UPDATE ibeseech.device_dating_location SET observed_at=statement_timestamp()-interval '30 seconds'
      WHERE profile_id=${profile(tester)};`);
  policyRevision(5, {}, 1);
  assert.equal(call(tester, 'state').location.dating.kind, 'current');
  assert.equal(call(tester, 'state').location.trip, null);
  const preActivation = call(
    secondSession,
    'submit',
    {
      ...makeProof(beforeResumeProof.challenge, {
        latitudeE5: 3150000,
        longitudeE5: -9774000,
      }),
      fixAgeMs: 10000,
    },
    beforeResumeOp,
  );
  assert.equal(preActivation.outcome, 'ok');
  assert.equal(preActivation.location.trip, null);
  assert.equal(
    call(secondSession, 'chooseTrip', {
      choiceRevision: keptHome.revisions.choice,
      currentRevision: keptHome.revisions.current,
      tripRevision: keptHome.revisions.trip,
      mode: 'home',
    }).outcome,
    'conflict',
  );
  const resumedOp = randomUUID();
  const resumedChallenge = makeChallenge(secondSession, resumedOp);
  const resumed = call(
    secondSession,
    'submit',
    makeProof(resumedChallenge.challenge, {
      latitudeE5: 3150000,
      longitudeE5: -9774000,
    }),
    resumedOp,
  );
  assert.equal(resumed.outcome, 'ok');
  assert.equal(resumed.location.dating.kind, 'home');
  assert.equal(resumed.location.trip.choice, 'home');
  assert.ok(resumed.location.revisions.current > keptHome.revisions.current);

  // Contend for the same account lock on two connections. Only the first
  // distinct mutation using that choice revision may be accepted.
  function concurrent(sql) {
    return new Promise((resolve, reject) => {
      const child = execFile(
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
          clean,
          '-v',
          'ON_ERROR_STOP=1',
        ],
        (error, stdout) => {
          if (error) reject(error);
          else resolve(JSON.parse(stdout.trim()));
        },
      );
      child.stdin.end('SET ROLE ibeseech_runtime;\n' + sql);
    });
  }
  const beforeRace = call(tester, 'state').location.revisions;
  const pair = await Promise.all([
    concurrent(
      command(tester, 'setMode', {
        choiceRevision: beforeRace.choice,
        mode: 'home',
      }),
    ),
    concurrent(
      command(secondSession, 'setMode', {
        choiceRevision: beforeRace.choice,
        mode: 'current',
      }),
    ),
  ]);
  assert.deepEqual(pair.map((result) => result.outcome).sort(), [
    'conflict',
    'ok',
  ]);

  const returnOp = randomUUID();
  const returnProof = makeChallenge(tester, returnOp);
  assert.equal(returnProof.outcome, 'ok');
  const returned = call(
    tester,
    'submit',
    makeProof(returnProof.challenge),
    returnOp,
  );
  assert.equal(returned.outcome, 'ok');
  assert.equal(returned.location.trip, null);
  assert.deepEqual(returned.location.home, confirmed.location.home);

  owner(
    `DELETE FROM ibeseech.location_request_budget WHERE profile_id=${profile(tester)};`,
  );
  const relocationOp = randomUUID();
  const relocationChallenge = makeChallenge(tester, relocationOp);
  const relocationFix = call(
    tester,
    'submit',
    makeProof(relocationChallenge.challenge, {
      latitudeE5: 3155000,
      longitudeE5: -9774000,
    }),
    relocationOp,
  );
  const revisions = relocationFix.location.revisions;
  const relocation = call(tester, 'relocateHome', {
    choiceRevision: revisions.choice,
    currentRevision: revisions.current,
    tripRevision: revisions.trip,
  });
  assert.equal(relocation.location.home.area, 'Fixture Two');
  assert.equal(relocation.location.trip, null);
  assert.equal(
    owner(`SELECT count(*) FROM ibeseech.authorization_audit
    WHERE operation IN ('location.confirmHome','location.relocateHome')
      AND object_id=${profile(tester)} AND outcome='allowed';`),
    '2',
  );
  assert.equal(
    owner("SELECT ibeseech.authorization_verify_audit('local');"),
    't',
  );

  const expiredOp = randomUUID();
  const hanging = makeChallenge(secondSession, expiredOp);
  assert.equal(hanging.outcome, 'ok');
  owner(`UPDATE ibeseech.location_challenges SET issued_at=statement_timestamp()-interval '91 seconds'
    WHERE operation_id='${expiredOp}';`);
  const renewed = makeChallenge(secondSession, expiredOp, true);
  assert.equal(renewed.outcome, 'ok');
  assert.notEqual(renewed.challenge, hanging.challenge);
  owner(`UPDATE ibeseech.location_challenges SET issued_at=statement_timestamp()-interval '91 seconds'
    WHERE operation_id='${expiredOp}';`);
  assert.equal(
    makeChallenge(secondSession, expiredOp, true).outcome,
    'challenge_expired',
  );

  owner(
    `DELETE FROM ibeseech.location_request_budget WHERE profile_id=${profile(tester)};`,
  );
  for (let n = 0; n < 4; n++)
    assert.equal(makeChallenge(tester, randomUUID()).outcome, 'ok');
  const limited = makeChallenge(tester, randomUUID());
  assert.equal(limited.outcome, 'rate_limited');
  assert.ok(limited.retryAfterSeconds > 0 && limited.retryAfterSeconds <= 60);
  assert.equal(makeChallenge(secondSession, randomUUID()).outcome, 'ok');
  owner(`INSERT INTO ibeseech.location_request_budget(profile_id,session_id,kind,charged_at)
    SELECT ${profile(tester)},gen_random_uuid(),'issue',now() FROM generate_series(1,7);`);
  assert.equal(
    makeChallenge(secondSession, randomUUID()).outcome,
    'rate_limited',
  );

  owner(`
    DELETE FROM ibeseech.dating_preferences WHERE profile_id IN (${profile(tester)},${profile(partner)});
    DELETE FROM ibeseech.discovery_query_budget WHERE account_id IN ('${tester.id}','${partner.id}');
    UPDATE ibeseech.device_dating_location SET city_id=1,region_code=NULL,
      precise_point=(SELECT center FROM ibeseech.location_city_reference WHERE version='fixture1' AND geoname_id=1),
      proof_version=2,accuracy_metres=100,observed_at=statement_timestamp(),expires_at=statement_timestamp()+interval '24 hours'
      WHERE profile_id IN (${profile(tester)},${profile(partner)});
    INSERT INTO ibeseech.discovery_active_markets(environment,country_code) VALUES('local','US') ON CONFLICT DO NOTHING;
    INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
      VALUES('${tester.id}','local','gold','development_attestation',now()+interval '1 day'),
        ('${partner.id}','local','platinum','development_attestation',now()+interval '1 day');
    INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
      VALUES(${profile(tester)},1,'fixture1',1),(${profile(partner)},1,'fixture1',1);
    INSERT INTO ibeseech.member_location_state(profile_id,home_version,home_city_id,home_market,home_point,
      home_uncertainty_metres,home_confirmed_at,home_evidence_revision)
      SELECT l.profile_id,'fixture1',1,'US-TX',l.precise_point,3200,now(),0 FROM ibeseech.device_dating_location l
      WHERE l.profile_id IN (${profile(tester)},${profile(partner)})
      ON CONFLICT (profile_id) DO UPDATE SET home_version='fixture1',home_city_id=1,home_market='US-TX',
        home_point=excluded.home_point,home_uncertainty_metres=3200,trip_open=false,trip_choice=NULL;
  `);
  const fixtureOrigin = (actor, kind) =>
    owner(`
    UPDATE ibeseech.member_location_state SET dating_mode='${kind === 'home' ? 'home' : 'current'}',
      remote_slot=${kind === 'remote' ? '1' : 'NULL'},remote_version=${kind === 'remote' ? "'fixture1'" : 'NULL'},
      remote_city_id=${kind === 'remote' ? `(SELECT city_id FROM ibeseech.discovery_selected_locations WHERE profile_id=${profile(actor)} AND slot=1)` : 'NULL'} WHERE profile_id=${profile(actor)};`);
  const state = call(tester, 'state').location;
  const activated = call(tester, 'setRemoteSlot', {
    slot: 1,
    currentRevision: state.revisions.current,
    choiceRevision: state.revisions.choice,
  });
  assert.equal(activated.outcome, 'ok');
  assert.equal(activated.location.dating.kind, 'remote');
  assert.equal(call(tester, 'state').location.remoteSlots, 1);
  assert.equal(call(partner, 'state').location.remoteSlots, 10);
  const invalidPolicy = owner(`SELECT
    ibeseech.location_policy_valid(ibeseech.location_policy_default()),
    ibeseech.location_policy_valid(ibeseech.location_policy_default() || '{"backgroundTracking":true}'),
    ibeseech.location_policy_valid(ibeseech.location_policy_default() || '{"foregroundMinutes":4}'),
    ibeseech.location_policy_valid(ibeseech.location_policy_default() || '{"travelMiles":1000}');`);
  assert.equal(invalidPolicy, 't|f|f|f');
  const kinds = ['current', 'home', 'remote'];
  for (const left of kinds) {
    for (const right of kinds) {
      fixtureOrigin(tester, left);
      fixtureOrigin(partner, right);
      assert.equal(
        owner(`SELECT v.kind,s.kind,p.within_radius FROM
        ibeseech.location_origin(${profile(tester)},'local',NULL) v
        CROSS JOIN ibeseech.location_origin(${profile(partner)},'local',NULL) s
        CROSS JOIN ibeseech.discovery_proximity(${profile(tester)},${profile(partner)},'local',NULL) p;`),
        `${left}|${right}|t`,
      );
      for (const [viewer, candidate] of [
        [tester, partner],
        [partner, tester],
      ]) {
        const response = query(viewer, { detail: candidate });
        assert.equal(response.outcome, 'ok', `${left}/${right}`);
        assert.equal(response.items[0]?.id, candidate.id, `${left}/${right}`);
        if (left !== 'current' || right !== 'current')
          assert.equal(response.items[0].distanceWithinMiles, undefined);
      }
    }
  }
  const remotePair = query(tester, { filters: { distance: 200 } });
  assert.ok(remotePair.items.every((item) => item.id !== partner.id));
  const cursor = query(tester, { size: 1 });
  if (cursor.snapshotId) {
    fixtureOrigin(tester, 'current');
    assert.equal(
      query(tester, {
        size: 1,
        snapshot: cursor.snapshotId,
        key: cursor.nextKey,
      }).outcome,
      'conflict',
    );
    fixtureOrigin(tester, 'remote');
  }
  // Synthetic adjacent markets exercise both member orders while remaining
  // inside radius. An unrelated environment cannot authorize the same country.
  owner(`
    UPDATE ibeseech.location_market_reference SET boundary=extensions.st_multi(
      extensions.st_makeenvelope(-99,29,-97.73,32,4326)) WHERE version='fixture1' AND market_code='US-TX';
    INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
      VALUES('fixture1','CA-FIXTURE',extensions.st_multi(extensions.st_makeenvelope(-97.73,29,-96,32,4326)));
    INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
      VALUES('fixture1',3,'CA-FIXTURE','Synthetic other market',extensions.st_geogfromtext('POINT(-97.72 30.27)'));
    UPDATE ibeseech.device_dating_location SET city_id=3,
      precise_point=extensions.st_geogfromtext('POINT(-97.72 30.27)')
      WHERE profile_id=${profile(partner)};
    UPDATE ibeseech.member_location_state SET home_city_id=3,home_market='CA-FIXTURE',
      home_point=extensions.st_geogfromtext('POINT(-97.72 30.27)') WHERE profile_id=${profile(partner)};
    UPDATE ibeseech.discovery_selected_locations SET city_id=3 WHERE profile_id=${profile(partner)};
    INSERT INTO ibeseech.discovery_active_markets(environment,country_code)
      VALUES('development','CA'),('local','CA');
    DELETE FROM ibeseech.discovery_query_budget WHERE account_id IN ('${tester.id}','${partner.id}');
  `);
  fixtureOrigin(tester, 'home');
  fixtureOrigin(partner, 'home');
  assert.equal(query(tester, { detail: partner }).items[0]?.id, partner.id);
  const marketLease = issue(tester, partner);
  assert.equal(marketLease.outcome, 'ok');
  const marketCursor = query(tester, { size: 1 });
  assert.ok(marketCursor.snapshotId && marketCursor.nextKey);
  owner(`UPDATE ibeseech.discovery_page_keys SET key=99
    WHERE snapshot_id='${marketCursor.snapshotId}' AND subject_id='${partner.id}';
    DELETE FROM ibeseech.discovery_active_markets WHERE environment='local' AND country_code='CA';`);
  const continued = query(tester, {
    size: 1,
    snapshot: marketCursor.snapshotId,
    key: marketCursor.nextKey,
  });
  assert.equal(continued.outcome, 'ok');
  assert.ok(continued.items.every((item) => item.id !== partner.id));
  assert.equal(redeem(tester, marketLease).outcome, 'denied');

  for (const left of kinds) {
    fixtureOrigin(tester, left);
    for (const right of kinds) {
      fixtureOrigin(partner, right);
      assert.equal(call(partner, 'state').location.dating.kind, null);
      assert.deepEqual(query(tester, { detail: partner }).items, []);
      assert.equal(query(partner, { detail: tester }).outcome, 'unavailable');
    }
  }
  assert.equal(issue(tester, partner).outcome, 'denied');
  const searched = query(tester, { filters: { age: [18, 99] } });
  assert.equal(searched.outcome, 'ok');
  assert.ok(searched.items.every((item) => item.id !== partner.id));
  assert.equal(
    JSON.parse(
      member(`SELECT ibeseech.discovery_capabilities(${args(partner)});`),
    ).locationReady,
    false,
  );
  assert.equal(
    JSON.parse(
      member(
        `SELECT ibeseech.discovery_query(${args(partner)},'{}',1,NULL,10,NULL,NULL,NULL);`,
      ),
    ).outcome,
    'invalid',
  );

  // An inactive preferred origin may fall back to an independently authorized
  // Current origin. Conversely, a qualifying fix abroad can support active Home.
  fixtureOrigin(partner, 'home');
  owner(`UPDATE ibeseech.device_dating_location SET city_id=1,
    precise_point=extensions.st_geogfromtext('POINT(-97.74 30.27)') WHERE profile_id=${profile(partner)};`);
  assert.equal(call(partner, 'state').location.dating.kind, 'current');
  fixtureOrigin(partner, 'remote');
  owner(
    `UPDATE ibeseech.member_location_state SET remote_city_id=3 WHERE profile_id=${profile(partner)};`,
  );
  assert.equal(call(partner, 'state').location.dating.kind, 'current');
  fixtureOrigin(partner, 'home');
  owner(`UPDATE ibeseech.device_dating_location SET city_id=3,
    precise_point=extensions.st_geogfromtext('POINT(-97.72 30.27)') WHERE profile_id=${profile(partner)};
    UPDATE ibeseech.member_location_state SET home_city_id=1,home_market='US-TX',
    home_point=extensions.st_geogfromtext('POINT(-97.74 30.27)') WHERE profile_id=${profile(partner)};`);
  assert.equal(call(partner, 'state').location.dating.kind, 'home');
  assert.equal(query(partner, { detail: tester }).items[0]?.id, tester.id);
  owner(
    "INSERT INTO ibeseech.discovery_active_markets(environment,country_code) VALUES('local','CA');",
  );
  if (process.env.P82_BUILD12_FIXTURE_DIST) {
    const { verifyLocationRollout } =
      await import('../../apps/api/tests/fixtures/location-rollout.mjs');
    await verifyLocationRollout({
      legacyDirectory: process.env.P82_BUILD12_FIXTURE_DIST,
      sql: member,
      owner: {
        accountId: partner.id,
        id: partner.session,
        accessDigest: partner.digest,
        environment: 'local',
      },
      location: 'fixture1',
      effectiveOrigin: () => call(partner, 'state').location.dating,
    });
    process.stdout.write(
      'Exact Build 12 → Build 13 → Build 12 → Build 13 HTTP and migrated database rehearsal passed.\n',
    );
  }
  const lease = issue(tester, partner);
  assert.equal(lease.outcome, 'ok');
  owner(`UPDATE ibeseech.device_dating_location SET expires_at=statement_timestamp()-interval '1 second',
    observed_at=statement_timestamp()-interval '1 day' WHERE profile_id=${profile(partner)};`);
  assert.deepEqual(query(tester, { detail: partner }).items, []);
  assert.equal(redeem(tester, lease).outcome, 'denied');
  owner('SELECT ibeseech.cleanup_device_dating_location();');
  assert.equal(
    owner(
      `SELECT count(*) FROM ibeseech.device_dating_location WHERE profile_id=${profile(partner)};`,
    ),
    '0',
  );

  const coarseMigration = '20261203000200_approximate_foreground_location';
  assert.equal(names.indexOf(coarseMigration), 50);
  const geographyIndexMigration =
    '20261203000300_location_market_geography_index';
  assert.equal(names.indexOf(geographyIndexMigration), 51);
  const savedChoices = () =>
    owner('SELECT * FROM ibeseech.member_location_state ORDER BY profile_id;');
  const savedChoicesBefore = savedChoices();
  const beforeCoarsening = fingerprint(upgraded, ['device_dating_location']);
  const priorCurrent = () =>
    owner(
      'SELECT profile_id,version,observed_at,expires_at,evidence_session FROM ibeseech.device_dating_location ORDER BY profile_id;',
    );
  const priorCurrentBefore = priorCurrent();
  for (const db of [clean, upgraded]) {
    owner(migration(coarseMigration), db);
    const beforeIndex = fingerprint(db);
    owner(migration(geographyIndexMigration), db);
    assert.equal(fingerprint(db), beforeIndex);
    assert.equal(
      owner(
        `SELECT i.indisvalid AND i.indisready AND am.amname='gist'
        FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
        JOIN pg_am am ON am.oid=c.relam
        WHERE c.oid='ibeseech.location_market_boundary_geography_gist'::regclass;`,
        db,
      ),
      't',
    );
    assert.equal(
      owner(
        'SELECT count(*) FROM ibeseech.device_dating_location WHERE precise_point IS NOT NULL;',
        db,
      ),
      '0',
    );
    assert.equal(
      owner(
        "SELECT has_function_privilege('ibeseech_runtime','ibeseech.location_coarse_market(text,extensions.geography,double precision)','EXECUTE');",
        db,
      ),
      'f',
    );
  }
  assert.equal(
    fingerprint(upgraded, ['device_dating_location']),
    beforeCoarsening,
  );
  assert.equal(savedChoices(), savedChoicesBefore);
  assert.equal(priorCurrent(), priorCurrentBefore);
  assert.equal(
    owner(
      "SELECT ibeseech.location_coarse_market('fixture1',extensions.st_geogfromtext('POINT(-97.73 30.27)'),3200) IS NULL;",
    ),
    't',
  );
  assert.equal(call(tester, 'state').location.current.state, 'unavailable');
  owner(`UPDATE ibeseech.location_market_reference SET boundary=extensions.st_multi(
    extensions.st_makeenvelope(-99,29,-97,32,4326)) WHERE version='fixture1' AND market_code='US-TX';
    UPDATE ibeseech.location_market_reference SET boundary=extensions.st_multi(
    extensions.st_makeenvelope(-96,29,-95,32,4326)) WHERE version='fixture1' AND market_code='CA-FIXTURE';
    UPDATE ibeseech.discovery_selected_locations SET city_id=1 WHERE profile_id IN (${profile(tester)},${profile(partner)});
    UPDATE ibeseech.member_location_state SET home_city_id=1,home_market='US-TX',
      home_point=extensions.st_geogfromtext('POINT(-97.75 30.27)')
      WHERE profile_id IN (${profile(tester)},${profile(partner)});
    UPDATE ibeseech.device_dating_location SET observed_at=now()-interval '1 hour'
      WHERE profile_id=${profile(tester)};
    DELETE FROM ibeseech.location_request_budget;
    DELETE FROM ibeseech.discovery_query_budget;`);
  for (const [actor, precision, coords] of [
    [tester, 'precise', { latitudeE5: 3027045, longitudeE5: -9774192 }],
    [partner, 'approximate', { latitudeCell: 1513, longitudeCell: -4888 }],
  ]) {
    const op = randomUUID();
    const proof = makeChallenge(actor, op, false, precision);
    assert.equal(proof.outcome, 'ok');
    const result = call(
      actor,
      'submit',
      makeProof(proof.challenge, coords),
      op,
    );
    assert.equal(result.outcome, 'ok');
    assert.equal(result.location.current.precision, 'approximate');
    assert.equal(
      call(actor, 'submit', makeProof(proof.challenge, coords), op).outcome,
      'ok',
    );
    assert.equal(
      owner(`SELECT precise_point IS NULL AND accuracy_metres>=3200
      FROM ibeseech.device_dating_location WHERE profile_id=${profile(actor)};`),
      't',
    );
  }
  for (const left of kinds) {
    for (const right of kinds) {
      fixtureOrigin(tester, left);
      fixtureOrigin(partner, right);
      for (const [viewer, subject] of [
        [tester, partner],
        [partner, tester],
      ]) {
        assert.equal(
          owner(`SELECT within_radius FROM ibeseech.discovery_proximity(
          ${profile(viewer)},${profile(subject)},'local',NULL);`),
          't',
        );
      }
    }
  }

  fixtureOrigin(tester, 'current');
  fixtureOrigin(partner, 'current');
  assert.equal(
    owner(`SELECT within_radius AND distance_metres>=6400 FROM ibeseech.discovery_proximity(
      ${profile(tester)},${profile(partner)},'local',NULL);`),
    't',
  );
  const coarseLegacyChallenge = legacy(partner, 'deviceChallenge', 'explicit');
  assert.ok(coarseLegacyChallenge.challenge);
  const coarseLegacyFix = legacy(partner, 'deviceFix', {
    challenge: coarseLegacyChallenge.challenge,
    capturedAtMs: Date.now(),
    latitudeE5: 3027012,
    longitudeE5: -9774154,
  });
  assert.equal(coarseLegacyFix.outcome, 'ok');
  assert.equal(coarseLegacyFix.preciseLocation, false);
  assert.equal(coarseLegacyFix.deviceCity.precision, 'approximate');

  const refreshMigration = '20261203000400_foreground_location_refresh';
  assert.equal(names.indexOf(refreshMigration), 52);
  const validatorMigration = '20261203000500_bound_location_policy_validation';
  assert.equal(names.indexOf(validatorMigration), 53);
  const homeLabelMigration = '20261204000100_private_home_area_label';
  assert.equal(names.indexOf(homeLabelMigration), 54);
  for (const db of [clean, upgraded]) {
    const durable = () =>
      fingerprint(db, ['device_dating_location', 'member_location_state']);
    const observations = () =>
      owner(
        `SELECT profile_id,version,city_id,region_code,observed_at,
      expires_at,evidence_session,precise_point,approximate_cell_point FROM ibeseech.device_dating_location ORDER BY profile_id;`,
        db,
      );
    const choices = () =>
      owner(
        `SELECT profile_id,home_point,dating_mode,trip_open,trip_choice,
      remote_slot,choice_revision,trip_revision FROM ibeseech.member_location_state ORDER BY profile_id;`,
        db,
      );
    const before = [durable(), observations(), choices()];
    owner(migration(refreshMigration), db);
    assert.deepEqual([durable(), observations(), choices()], before);
    assert.equal(
      owner(
        `SELECT
      ibeseech.location_policy_valid(ibeseech.location_policy_default() || '{"acquisitionSeconds":31}'),
      ibeseech.location_policy_valid(jsonb_set(ibeseech.location_policy_default(),'{membershipRefresh,free,manualMinutes}','0')),
      has_function_privilege('ibeseech_runtime','ibeseech.location_refresh_gate(uuid,text,text,text,timestamptz)','EXECUTE'),
      has_function_privilege('ibeseech_staff_runtime','ibeseech.member_location_command(uuid,uuid,text,text,text,uuid,text,jsonb)','EXECUTE');`,
        db,
      ),
      'f|f|f|f',
    );
    const policyAndData = () => [
      fingerprint(db),
      owner(
        [
          'member_location_state',
          'location_policy_versions',
          'location_policy_drafts',
        ]
          .map(
            (table) =>
              `SELECT count(*), md5(coalesce(string_agg(t::text, ',' ORDER BY t::text), ''))
             FROM ibeseech.${table} t;`,
          )
          .join('\n'),
        db,
      ),
    ];
    const beforeValidator = policyAndData();
    const oneMinuteConfig = `jsonb_set(
      jsonb_set(ibeseech.location_policy_default(),'{membershipRefresh,free,automaticMinutes}','1'),
      '{membershipRefresh,free,manualMinutes}','1')`;
    const previousResult = owner(
      `SELECT ibeseech.location_policy_valid(${oneMinuteConfig});`,
      db,
    );
    owner(migration(validatorMigration), db);
    assert.deepEqual(policyAndData(), beforeValidator);
    assert.equal(
      owner(
        `SET statement_timeout='4000ms';
         WITH settings AS (SELECT ${oneMinuteConfig} AS config)
         SELECT ibeseech.location_policy_valid(config),
           ibeseech.location_policy_valid(config || '{"travelMiles":99999}'),
           ibeseech.location_policy_valid(config || '{"backgroundTracking":true}'),
           ibeseech.location_policy_valid(jsonb_set(config,'{membershipRefresh,free,manualMinutes}','0')),
           has_function_privilege('ibeseech_runtime','ibeseech.location_policy_valid(jsonb)','EXECUTE'),
           has_function_privilege('ibeseech_staff_runtime','ibeseech.location_policy_valid(jsonb)','EXECUTE')
         FROM settings;`,
        db,
      ),
      `${previousResult}|f|f|f|f|f`,
    );
    owner(migration(homeLabelMigration), db);
    assert.deepEqual(policyAndData(), beforeValidator);
  }
  const homeArea = `SELECT ibeseech.location_snapshot(${profile(tester)},'fixture1','local','{}')->'home'->>'area';`;
  assert.equal(
    owner(
      `BEGIN;
      ${homeArea}
      UPDATE ibeseech.member_location_state SET home_city_id=NULL WHERE profile_id=${profile(tester)};
      ${homeArea}
      UPDATE ibeseech.member_location_state SET home_point=extensions.st_geogfromtext('POINT(-97.01 30.27)')
        WHERE profile_id=${profile(tester)};
      ${homeArea}
      UPDATE ibeseech.member_location_state SET home_point=extensions.st_geogfromtext('POINT(-97.75 30.27)')
        WHERE profile_id=${profile(tester)};
      INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
        VALUES('fixture1',100,'US-TX','Ambiguous adjacent city',extensions.st_geogfromtext('POINT(-97.76 30.27)'));
      ${homeArea}
      SELECT has_function_privilege('ibeseech_runtime',
        'ibeseech.location_home_area_label(text,text,extensions.geography,double precision)','EXECUTE'),
        has_function_privilege('ibeseech_staff_runtime',
        'ibeseech.location_home_area_label(text,text,extensions.geography,double precision)','EXECUTE');
      ROLLBACK;`,
    ),
    'Fixture One\nFixture One\nUS-TX\nUS-TX\nf|f',
  );

  const confirmedLabelMigration = '20261204000200_confirmed_private_home_city';
  assert.equal(names.indexOf(confirmedLabelMigration), 55);
  for (const db of [clean, upgraded]) {
    const homeState = () =>
      owner(
        `SELECT coalesce(jsonb_agg(to_jsonb(s)-'home_confirmed_city_label' ORDER BY profile_id),'[]')
        FROM ibeseech.member_location_state s;`,
        db,
      );
    const prior = [fingerprint(db), homeState()];
    owner(migration(confirmedLabelMigration), db);
    assert.deepEqual([fingerprint(db), homeState()], prior);
    assert.equal(
      owner(
        `SELECT relrowsecurity AND relforcerowsecurity,
        NOT has_column_privilege('ibeseech_runtime',oid,'home_confirmed_city_label','SELECT,INSERT,UPDATE'),
        NOT has_column_privilege('ibeseech_staff_runtime',oid,'home_confirmed_city_label','SELECT,INSERT,UPDATE'),
        NOT EXISTS (SELECT FROM ibeseech.member_location_state WHERE home_confirmed_city_label IS NOT NULL)
        FROM pg_class WHERE oid='ibeseech.member_location_state'::regclass;`,
        db,
      ),
      't|t|t|t',
    );
  }

  assert.equal(
    owner(
      'SELECT ibeseech.location_policy_valid(ibeseech.location_policy_default());',
    ),
    't',
  );

  const challengeObservation = (
    actor,
    op,
    intent = 'manual',
    precision = 'approximate',
  ) =>
    call(
      actor,
      'challengeObservation',
      { intent, precision, renew: false },
      op,
    );
  const submitObservation = (actor, op, challenge, coords, fixAgeMs = 0) =>
    call(
      actor,
      'submitObservation',
      { ...makeProof(challenge, coords), fixAgeMs },
      op,
    );
  const coarse = { latitudeCell: 1513, longitudeCell: -4888 };
  const precise = { latitudeE5: 3027050, longitudeE5: -9774150 };
  const clearBudgets = () =>
    owner('DELETE FROM ibeseech.location_request_budget;');
  owner(`DELETE FROM ibeseech.discovery_entitlement_evidence WHERE account_id='${tester.id}';
    UPDATE ibeseech.device_dating_location SET observed_at=now()-interval '1 hour'
      WHERE profile_id=${profile(tester)};
    DELETE FROM ibeseech.location_request_budget;`);

  const legacyReceipt = call(tester, 'state').location.lastSuccessfulAt;
  assert.ok(legacyReceipt);
  const failedOp = randomUUID();
  const failed = challengeObservation(tester, failedOp, 'automatic');
  assert.equal(failed.outcome, 'ok');
  assert.equal(
    submitObservation(tester, failedOp, failed.challenge, coarse, 89_999)
      .outcome,
    'challenge_expired',
  );
  assert.equal(call(tester, 'state').location.lastSuccessfulAt, legacyReceipt);

  // Two authenticated devices can hold proofs at the same base revision. Only
  // one succeeds under the shared Free allowance.
  const autoOp = randomUUID();
  const manualOp = randomUUID();
  const automatic = challengeObservation(
    tester,
    autoOp,
    'automatic',
    'precise',
  );
  const manual = challengeObservation(secondSession, manualOp);
  assert.equal(automatic.outcome, 'ok');
  assert.equal(manual.outcome, 'ok');
  assert.equal(
    submitObservation(secondSession, autoOp, automatic.challenge, precise)
      .outcome,
    'challenge_expired',
  );
  const acceptedRefresh = submitObservation(
    tester,
    autoOp,
    automatic.challenge,
    precise,
    15_000,
  );
  assert.equal(acceptedRefresh.outcome, 'ok');
  assert.equal(acceptedRefresh.location.observation.precision, 'precise');
  assert.ok(
    Date.parse(acceptedRefresh.location.lastSuccessfulAt) >
      Date.parse(acceptedRefresh.location.observation.recentUntil) -
        30 * 60 * 1000,
  );
  assert.equal(
    owner(`SELECT fix.precise FROM ibeseech.location_effective_observation(
      ${profile(tester)},statement_timestamp()+interval '61 minutes') fix;`),
    't',
  );
  assert.equal(
    owner(`SELECT ibeseech.location_evidence_view(${profile(tester)},'fixture1','local',
      statement_timestamp()+interval '61 minutes')->>'state';`),
    'saved',
  );
  assert.equal(acceptedRefresh.location.current.precision, 'approximate');
  assert.equal(acceptedRefresh.location.observation.accuracyMetres, 160);
  assert.equal(acceptedRefresh.location.observation.belongsToSession, true);
  assert.equal(JSON.stringify(acceptedRefresh).includes('-97.74'), false);
  assert.equal(
    JSON.stringify(acceptedRefresh).includes(String(precise.latitudeE5)),
    false,
  );
  assert.equal(
    submitObservation(tester, autoOp, automatic.challenge, precise, 15_000)
      .replayed,
    true,
  );
  const denied = submitObservation(
    secondSession,
    manualOp,
    manual.challenge,
    coarse,
  );
  assert.equal(denied.outcome, 'refresh_limited');
  assert.ok(denied.nextAvailableAt);
  assert.equal(
    denied.location.lastSuccessfulAt,
    acceptedRefresh.location.lastSuccessfulAt,
  );
  assert.equal(
    challengeObservation(secondSession, randomUUID(), 'automatic').outcome,
    'refresh_limited',
  );

  assert.equal(
    call(secondSession, 'downgrade').location.observation.precision,
    'precise',
  );
  assert.equal(
    call(tester, 'downgrade').location.current.precision,
    'approximate',
  );
  assert.equal(
    call(tester, 'state').location.lastSuccessfulAt,
    acceptedRefresh.location.lastSuccessfulAt,
  );
  assert.equal(
    submitObservation(tester, autoOp, automatic.challenge, precise, 15_000)
      .outcome,
    'challenge_expired',
  );

  assert.equal(
    challengeObservation(tester, randomUUID(), 'manual').outcome,
    'refresh_limited',
  );
  // Missing or expired evidence recovers even with a previously used allowance.
  owner(`UPDATE ibeseech.device_dating_location SET expires_at=now()-interval '1 second'
    WHERE profile_id=${profile(tester)};`);
  clearBudgets();
  const recoverOp = randomUUID();
  const recovered = challengeObservation(secondSession, recoverOp);
  assert.equal(recovered.outcome, 'ok');
  assert.equal(
    submitObservation(secondSession, recoverOp, recovered.challenge, coarse)
      .outcome,
    'ok',
  );
  assert.equal(
    call(tester, 'clear', { reason: 'permission' }).location.current.state,
    'fresh',
  );
  assert.equal(
    call(tester, 'state').location.observation.belongsToSession,
    false,
  );

  owner(`UPDATE ibeseech.member_location_state
    SET last_manual_refresh_at=NULL,last_automatic_refresh_at=NULL WHERE profile_id=${profile(tester)};
    UPDATE ibeseech.device_dating_location SET observed_at=now()-interval '1 hour'
      WHERE profile_id=${profile(tester)};`);
  clearBudgets();
  const raceRequests = [tester, secondSession].map((actor) => {
    const op = randomUUID();
    const challenge = challengeObservation(actor, op);
    assert.equal(challenge.outcome, 'ok');
    return command(
      actor,
      'submitObservation',
      makeProof(challenge.challenge, coarse),
      op,
    );
  });
  const raceResults = await Promise.all(
    raceRequests.map(
      (sql) =>
        new Promise((resolve, reject) => {
          const child = execFile(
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
              clean,
              '-v',
              'ON_ERROR_STOP=1',
            ],
            (error, stdout) => {
              if (error) return reject(error);
              try {
                resolve(JSON.parse(stdout.trim()).outcome);
              } catch (parseError) {
                reject(parseError);
              }
            },
          );
          child.stdin.end(`SET ROLE ibeseech_runtime;\n${sql}`);
        }),
    ),
  );
  assert.deepEqual(raceResults.sort(), ['ok', 'refresh_limited']);

  // The paid default admits consecutive successful writes. Existing Build 14
  // commands remain coarse even when a legacy proof contains fine fields.
  clearBudgets();
  owner(`INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
    VALUES ('fixture1',100,'US-TX','Adjacent fixture city',extensions.st_geogfromtext('POINT(-97.77 30.27)'));`);
  const paidOp = randomUUID();
  const paid = challengeObservation(partner, paidOp, 'automatic', 'precise');
  assert.equal(paid.outcome, 'ok');
  const paidFix = submitObservation(partner, paidOp, paid.challenge, precise);
  assert.equal(paidFix.outcome, 'ok');
  assert.equal(paidFix.location.observation.label, 'Fixture One');

  const move = call(partner, 'relocateHome', {
    choiceRevision: paidFix.location.revisions.choice,
    currentRevision: paidFix.location.revisions.current,
    tripRevision: paidFix.location.revisions.trip,
  });
  assert.equal(move.outcome, 'ok');
  assert.equal(move.location.home.area, paidFix.location.observation.label);
  assert.equal(
    call(partner, 'export').location.home.area,
    move.location.home.area,
  );
  assert.equal(
    owner(`SELECT s.home_confirmed_city_label='Fixture One', s.home_city_id IS NULL,
      extensions.st_equals(s.home_point::extensions.geometry,l.approximate_cell_point::extensions.geometry),
      ibeseech.location_home_area_label(s.home_version,s.home_market,s.home_point,s.home_uncertainty_metres) IS NULL
      FROM ibeseech.member_location_state s JOIN ibeseech.device_dating_location l USING (profile_id)
      WHERE s.profile_id=${profile(partner)};`),
    't|t|t|t',
  );
  const discoveryOrigin = `SELECT to_jsonb(o) FROM ibeseech.location_origin(${profile(partner)},'local',NULL) o;`;
  const [originWithLabel, originWithoutLabel] = owner(`BEGIN;
    UPDATE ibeseech.member_location_state SET dating_mode='home' WHERE profile_id=${profile(partner)};
    ${discoveryOrigin}
    UPDATE ibeseech.member_location_state SET home_confirmed_city_label=NULL WHERE profile_id=${profile(partner)};
    ${discoveryOrigin}
    ROLLBACK;`).split('\n');
  assert.equal(JSON.parse(originWithLabel).kind, 'home');
  assert.equal(originWithLabel, originWithoutLabel);
  const clearedBeforeConfirm = call(partner, 'clearHome', {
    choiceRevision: move.location.revisions.choice,
    tripRevision: move.location.revisions.trip,
  });
  assert.equal(clearedBeforeConfirm.outcome, 'ok');
  const confirmation = call(partner, 'confirmHome', {
    choiceRevision: clearedBeforeConfirm.location.revisions.choice,
    currentRevision: clearedBeforeConfirm.location.revisions.current,
    tripRevision: clearedBeforeConfirm.location.revisions.trip,
  });
  assert.equal(confirmation.outcome, 'ok');
  assert.equal(
    confirmation.location.home.area,
    paidFix.location.observation.label,
  );
  assert.equal(call({ ...tester, id: partner.id }, 'state').outcome, 'denied');
  assert.equal(call({ ...tester, id: partner.id }, 'export').outcome, 'denied');
  const retainedPrecision = () =>
    owner(`SELECT precise_point IS NOT NULL
    FROM ibeseech.device_dating_location WHERE profile_id=${profile(partner)};`);
  assert.equal(retainedPrecision(), 't');
  assert.equal(
    owner(`BEGIN;
      UPDATE ibeseech.account_sessions SET state='REVOKED',revoked_at=statement_timestamp(),
        sealed_provider=NULL WHERE id='${partner.session}';
      SELECT fix.precise FROM ibeseech.location_effective_observation(
        ${profile(partner)},statement_timestamp()) fix;
      DO $$ BEGIN PERFORM ibeseech.cleanup_device_dating_location(); END $$;
      SELECT precise_point IS NULL AND approximate_cell_point IS NOT NULL
        FROM ibeseech.device_dating_location WHERE profile_id=${profile(partner)};
      ROLLBACK;`),
    'f\nt',
  );
  assert.deepEqual(
    owner(`BEGIN;
      UPDATE ibeseech.device_dating_location SET expires_at=statement_timestamp()-interval '1 minute',
        observed_at=statement_timestamp()-interval '1 day' WHERE profile_id=${profile(partner)};
      SELECT precise FROM ibeseech.location_effective_observation(${profile(partner)},statement_timestamp());
      DO $$ BEGIN PERFORM ibeseech.cleanup_device_dating_location(); END $$;
      SELECT NOT EXISTS(SELECT 1 FROM ibeseech.device_dating_location WHERE profile_id=${profile(partner)});
      SET LOCAL ROLE ibeseech_runtime;
      ${command(partner, 'state')}
      ROLLBACK;`)
      .split('\n')
      .map((line, index) =>
        index === 2 ? JSON.parse(line).location.home.area : line,
      ),
    ['f', 't', move.location.home.area],
  );

  const downgraded = call(partner, 'downgrade');
  assert.equal(downgraded.outcome, 'ok');
  assert.equal(downgraded.location.home.area, move.location.home.area);
  assert.equal(retainedPrecision(), 'f');
  const clear = call(partner, 'clearHome', {
    choiceRevision: downgraded.location.revisions.choice,
    tripRevision: downgraded.location.revisions.trip,
  });
  assert.equal(clear.outcome, 'ok');
  assert.equal(clear.location.home, null);
  assert.equal(
    owner(`SELECT home_confirmed_city_label IS NULL
    FROM ibeseech.member_location_state WHERE profile_id=${profile(partner)};`),
    't',
  );
  owner(
    "DELETE FROM ibeseech.location_city_reference WHERE version='fixture1' AND geoname_id=100;",
  );
  const legacyOp = randomUUID();
  const old = makeChallenge(partner, legacyOp);
  assert.equal(old.outcome, 'ok');
  const legacyResult = call(
    partner,
    'submit',
    makeProof(old.challenge, precise),
    legacyOp,
  );
  assert.equal(legacyResult.outcome, 'ok');
  assert.equal(legacyResult.location.current.precision, 'approximate');
  assert.equal(
    legacyResult.location.lastSuccessfulAt,
    owner(`SELECT to_jsonb(accepted_at)#>>'{}'
    FROM ibeseech.device_dating_location WHERE profile_id=${profile(partner)};`),
  );

  fixtureOrigin(tester, 'current');
  fixtureOrigin(partner, 'current');
  assert.equal(
    owner(`SELECT within_radius FROM ibeseech.discovery_proximity(
    ${profile(tester)},${profile(partner)},'local',NULL);`),
    't',
  );

  const performanceMigration = '20261204000300_discovery_delivery_performance';
  assert.equal(names.indexOf(performanceMigration), 56);

  for (const db of [clean, upgraded]) {
    const baseline = fingerprint(db);
    owner(migration(performanceMigration), db);
    assert.equal(fingerprint(db), baseline);
    assert.equal(
      owner(
        `SELECT
      has_function_privilege('ibeseech_runtime',
        'ibeseech.discovery_proximity_resolved(extensions.geography,text,boolean,integer,double precision,uuid,text)','EXECUTE'),
      has_function_privilege('ibeseech_staff_runtime',
        'ibeseech.discovery_proximity_resolved(extensions.geography,text,boolean,integer,double precision,uuid,text)','EXECUTE'),
      has_function_privilege('ibeseech_runtime',
        'ibeseech.discovery_query(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer)','EXECUTE');`,
        db,
      ),
      'f|f|t',
    );
  }

  const retentionMigration = '20261204000400_discovery_operational_retention';
  assert.equal(names.indexOf(retentionMigration), 57);
  for (const db of [clean, upgraded]) {
    const baseline = fingerprint(db);
    owner(migration(retentionMigration), db);
    assert.equal(fingerprint(db), baseline);
    assert.equal(
      owner(
        `SELECT
        has_function_privilege('ibeseech_runtime','ibeseech.discovery_retention_sweep(text)','EXECUTE'),
        has_function_privilege('ibeseech_staff_runtime','ibeseech.discovery_retention_sweep(text)','EXECUTE'),
        has_function_privilege('ibeseech_runtime','ibeseech.discovery_retention_request_ready()','EXECUTE');`,
        db,
      ),
      't|f|f',
    );
  }

  const exported = call(tester, 'export');
  assert.equal(exported.outcome, 'ok');
  assert.equal(exported.location.selectedLocations.length, 1);
  assert.equal(JSON.stringify(exported).includes('precise_point'), false);
  assert.equal(JSON.stringify(exported).includes('-97.74'), false);
  owner(`SELECT ibeseech.purge_member_location('${tester.id}');`);
  assert.equal(call(tester, 'state').location.home, null);
  assert.equal(call(tester, 'state').location.current.state, 'unavailable');
}
