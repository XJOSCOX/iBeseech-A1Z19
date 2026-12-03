import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { verifyLocationManagement } from './location-management.fixture.mjs';

const migrationName = '20261202000500_reciprocal_discovery';

export async function verifyReciprocalDiscovery({
  psql,
  names,
  migration,
  container,
}) {
  const clean = 'p8_assurance_clean';
  const upgraded = 'p7_discovery_fixture';
  assert.equal(names.indexOf(migrationName), 45);
  const owner = (sql, database = clean) =>
    psql(database, 'SET ROLE ibeseech_migrator;\n' + sql);
  const member = (sql) => psql(clean, 'SET ROLE ibeseech_runtime;\n' + sql);
  const tables = [
    'accounts',
    'admission_operations',
    'registration_attempts',
    'account_sessions',
    'member_profiles',
    'onboarding_drafts',
    'dating_preferences',
    'device_dating_location',
    'profile_media',
    'member_profile_privacy',
    'discovery_verification_evidence',
    'discovery_policy_versions',
    'member_presence',
    'discovery_exposure',
    'authorization_staff',
    'authorization_audit',
  ];
  const fingerprint = (db, excluded = []) =>
    owner(
      tables
        .filter((table) => !excluded.includes(table))
        .map(
          (table) =>
            `SELECT count(*),md5(coalesce(string_agg(t::text,',' ORDER BY t::text),'')) FROM ibeseech.${table} t;`,
        )
        .join('\n'),
      db,
    );
  const before = fingerprint(upgraded);
  for (const database of [clean, upgraded]) {
    owner(migration(migrationName), database);
    assert.equal(
      owner(
        `SELECT relrowsecurity,relforcerowsecurity FROM pg_class
      WHERE oid='ibeseech.discovery_media_leases'::regclass;`,
        database,
      ),
      't|t',
    );
    for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
      assert.throws(
        () =>
          psql(
            database,
            `SET ROLE ${role}; SELECT * FROM ibeseech.discovery_media_leases;`,
          ),
        /permission denied/,
      );
      assert.throws(
        () =>
          psql(
            database,
            `SET ROLE ${role}; SELECT ibeseech.discovery_verification_pair(0,0,false);`,
          ),
        /permission denied/,
      );
    }
  }
  assert.equal(fingerprint(upgraded), before);

  const photoIssuer = randomUUID();
  const identityIssuer = randomUUID();
  const actors = Array.from({ length: 7 }, (_, n) => ({
    id: randomUUID(),
    session: randomUUID(),
    identity: randomUUID(),
    operation: randomUUID(),
    media: randomUUID(),
    digest: `v1.${String(n + 1).repeat(64)}`,
    level: n % 3,
    n,
  }));
  const viewers = actors.slice(0, 3);
  const candidates = actors.slice(3);
  owner(`
    INSERT INTO ibeseech.admission_policy(id,environment,required_policy_keys) VALUES (true,'local',ARRAY['terms']);
    INSERT INTO ibeseech.legal_policy_references(policy_key,version,language,digest,kind)
      VALUES('terms','1','en',repeat('a',64),'ACCEPTANCE');
    INSERT INTO ibeseech.required_legal_policies(policy_key,language,reference_id)
      SELECT policy_key,language,id FROM ibeseech.legal_policy_references;
    INSERT INTO ibeseech.location_catalog(version,city_sha256,boundary_sha256,boundary_source,active)
      VALUES('fixture1',repeat('a',64),repeat('b',64),'synthetic fixture',true);
    INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
      VALUES('fixture1','US-TX',extensions.st_multi(extensions.st_geomfromtext('POLYGON((-98 30,-97 30,-97 31,-98 31,-98 30))',4326)));
    INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
      VALUES('fixture1',1,'US-TX','Fixture One',extensions.st_setsrid(extensions.st_makepoint(-97.74,30.27),4326)::extensions.geography);
    INSERT INTO ibeseech.verification_trusted_issuers(id,environment,level)
      VALUES ('${photoIssuer}','local','photo'),('${identityIssuer}','local','identity');
    ${actors
      .map(
        ({ id, session, identity, operation, media, digest, n }) => `
      INSERT INTO ibeseech.accounts(id,onboarding_completed_at) VALUES ('${id}',now());
      INSERT INTO ibeseech.registration_attempts(id,binding,environment,state,reserved_until,finished_at)
        VALUES ('${operation}','v1.'||repeat('a',64),'local','complete',now()+interval '1 hour',now());
      INSERT INTO ibeseech.admission_operations(id,account_id,provisioning) VALUES ('${operation}','${id}','${operation}');
      INSERT INTO ibeseech.provider_identities(id,account_id,issuer,subject,verified_method)
        VALUES ('${identity}','${id}','https://fixture.invalid','fixture-${n}','PASSWORD');
      INSERT INTO ibeseech.legal_receipts(account_id,reference_id)
        SELECT '${id}',l.id FROM ibeseech.legal_policy_references l;
      INSERT INTO ibeseech.member_profiles(account_id) VALUES ('${id}');
      INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
        SELECT id,1,1,'{"firstName":"Fixture","birthDate":"1990-01-01","sex":"${n < 3 ? 'man' : 'woman'}","datingPreference":"${n < 3 ? 'women' : 'men'}","relationshipIntentions":"long_term","interests":"music"}'::jsonb
        FROM ibeseech.member_profiles WHERE account_id='${id}';
      INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
        SELECT id,1,1,'{"radius":50}'::jsonb FROM ibeseech.member_profiles WHERE account_id='${id}';
      INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,observed_at,expires_at,precise_point)
        SELECT p.id,c.version,c.geoname_id,now(),now()+interval '1 day',c.center
        FROM ibeseech.member_profiles p CROSS JOIN ibeseech.location_city_reference c WHERE p.account_id='${id}';
      INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,position,
        state,expires_at,width,height,processed_bytes,attempt_id)
        SELECT CASE WHEN pos=0 THEN '${media}'::uuid ELSE gen_random_uuid() END,p.id,'photo','image/jpeg',300000,pos,'review',
          now()+interval '1 day',1080,1350,300000,gen_random_uuid()
        FROM ibeseech.member_profiles p CROSS JOIN generate_series(0,1) pos WHERE p.account_id='${id}';
      INSERT INTO ibeseech.account_sessions(id,account_id,identity_id,provider_session_id,original_method,
        environment,state,created_at,last_seen_at,expires_at,access_digest,refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
        VALUES ('${session}','${id}','${identity}','fixture-${n}','PASSWORD','local','ACTIVE',now(),now(),now()+interval '1 hour',
          '${digest}','v1.'||repeat('0',63)||'${n}','v1.synthetic',now()+interval '1 hour',now()+interval '2160 hours',now()+interval '720 hours');
    `,
      )
      .join('\n')}
  `);
  const prove = (account, level) =>
    JSON.parse(
      owner(`SELECT ibeseech.verification_record_approval('local','${account.id}',
    '${level === 'photo' ? photoIssuer : identityIssuer}','${level}',sha256(convert_to('${account.id}${level}','UTF8')),
     now()-interval '1 hour',${level === 'photo' ? 'NULL' : "now()+interval '6 months'"},NULL,NULL,NULL,gen_random_uuid());`),
    ).id;
  for (const actor of actors) {
    if (actor.level >= 1) actor.photoProof = prove(actor, 'photo');
    if (actor.level === 2) actor.identityProof = prove(actor, 'identity');
  }

  const args = ({ id, session, digest }) =>
    `'${id}','${session}','${digest}','local'`;
  const query = (
    actor,
    { detail, filters = {}, size = 10, snapshot, key } = {},
  ) =>
    JSON.parse(
      member(`SELECT ibeseech.discovery_query(${args(actor)},'${JSON.stringify(filters)}'::jsonb,NULL,
      ${detail ? `'${detail.id}'` : 'NULL'},${size},${snapshot ? `'${snapshot}'` : 'NULL'},${key ?? 'NULL'},NULL);`),
    );
  const issue = (actor, target) =>
    JSON.parse(
      member(`SELECT ibeseech.discovery_media_issue(
    ${args(actor)},'${target.id}','${target.media}',NULL);`),
    );
  const legacyAuthorize = (actor, target) =>
    JSON.parse(
      member(`SELECT ibeseech.discovery_media_authorize(
    ${args(actor)},'${target.id}','${target.media}',NULL);`),
    );
  const redeem = (actor, lease) =>
    JSON.parse(
      member(`SELECT ibeseech.discovery_media_redeem(
    ${args(actor)},'${lease.leaseId}');`),
    );
  assert.equal(
    JSON.parse(
      member(`SELECT ibeseech.discovery_capabilities(${args(viewers[0])});`),
    ).locationReady,
    true,
  );
  for (const viewer of viewers) {
    const list = query(viewer);
    assert.equal(list.outcome, 'ok');
    for (const target of candidates) {
      const allowed = (viewer.level === 0) === (target.level === 0);
      const [item] = query(viewer, { detail: target }).items;
      assert.equal(!!item, allowed);
      assert.equal(
        list.items.some(({ id }) => id === target.id),
        allowed,
      );
      assert.equal(
        query(target, { detail: viewer }).items.length,
        allowed ? 1 : 0,
      );
      if (item) {
        assert.equal(item.photoVerified, target.level >= 1);
        assert.equal(item.identityVerified, target.level === 2);
      }
      const lease = issue(viewer, target);
      assert.equal(lease.outcome, allowed ? 'ok' : 'denied');
      if (allowed) assert.equal(redeem(viewer, lease).outcome, 'ok');
    }
  }
  const legacyAsset = legacyAuthorize(viewers[0], candidates[0]);
  assert.equal(legacyAsset.outcome, 'ok');
  assert.equal(legacyAsset.id, candidates[0].media);
  assert.equal(legacyAsset.kind, 'photo');
  assert.equal(legacyAuthorize(viewers[0], candidates[2]).outcome, 'denied');
  assert.deepEqual(
    query(viewers[0], { filters: { identityVerified: true } }).items,
    [],
  );
  assert.deepEqual(
    query(viewers[1], { filters: { identityVerified: true } }).items.map(
      ({ id }) => id,
    ),
    [candidates[2].id],
  );

  const setVisibility = (actor, checked) => {
    const before = JSON.parse(
      member(`SELECT ibeseech.profile_privacy_presence(${args(actor)},NULL);`),
    );
    const change = {
      version: before.version,
      revision: before.revision,
      operationId: randomUUID(),
      mode: 'standard',
      paused: false,
      verifiedOnly: checked,
      shown: before.shown,
    };
    const result = JSON.parse(
      member(`SELECT ibeseech.profile_privacy_presence(${args(actor)},
      '${JSON.stringify(change)}'::jsonb);`),
    );
    assert.equal(result.outcome, 'ok');
    assert.equal(result.verifiedOnly, checked);
  };
  // Separate outbound and inbound choices. Selecting the outbound filter did not alter inbound visibility.
  assert.equal(query(candidates[1], { detail: viewers[1] }).items.length, 1);
  setVisibility(candidates[1], true);
  assert.equal(query(viewers[1], { detail: candidates[1] }).items.length, 0);
  assert.equal(query(viewers[2], { detail: candidates[1] }).items.length, 1);
  const lease = issue(viewers[2], candidates[1]);
  const exposures = () =>
    owner('SELECT count(*) FROM ibeseech.discovery_exposure;');
  const count = exposures();
  assert.equal(redeem(viewers[2], lease).outcome, 'ok');
  assert.equal(exposures(), count);
  assert.equal(redeem(viewers[1], lease).outcome, 'denied');
  owner(`UPDATE ibeseech.discovery_verification_evidence SET expires_at=clock_timestamp()
    WHERE id='${viewers[2].identityProof}';`);
  assert.equal(redeem(viewers[2], lease).outcome, 'denied');
  assert.equal(query(viewers[2], { detail: candidates[1] }).items.length, 0);
  assert.equal(
    query(candidates[1], { detail: viewers[2] }).items[0].identityVerified,
    false,
  );

  const page = query(viewers[0], { size: 1 });
  assert.ok(page.snapshotId && page.nextKey);
  const pending = candidates.filter(
    ({ level, id }) => level === 0 && id !== page.items[0].id,
  )[0];
  prove(pending, 'photo');
  assert.equal(
    query(viewers[0], { size: 1, snapshot: page.snapshotId, key: page.nextKey })
      .items.length,
    0,
  );
  setVisibility(candidates[1], false);
  const revocationLease = issue(viewers[2], candidates[1]);
  const staff = randomUUID();
  owner(`SET ibeseech.staff_policy='{"mode":"closed","limits":{"total":1,"founder":1,"administrator":0,"moderator":0,"reviewer":0}}';
    INSERT INTO ibeseech.authorization_staff(id,environment,primary_role,active) VALUES('${staff}','local','founder',true);
    UPDATE ibeseech.discovery_verification_evidence SET revoked_at=clock_timestamp(),revoked_by='${staff}',
      revocation_requires_independent_review=false,decision_version=2 WHERE id='${candidates[1].photoProof}';`);
  assert.equal(redeem(viewers[2], revocationLease).outcome, 'denied');
  assert.equal(query(viewers[2], { detail: candidates[1] }).items.length, 0);
  owner(`UPDATE ibeseech.discovery_verification_evidence SET reinstated_at=clock_timestamp(),decision_version=3
    WHERE id='${candidates[1].photoProof}';`);
  assert.equal(query(viewers[2], { detail: candidates[1] }).items.length, 1);
  const blockedLease = issue(viewers[2], candidates[1]);
  owner(`INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id)
    VALUES('${candidates[1].id}','${viewers[2].id}');`);
  assert.equal(redeem(viewers[2], blockedLease).outcome, 'denied');
  assert.equal(query(viewers[2], { detail: candidates[1] }).items.length, 0);
  assert.equal(
    redeem({ ...viewers[2], session: randomUUID() }, blockedLease).outcome,
    'denied',
  );
  const tester = viewers[0];
  const partner = candidates.find(
    ({ level, id }) => level === 0 && id !== pending.id,
  );
  const sessionDigest = 'c'.repeat(64);
  owner(`INSERT INTO ibeseech.staff_credentials(staff_id,environment,email_key,password_hash,totp_sealed,enrolled_at)
      VALUES ('${staff}','local',repeat('e',64),repeat('x',90),repeat('x',70),now());
    WITH context AS (
      INSERT INTO ibeseech.authorization_contexts(environment,staff_id,authority_version,authenticated_at,expires_at)
        VALUES ('local','${staff}',0,now(),now()+interval '1 hour') RETURNING id
    ) INSERT INTO ibeseech.staff_sessions(context_id,digest,environment,staff_id,last_activity,idle_seconds)
      SELECT id,'${sessionDigest}','local','${staff}',now(),900 FROM context;`);
  const staffCommand = (operation, input, digest = sessionDigest) =>
    JSON.parse(
      owner(`SELECT ibeseech.staff_discovery_configuration_api(
      'local','${digest}','${operation}','${JSON.stringify(input)}'::jsonb);`),
    );
  const attestation = (actor) => ({
    accountId: actor.id,
    level: 'photo',
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  });
  assert.equal(
    staffCommand('discovery.attest', attestation(tester), 'd'.repeat(64)).ok,
    false,
  );
  assert.equal(query(tester, { detail: partner }).items.length, 1);
  assert.equal(staffCommand('discovery.attest', attestation(tester)).ok, true);
  assert.equal(query(tester, { detail: partner }).items.length, 0);
  assert.equal(query(partner, { detail: tester }).items.length, 0);
  assert.equal(staffCommand('discovery.attest', attestation(partner)).ok, true);
  assert.equal(query(tester).items.length, 1);
  for (const [viewer, subject] of [
    [tester, partner],
    [partner, tester],
  ]) {
    const [item] = query(viewer, { detail: subject }).items;
    assert.equal(item.id, subject.id);
    assert.equal(item.photoVerified, false);
    assert.equal(item.identityVerified, false);
    assert.deepEqual(
      query(viewer, { filters: { identityVerified: true } }).items,
      [],
    );
    assert.deepEqual(query(viewer, { detail: candidates[2] }).items, []);
    assert.equal(
      JSON.parse(
        member(`SELECT ibeseech.discovery_capabilities(${args(viewer)});`),
      ).verificationLevel,
      0,
    );
    assert.equal(
      owner(
        `SELECT ibeseech.verification_development_evidence('development','${viewer.id}');`,
      ),
      'f',
    );
  }
  const testLease = issue(tester, partner);
  assert.equal(testLease.outcome, 'ok');
  assert.equal(redeem(tester, testLease).outcome, 'ok');
  assert.equal(
    redeem({ ...tester, session: randomUUID() }, testLease).outcome,
    'denied',
  );
  owner(`UPDATE ibeseech.discovery_media_leases SET expires_at=clock_timestamp() - interval '1 second'
    WHERE id='${testLease.leaseId}';`);
  assert.equal(redeem(tester, testLease).outcome, 'denied');
  setVisibility(partner, true);
  assert.equal(query(tester, { detail: partner }).items.length, 0);
  assert.equal(issue(tester, partner).outcome, 'denied');
  setVisibility(partner, false);
  const revokeLease = issue(tester, partner);
  const rows = staffCommand('discovery.evidence', {}).rows;
  const evidenceId = (actor) =>
    rows.find(({ accountId }) => accountId === actor.id).id;
  assert.equal(
    staffCommand('discovery.revokeEvidence', {
      kind: 'photo',
      evidenceId: evidenceId(partner),
    }).ok,
    true,
  );
  assert.equal(redeem(tester, revokeLease).outcome, 'denied');
  assert.equal(legacyAuthorize(tester, partner).outcome, 'denied');
  assert.equal(query(tester, { detail: partner }).items.length, 0);
  owner(`UPDATE ibeseech.discovery_verification_evidence
    SET issued_at=clock_timestamp()-interval '1 day', expires_at=clock_timestamp()-interval '1 hour'
    WHERE id='${evidenceId(tester)}';`);
  assert.equal(query(tester, { detail: partner }).items.length, 1);
  assert.equal(
    owner(
      `SELECT count(*) FROM ibeseech.authorization_audit WHERE operation IN ('discovery.attest','discovery.revokeEvidence');`,
    ),
    '3',
  );

  const preferenceMigration =
    '20261202000600_discovery_verification_preferences';
  assert.equal(names.indexOf(preferenceMigration), 46);
  const fingerprint47 = (database) =>
    owner(
      `SELECT md5(coalesce(string_agg(row_data::text,',' ORDER BY row_data::text),''))
      FROM (SELECT to_jsonb(p)-'results_identity_only' AS row_data FROM ibeseech.member_profile_privacy p) saved;
      SELECT md5(coalesce(string_agg(f::text,',' ORDER BY f::text),'')) FROM ibeseech.discovery_saved_filters f;`,
      database,
    );
  for (const database of [clean, upgraded]) {
    const protectedBefore = fingerprint47(database);
    owner(migration(preferenceMigration), database);
    assert.equal(fingerprint47(database), protectedBefore);
    assert.equal(
      owner(
        `SELECT relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE oid='ibeseech.member_profile_privacy'::regclass;`,
        database,
      ),
      't|t',
    );
    for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
      assert.throws(
        () =>
          psql(
            database,
            `SET ROLE ${role}; SELECT results_identity_only FROM ibeseech.member_profile_privacy;`,
          ),
        /permission denied/,
      );
    }
  }
  const privacy = (actor, change, routine = 'profile_privacy_presence') =>
    JSON.parse(
      member(`SELECT ibeseech.${routine}(${args(actor)},
      ${change ? "'" + JSON.stringify(change) + "'::jsonb" : 'NULL'});`),
    );
  const update = (snapshot, changes) => ({
    version: snapshot.version,
    revision: snapshot.revision,
    operationId: randomUUID(),
    mode: snapshot.mode,
    verifiedOnly: snapshot.verifiedOnly,
    paused: snapshot.paused,
    shown: snapshot.shown,
    ...changes,
  });
  const ordinaryState = privacy(tester);
  assert.equal(ordinaryState.resultsIdentityOnly, false);
  assert.equal(
    privacy(tester, update(ordinaryState, { resultsIdentityOnly: true }))
      .outcome,
    'verification_required',
  );
  for (const routine of [
    'profile_privacy_presence',
    'profile_privacy_full',
    'profile_privacy_command',
  ]) {
    const before = privacy(tester, undefined, routine);
    assert.equal(
      privacy(tester, update(before, { verifiedOnly: true }), routine).outcome,
      'verification_required',
    );
  }
  assert.equal(privacy(tester).revision, ordinaryState.revision);
  assert.equal(query(tester, { detail: partner }).items.length, 1);

  const verified = viewers[1];
  const levelOne = candidates[1];
  const levelTwo = candidates[2];
  const otherDevice = {
    ...verified,
    session: randomUUID(),
    digest: `v1.${'e'.repeat(64)}`,
  };
  owner(`INSERT INTO ibeseech.account_sessions(id,account_id,identity_id,provider_session_id,original_method,
    environment,state,created_at,last_seen_at,expires_at,access_digest,refresh_digest,sealed_provider,
    provider_expires_at,absolute_deadline,idle_deadline)
    SELECT '${otherDevice.session}',account_id,identity_id,'${otherDevice.session}',original_method,
      environment,state,created_at,last_seen_at,expires_at,'${otherDevice.digest}','v1.'||repeat('f',64),sealed_provider,
      provider_expires_at,absolute_deadline,idle_deadline
    FROM ibeseech.account_sessions WHERE id='${verified.session}';`);
  const local = privacy(verified);
  const remote = privacy(otherDevice);
  assert.deepEqual(remote, local);
  const initialTraversal = query(verified, { size: 1 });
  assert.ok(initialTraversal.snapshotId && initialTraversal.nextKey);
  const levelOneLease = issue(verified, levelOne);
  assert.equal(redeem(verified, levelOneLease).outcome, 'ok');

  const activate = update(local, {
    resultsIdentityOnly: true,
    verifiedOnly: true,
  });
  const changed = privacy(verified, activate);
  assert.equal(changed.outcome, 'ok');
  assert.equal(changed.resultsIdentityOnly, true);
  assert.equal(changed.verifiedOnly, true);
  assert.equal(
    privacy(otherDevice, update(remote, { verifiedOnly: true })).outcome,
    'conflict',
  );
  assert.deepEqual(privacy(otherDevice), changed);
  assert.equal(
    JSON.parse(
      member(`SELECT ibeseech.discovery_capabilities(${args(otherDevice)});`),
    ).resultsIdentityOnly,
    true,
  );
  assert.equal(
    query(verified, {
      size: 1,
      snapshot: initialTraversal.snapshotId,
      key: initialTraversal.nextKey,
    }).outcome,
    'conflict',
  );
  assert.deepEqual(
    query(otherDevice).items.map(({ id }) => id),
    [levelTwo.id],
  );
  assert.equal(query(verified, { detail: levelOne }).items.length, 0);
  assert.equal(query(levelOne, { detail: verified }).items.length, 0);
  assert.equal(query(levelTwo, { detail: verified }).items.length, 1);
  assert.equal(issue(verified, levelOne).outcome, 'denied');
  assert.equal(redeem(verified, levelOneLease).outcome, 'denied');
  assert.equal(legacyAuthorize(verified, levelOne).outcome, 'denied');
  const levelTwoLease = issue(verified, levelTwo);
  assert.equal(redeem(verified, levelTwoLease).outcome, 'ok');

  const legacyOwner = privacy(
    otherDevice,
    undefined,
    'profile_privacy_command',
  );
  const legacySave = privacy(
    otherDevice,
    update(legacyOwner, {}),
    'profile_privacy_command',
  );
  assert.equal(legacySave.outcome, 'ok');
  assert.equal(privacy(verified).resultsIdentityOnly, true);

  owner(`UPDATE ibeseech.discovery_verification_evidence SET expires_at=clock_timestamp()
    WHERE id='${verified.photoProof}';`);
  const downgraded = privacy(otherDevice);
  assert.equal(downgraded.verifiedOnly, true);
  assert.equal(downgraded.resultsIdentityOnly, true);
  assert.deepEqual(query(verified).items, []);
  assert.equal(redeem(verified, levelTwoLease).outcome, 'denied');
  const clearedOutgoing = privacy(
    otherDevice,
    update(downgraded, { resultsIdentityOnly: false }),
  );
  assert.equal(clearedOutgoing.outcome, 'ok');
  assert.equal(privacy(verified).verifiedOnly, true);
  assert.equal(privacy(verified).resultsIdentityOnly, false);
  const clearedIncoming = privacy(
    verified,
    update(clearedOutgoing, { verifiedOnly: false }),
  );
  assert.equal(clearedIncoming.outcome, 'ok');
  assert.equal(privacy(otherDevice).verifiedOnly, false);
  assert.equal(
    privacy(verified, update(clearedIncoming, { resultsIdentityOnly: true }))
      .outcome,
    'verification_required',
  );
  assert.equal(
    JSON.parse(
      member(`SELECT ibeseech.discovery_capabilities(${args(otherDevice)});`),
    ).resultsIdentityOnly,
    false,
  );

  const identity = privacy(levelTwo);
  const identityChanged = privacy(
    levelTwo,
    update(identity, { verifiedOnly: true, resultsIdentityOnly: true }),
  );
  assert.equal(identityChanged.outcome, 'ok');
  assert.equal(identityChanged.resultsIdentityOnly, true);

  const defaultMigration = '20261202000700_default_discovery_preferences';
  assert.equal(names.indexOf(defaultMigration), 47);
  const profile = (actor) =>
    `(SELECT id FROM ibeseech.member_profiles WHERE account_id='${actor.id}')`;
  owner(
    `DELETE FROM ibeseech.dating_preferences WHERE profile_id=${profile(tester)};`,
  );
  assert.deepEqual(query(tester).items, []);
  assert.deepEqual(query(partner, { detail: tester }).items, []);
  assert.equal(issue(partner, tester).outcome, 'denied');
  for (const database of [clean, upgraded]) {
    const protectedBefore = fingerprint(database);
    owner(migration(defaultMigration), database);
    assert.equal(fingerprint(database), protectedBefore);
    for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
      assert.throws(
        () =>
          psql(
            database,
            `SET ROLE ${role}; SELECT ibeseech.discovery_radius_miles(gen_random_uuid());`,
          ),
        /permission denied/,
      );
    }
  }

  for (const [viewer, subject] of [
    [tester, partner],
    [partner, tester],
  ]) {
    const list = query(viewer);
    assert.ok(list.items.some(({ id }) => id === subject.id));
    const [detail] = query(viewer, { detail: subject }).items;
    assert.equal(detail.id, subject.id);
    assert.equal(detail.photoVerified, false);
    assert.equal(detail.identityVerified, false);
    assert.equal(legacyAuthorize(viewer, subject).outcome, 'ok');
    const lease = issue(viewer, subject);
    assert.equal(lease.outcome, 'ok');
    assert.equal(redeem(viewer, lease).outcome, 'ok');
  }
  assert.equal(
    owner(`SELECT ibeseech.discovery_radius_miles(${profile(tester)}) =
      (ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_effective('${tester.id}'))
        #>> '{dating,defaultMiles}')::integer;`),
    't',
  );
  assert.equal(
    owner(`SELECT answers->>'radius' FROM ibeseech.dating_preferences
      WHERE profile_id=${profile(partner)};`),
    '50',
  );
  assert.equal(
    owner(
      `SELECT count(*) FROM ibeseech.dating_preferences WHERE profile_id=${profile(tester)};`,
    ),
    '0',
  );

  owner(`DELETE FROM ibeseech.dating_preferences WHERE profile_id=${profile(partner)};
    UPDATE ibeseech.discovery_verification_evidence SET expires_at=clock_timestamp()
      WHERE id='${levelOne.photoProof}';`);
  const noPreferenceTraversal = query(tester, { size: 1 });
  assert.ok(noPreferenceTraversal.snapshotId && noPreferenceTraversal.nextKey);
  assert.equal(
    query(tester, {
      size: 1,
      snapshot: noPreferenceTraversal.snapshotId,
      key: noPreferenceTraversal.nextKey,
    }).items.length,
    1,
  );
  assert.equal(query(partner, { detail: tester }).items[0].id, tester.id);

  // A saved narrower radius still applies to both directions and changes the cursor scope.
  owner(`UPDATE ibeseech.device_dating_location
    SET precise_point=extensions.st_setsrid(extensions.st_makepoint(-97.57,30.27),4326)::extensions.geography
    WHERE profile_id=${profile(partner)};`);
  assert.equal(query(tester, { detail: partner }).items[0].id, partner.id);
  const leaseBeforePreference = issue(tester, partner);
  assert.equal(leaseBeforePreference.outcome, 'ok');
  const policyVersion = owner(`SELECT
    ibeseech.onboarding_configuration(ibeseech.onboarding_configuration_effective('${tester.id}')) #>> '{dating,version}';`);
  const saveRadius = JSON.parse(
    member(`SELECT ibeseech.dating_preferences_with_location(${args(tester)},
      ${policyVersion},gen_random_uuid(),0,'radius','5'::jsonb,'fixture1');`),
  );
  assert.equal(saveRadius.outcome, 'ok');
  assert.equal(saveRadius.revision, 1);
  assert.equal(saveRadius.preferences.radius, 5);
  assert.deepEqual(query(tester, { detail: partner }).items, []);
  assert.deepEqual(query(partner, { detail: tester }).items, []);
  assert.equal(redeem(tester, leaseBeforePreference).outcome, 'denied');
  assert.equal(
    query(tester, {
      size: 1,
      snapshot: noPreferenceTraversal.snapshotId,
      key: noPreferenceTraversal.nextKey,
    }).outcome,
    'conflict',
  );
  await verifyLocationManagement({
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
    fingerprint: (db) =>
      owner(
        tables
          .filter((table) => table !== 'device_dating_location')
          .map(
            (table) =>
              `SELECT count(*),md5(coalesce(string_agg(t::text,',' ORDER BY t::text),'')) FROM ibeseech.${table} t;`,
          )
          .join('\n'),
        db,
      ),
  });
}
