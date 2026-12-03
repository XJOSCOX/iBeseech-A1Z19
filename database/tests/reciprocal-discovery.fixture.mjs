import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const migrationName = '20261202000500_reciprocal_discovery';

export function verifyReciprocalDiscovery({ psql, names, migration }) {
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
  const fingerprint = (db) =>
    owner(
      tables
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
  const { id: unverifiedId } = candidates[0];
  owner(`INSERT INTO ibeseech.discovery_verification_evidence(account_id,environment,level,issuer,expires_at)
    VALUES ('${unverifiedId}','local','photo','development_attestation',now()+interval '1 day');`);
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
}
