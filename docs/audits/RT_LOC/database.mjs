import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyApplications } from '../RT_2/applications.mjs';

export async function verifyPersistentLocation({
  folder,
  psql,
  owner,
  addMembers,
  port,
  priorLocation,
  skipApplications = false,
  verifyRealtimePairs = false,
}) {
  if (priorLocation) {
    assert.equal(
      owner(
        'SELECT jsonb_agg(to_jsonb(l) ORDER BY profile_id) FROM ibeseech.device_dating_location l;',
      ),
      priorLocation,
    );
  } else {
    owner(addMembers(1, 2));
  }
  const run = (query) => JSON.parse(owner(query));
  const actors =
    run(`SELECT jsonb_agg(jsonb_build_object('account',a.account_id,'session',a.id,'profile',p.id)
    ORDER BY a.provider_session_id) FROM ibeseech.account_sessions a JOIN ibeseech.member_profiles p USING(account_id);`);
  const args = (n) =>
    `'${actors[n].account}','${actors[n].session}','v1.'||lpad('${n + 1}',64,'0'),'local'`;
  const cell = (x, y) => `extensions.st_geogfromtext('POINT(${x} ${y})')`;
  const profile = (n) => `'${actors[n].profile}'`;
  const location = (n, action = 'state', body = {}, op = 'NULL') =>
    `ibeseech.member_location_command(${args(n)},'audit-fixture',${op},'${action}','${JSON.stringify(body)}')`;
  const delivery = (n, filters = {}, detail = 'NULL') =>
    `ibeseech.discovery_delivery(${args(n)},'${JSON.stringify(filters)}',NULL,${detail},10,NULL,NULL,NULL,${detail === 'NULL'})`;
  const pair = (filters = {}) =>
    [0, 1].map((n) => run(`SELECT ${delivery(n, filters)};`));
  const ids = (response) => response.items?.length ?? null;
  const matches = (filter, expected) => {
    owner('DELETE FROM ibeseech.discovery_query_budget;');
    const result = pair(filter);
    for (const direction of result) {
      assert.equal(direction.outcome, 'ok');
      assert.equal(ids(direction), expected);
    }
    return result.map(ids);
  };
  const age = (days) =>
    owner(`UPDATE ibeseech.member_accepted_current SET
    observed_at=statement_timestamp()-interval '${days} days',
    accepted_at=statement_timestamp()-interval '${days} days',
    evidence_expires_at=statement_timestamp()-interval '${days} days'+interval '24 hours';
    UPDATE ibeseech.device_dating_location SET observed_at=statement_timestamp()-interval '${days} days',
      expires_at=statement_timestamp()-interval '${days} days'+interval '24 hours';`);
  const evidence = {
    installation: priorLocation ? 'exact 59-to-61 upgrade' : 'clean 61',
    originalLocationRowsPreserved: priorLocation ? true : null,
    protectedRelatedRowsPreserved: priorLocation ? true : null,
    ages: {},
    origins: [],
    gates: {},
  };
  assert.equal(
    run(`SELECT jsonb_build_array(
    has_function_privilege('ibeseech_runtime','ibeseech.location_dating_transition_key(uuid,text)','EXECUTE'),
    has_function_privilege('ibeseech_staff_runtime','ibeseech.location_accepted_market(text,extensions.geography,double precision,text)','EXECUTE'),
    has_table_privilege('ibeseech_runtime','ibeseech.member_accepted_current','SELECT'),
    has_table_privilege('ibeseech_staff_runtime','ibeseech.location_resolution_input','SELECT'));`).some(
      Boolean,
    ),
    false,
  );
  for (const days of [1, 7, 30, 90, 365, 36500]) {
    age(days);
    const before = owner(
      'SELECT jsonb_agg(to_jsonb(l) ORDER BY profile_id) FROM ibeseech.member_accepted_current l;',
    );
    owner('SELECT ibeseech.cleanup_device_dating_location();');
    assert.equal(
      owner('SELECT count(*) FROM ibeseech.device_dating_location;'),
      '0',
    );
    assert.equal(
      owner(
        'SELECT jsonb_agg(to_jsonb(l) ORDER BY profile_id) FROM ibeseech.member_accepted_current l;',
      ),
      before,
    );
    evidence.ages[days] = {
      discover: matches({}, 1),
      search: matches({ age: [30, 65] }, 1),
    };
    const values = [0, 1].map((n) => run(`SELECT ${location(n)};`));
    for (const value of values) {
      assert.equal(value.location.current.state, 'saved');
      assert.equal(value.location.current.acceptedLocation, true);
      assert.equal(value.location.current.precision, 'approximate');
      assert.equal(value.location.refresh.manual.recovery, undefined);
    }
  }
  evidence.gates.restrictiveSearch = matches({ age: [18, 24] }, 0);
  const near = cell(-97.73, 30.27);
  const far = cell(-96.15, 31.6);
  const move = (n, point) =>
    owner(`UPDATE ibeseech.member_accepted_current SET coarse_cell=${point} WHERE profile_id=${profile(n)};
    UPDATE ibeseech.device_dating_location SET coarse_point=${point},approximate_cell_point=${point} WHERE profile_id=${profile(n)};`);
  const key = (n) =>
    owner(
      `SELECT encode(ibeseech.location_dating_transition_key(${profile(n)},'local'),'hex');`,
    );
  const initial = key(1);
  age(90);
  assert.equal(key(1), initial);
  move(1, far);
  assert.notEqual(key(1), initial);
  assert.deepEqual(matches({}, 0), [0, 0]);
  move(1, near);
  assert.equal(key(1), initial);
  evidence.gates.returnToRange = matches({}, 1);

  owner(`INSERT INTO ibeseech.member_location_state(profile_id,dating_mode,home_version,home_city_id,home_market,home_point,
    home_uncertainty_metres,home_confirmed_at,home_evidence_revision)
    SELECT l.profile_id,'home','audit-fixture',1,'US',${near},3200,statement_timestamp()-interval '4 years',0
    FROM ibeseech.member_accepted_current l;
    INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
      SELECT profile_id,1,'audit-fixture',1 FROM ibeseech.member_accepted_current;
    INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
      VALUES ('${actors[0].account}','local','platinum','development_attestation',now()+interval '1 day'),
      ('${actors[1].account}','local','gold','development_attestation',now()+interval '1 day');`);
  const origin = (n, kind) =>
    owner(`UPDATE ibeseech.member_location_state SET
    dating_mode='${kind === 'home' ? 'home' : 'current'}',
    remote_slot=${kind === 'remote' ? 1 : 'NULL'},remote_version=${kind === 'remote' ? "'audit-fixture'" : 'NULL'},
    remote_city_id=${kind === 'remote' ? 1 : 'NULL'} WHERE profile_id=${profile(n)};`);
  for (const first of ['home', 'current', 'remote']) {
    origin(0, first);
    for (const second of ['home', 'current', 'remote']) {
      origin(1, second);
      const kinds = run(`SELECT jsonb_build_array(
        (SELECT kind FROM ibeseech.location_origin(${profile(0)},'local',NULL)),
        (SELECT kind FROM ibeseech.location_origin(${profile(1)},'local',NULL)));`);
      assert.deepEqual(kinds, [first, second]);
      const directions = matches({}, 1);
      const details = [0, 1].map((n) =>
        run(`SELECT ${delivery(n, {}, `'${actors[1 - n].account}'`)};`),
      );
      assert.deepEqual(details.map(ids), [1, 1]);
      if (verifyRealtimePairs) {
        const audience = actors
          .slice(0, 2)
          .map((actor) => ({ aid: actor.account, slot: null }));
        const subjects = actors
          .slice(0, 2)
          .map((actor) => "'" + actor.account + "'")
          .join(',');
        const distinctPairs =
          run(`SELECT to_jsonb(count(*)) FROM ibeseech.rt_discovery_pairs(
          'local','${JSON.stringify(audience)}',ARRAY[${subjects}]::uuid[]);`);
        assert.equal(distinctPairs, 2);
      }
      evidence.origins.push({ kinds, directions, details: [1, 1] });
    }
  }
  owner(
    `DELETE FROM ibeseech.discovery_active_markets WHERE environment='local' AND country_code='US';`,
  );
  owner('DELETE FROM ibeseech.discovery_query_budget;');
  const inactive = pair().map(({ outcome }) => outcome);
  assert.deepEqual(inactive, ['unavailable', 'unavailable']);
  evidence.gates.inactiveMarket = inactive;
  owner(`INSERT INTO ibeseech.discovery_active_markets(environment,country_code) VALUES('local','US');
    UPDATE ibeseech.member_location_state SET dating_mode='current',remote_slot=NULL,remote_version=NULL,remote_city_id=NULL;
    INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id) VALUES ('${actors[0].account}','${actors[1].account}');`);
  evidence.gates.block = matches({}, 0);
  owner('DELETE FROM ibeseech.discovery_blocks;');

  owner(
    `UPDATE ibeseech.accounts SET lifecycle='SUSPENDED' WHERE id='${actors[1].account}';`,
  );
  owner('DELETE FROM ibeseech.discovery_query_budget;');
  const suspended = pair();
  assert.equal(ids(suspended[0]), 0);
  assert.equal(suspended[1].outcome, 'unavailable');
  owner(
    `UPDATE ibeseech.accounts SET lifecycle='ACTIVE' WHERE id='${actors[1].account}';`,
  );
  evidence.gates.restrictedAccount = [0, 'unavailable'];

  const media = owner(
    `SELECT id FROM ibeseech.profile_media WHERE profile_id=${profile(1)} ORDER BY position LIMIT 1;`,
  );
  const lease = run(
    `SELECT ibeseech.discovery_media_issue(${args(0)},'${actors[1].account}','${media}',NULL);`,
  );
  assert.equal(lease.outcome, 'ok');
  assert.equal(
    run(
      `SELECT ibeseech.discovery_media_redeem(${args(0)},'${lease.leaseId}');`,
    ).outcome,
    'ok',
  );
  owner(
    `UPDATE ibeseech.discovery_media_leases SET expires_at=statement_timestamp()-interval '1 second' WHERE id='${lease.leaseId}';`,
  );
  assert.equal(
    run(
      `SELECT ibeseech.discovery_media_redeem(${args(0)},'${lease.leaseId}');`,
    ).outcome,
    'denied',
  );
  evidence.gates.mediaLease = 'expired lease denied';

  // Age alone never frees a charged refresh window. Remove entitlements so the
  // existing Free gate and a genuine missing-evidence recovery can be compared.
  owner(`DELETE FROM ibeseech.discovery_entitlement_evidence;
    INSERT INTO ibeseech.location_policy_versions(environment,revision,settings,action)
      SELECT 'local',revision+1,jsonb_set(jsonb_set(settings,
        '{membershipRefresh,free,automaticMinutes}','1'),'{membershipRefresh,free,manualMinutes}','1'),'publish'
      FROM ibeseech.location_policy('local');
    UPDATE ibeseech.member_location_state SET last_automatic_refresh_at=statement_timestamp()
      WHERE profile_id=${profile(0)};`);
  const limited = run(
    `SELECT ${location(0, 'challengeObservation', { precision: 'approximate', intent: 'manual' }, 'gen_random_uuid()')};`,
  );
  assert.equal(limited.outcome, 'refresh_limited');
  assert(limited.retryAfterSeconds > 0 && limited.retryAfterSeconds <= 60);
  evidence.gates.sharedFree =
    'manual limited by one-minute window after automatic';
  const secure = run(
    `SELECT ${location(0, 'clear', { reason: 'member_clear' }, 'gen_random_uuid()')};`,
  );
  assert.equal(secure.location.current.state, 'unavailable');
  owner('DELETE FROM ibeseech.discovery_query_budget;');
  const missing = pair();
  assert.equal(missing[0].outcome, 'unavailable');
  assert.equal(ids(missing[1]), 0);
  assert.notEqual(secure.location.home, null);
  assert.equal(secure.location.refresh.manual.recovery, true);
  evidence.gates.explicitClear = ['unavailable', 0];

  const operation = () => `'${owner('SELECT gen_random_uuid();')}'`;
  const freshChallenge = (op) =>
    run(
      `SELECT ${location(0, 'challengeObservation', { precision: 'approximate', intent: 'manual' }, op)};`,
    );
  const expiredOperation = operation();
  const expired = freshChallenge(expiredOperation);
  assert.equal(expired.outcome, 'ok');
  owner(`UPDATE ibeseech.location_challenges SET issued_at=statement_timestamp()-interval '91 seconds'
    WHERE token='${expired.challenge}';`);
  const payload = (challenge) => ({
    challenge,
    fixAgeMs: 0,
    accuracyMetres: 30,
    latitudeCell: 1513,
    longitudeCell: -4887,
  });
  const submit = (challenge, op) =>
    run(`SELECT ${location(0, 'submitObservation', payload(challenge), op)};`);
  assert.equal(
    submit(expired.challenge, expiredOperation).outcome,
    'challenge_expired',
  );
  const acceptedOperation = operation();
  const proof = freshChallenge(acceptedOperation);
  assert.equal(proof.outcome, 'ok');
  assert.equal(
    submit(proof.challenge, acceptedOperation).location.current
      .acceptedLocation,
    true,
  );
  const receipt = owner(
    `SELECT current_revision||':'||last_manual_refresh_at FROM ibeseech.member_location_state WHERE profile_id=${profile(0)};`,
  );
  assert.equal(submit(proof.challenge, acceptedOperation).replayed, true);
  assert.equal(
    owner(
      `SELECT current_revision||':'||last_manual_refresh_at FROM ibeseech.member_location_state WHERE profile_id=${profile(0)};`,
    ),
    receipt,
  );
  owner(`UPDATE ibeseech.location_challenges SET issued_at=statement_timestamp()-interval '91 seconds'
    WHERE token='${proof.challenge}';`);
  assert.equal(
    submit(proof.challenge, acceptedOperation).outcome,
    'challenge_expired',
  );
  evidence.gates.proof =
    'expired denied, live replay idempotent, stale replay denied';

  // Simulate loss of the temporary table while a fix is still recent.
  // The protected coarse record survives with the original times and no GPS claim.
  owner(
    `DELETE FROM ibeseech.device_dating_location WHERE profile_id=${profile(0)};`,
  );
  const loggedOnly = run(`SELECT ${location(0)};`);
  assert.equal(loggedOnly.location.current.state, 'saved');
  assert.equal(loggedOnly.location.current.acceptedLocation, true);
  assert.equal(loggedOnly.location.current.precision, 'approximate');
  evidence.gates.temporaryEvidenceLoss =
    'logged coarse retained without a fresh claim';

  age(365);
  const revoke = run(
    `BEGIN; SELECT ${location(1, 'clear', { reason: 'permission' }, operation())}; ROLLBACK;`,
  );
  assert.equal(revoke.location.current.state, 'unavailable');
  evidence.gates.permission =
    'local evidence cleared for the originating session';

  // Simulate an adjacent market within the coarse uncertainty. The previously
  // validated US provenance remains authoritative and an ambiguous new coarse
  // observation must still fail market resolution.
  owner(`INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
    VALUES ('audit-fixture','MX',extensions.st_multi(extensions.st_makeenvelope(-96,29,-95,32,4326)));`);
  move(1, cell(-96.011, 30.27));
  assert.equal(
    run(`SELECT jsonb_build_array(
    ibeseech.location_coarse_market('audit-fixture',${cell(-96.011, 30.27)},3200),
    (SELECT market FROM ibeseech.location_origin(${profile(1)},'local',NULL)));`)[0],
    null,
  );
  assert.equal(
    run(
      `SELECT to_jsonb(market) FROM ibeseech.location_origin(${profile(1)},'local',NULL);`,
    ),
    'US',
  );
  evidence.gates.ambiguousBoundary =
    'original authorized market retained; new coarse market unresolved';
  move(1, near);
  owner(
    "DELETE FROM ibeseech.location_market_reference WHERE market_code='MX';",
  );
  const fineOp = operation();
  const fineChallenge = run(
    `SELECT ${location(1, 'challengeObservation', { precision: 'precise', intent: 'manual' }, fineOp)};`,
  );
  assert.equal(fineChallenge.outcome, 'ok');
  const fine = run(
    `SELECT ${location(
      1,
      'submitObservation',
      {
        challenge: fineChallenge.challenge,
        fixAgeMs: 0,
        accuracyMetres: 30,
        latitudeE5: 3027050,
        longitudeE5: -9772950,
      },
      fineOp,
    )};`,
  );
  assert.equal(fine.location.observation.precision, 'precise');
  assert.equal(fine.location.current.precision, 'approximate');
  const durability = run(`SELECT jsonb_build_array(
    (SELECT relpersistence FROM pg_class WHERE oid='ibeseech.member_accepted_current'::regclass),
    (SELECT relpersistence FROM pg_class WHERE oid='ibeseech.device_dating_location'::regclass),
    (SELECT city_id IS NULL AND coarse_accuracy>=3200 FROM ibeseech.member_accepted_current WHERE profile_id=${profile(1)}));`);
  assert.deepEqual(durability, ['p', 'u', true]);
  const received = run(
    `SELECT to_jsonb(accepted_at) FROM ibeseech.member_accepted_current WHERE profile_id=${profile(1)};`,
  );
  const reduced = run(`SELECT ${location(1, 'downgrade', {}, operation())};`);
  assert.equal(reduced.location.observation.precision, 'approximate');
  assert.equal(
    run(
      `SELECT to_jsonb(accepted_at) FROM ibeseech.member_accepted_current WHERE profile_id=${profile(1)};`,
    ),
    received,
  );
  age(365);
  owner('SELECT ibeseech.cleanup_device_dating_location();');
  assert.equal(run(`SELECT ${location(1)};`).location.current.state, 'saved');
  evidence.gates.precision =
    'fine state stayed temporary; downgrade preserved logged coarse and acceptance time';

  if (priorLocation && !skipApplications)
    await verifyApplications({
      folder,
      psql,
      owner,
      port,
      expectedSavedLocation: true,
    });
  const purged =
    run(`BEGIN; DO $$ BEGIN PERFORM ibeseech.purge_member_location('${actors[1].account}'); END $$;
    SELECT to_jsonb(count(*)) FROM ibeseech.member_accepted_current WHERE profile_id=${profile(1)}; ROLLBACK;`);
  assert.equal(purged, 0);
  evidence.gates.accountPurge = 'durable coarse removed';
  writeFileSync(
    resolve(folder, 'persistent-location-results.json'),
    JSON.stringify(evidence, null, 2) + '\n',
  );
  console.log(JSON.stringify(evidence));
}
