import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const migrationName = '20261202000400_verification_assurance_foundation';
const baselineLast = '20261202000300_member_presence';
const run = promisify(execFile);

export async function verifyAssuranceFoundation({
  container,
  psql,
  names,
  migration,
}) {
  const baseline = names.filter((name) => name < migrationName);
  assert.equal(baseline.length, 44);
  assert.equal(baseline.at(-1), baselineLast);
  assert.ok(names.includes(migrationName));

  const upgraded = 'p7_discovery_fixture';
  const clean = 'p8_assurance_clean';
  const owner = (sql, database = upgraded) =>
    psql(database, 'SET ROLE ibeseech_migrator;\n' + sql);
  const ledger = (database) =>
    owner(
      `SELECT string_agg(environment||':'||revision||':'||photo_months||':'||identity_months,',' ORDER BY environment)
      FROM ibeseech.verification_policy_versions;`,
      database,
    );

  psql('postgres', `CREATE DATABASE ${clean};`);
  psql(
    clean,
    `CREATE SCHEMA extensions; CREATE EXTENSION postgis WITH SCHEMA extensions;
    GRANT USAGE ON SCHEMA extensions TO ibeseech_migrator;
    CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
    REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
    GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime,ibeseech_staff_runtime;`,
  );
  owner([...baseline, migrationName].map(migration).join('\n'), clean);

  const protectedTables = [
    'accounts',
    'provider_identities',
    'account_sessions',
    'admission_policy',
    'admission_operations',
    'registration_attempts',
    'member_profiles',
    'onboarding_drafts',
    'profile_media',
    'member_profile_privacy',
    'authorization_staff',
    'authorization_audit',
    'staff_sessions',
    'member_presence',
    'discovery_policy_versions',
  ];
  const fingerprint = () =>
    owner(
      protectedTables
        .map(
          (table) =>
            `SELECT count(*),md5(coalesce(string_agg(t::text,',' ORDER BY t::text),''))
      FROM ibeseech.${table} t;`,
        )
        .join('\n') +
        `SELECT md5(string_agg(e::text,',' ORDER BY e::text)) FROM (
      SELECT id,account_id,environment,level,issuer,issued_at,expires_at,revoked_at
      FROM ibeseech.discovery_verification_evidence) e;`,
    );
  const publicFunctions = () =>
    owner(`SELECT proname,md5(pg_get_functiondef(p.oid))
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='ibeseech' AND (proname LIKE 'discovery_%' OR proname LIKE 'staff_%')
    ORDER BY p.oid::regprocedure::text;`);
  const before = fingerprint();
  const definitions = publicFunctions();
  owner(migration(migrationName));
  assert.equal(fingerprint(), before);
  assert.equal(publicFunctions(), definitions);
  assert.equal(ledger(upgraded), ledger(clean));
  assert.match(
    ledger(clean),
    /^development:1:12:24,local:1:12:24,production:1:12:24,staging:1:12:24$/,
  );

  for (const database of [clean, upgraded]) {
    assert.equal(
      owner(
        `SELECT count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity), count(*)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='ibeseech' AND (c.relname='discovery_verification_evidence'
        OR c.relname IN ('verification_validity_options','verification_policy_versions',
          'verification_trusted_issuers','verification_cases','verification_decision_requests'));`,
        database,
      ),
      '6|6',
    );
    for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
      assert.equal(
        owner(
          `SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='ibeseech' AND starts_with(proname,'verification_')
        AND has_function_privilege('${role}',p.oid,'EXECUTE');`,
          database,
        ),
        '0',
      );
      for (const table of [
        'discovery_verification_evidence',
        'verification_policy_versions',
        'verification_trusted_issuers',
        'verification_cases',
        'verification_decision_requests',
        'verification_validity_options',
      ]) {
        assert.throws(
          () =>
            psql(
              database,
              `SET ROLE ${role}; SELECT * FROM ibeseech.${table};`,
            ),
          /permission denied/,
        );
      }
      assert.throws(
        () =>
          psql(
            database,
            `SET ROLE ${role}; SELECT ibeseech.verification_assurance('local',gen_random_uuid());`,
          ),
        /permission denied/,
      );
    }
  }

  const member = randomUUID();
  const other = randomUUID();
  const photoIssuer = randomUUID();
  const idIssuer = randomUUID();
  const foreignIssuer = randomUUID();
  const foreignMember = randomUUID();
  const pendingMember = randomUUID();
  const bareMember = randomUUID();
  const legacyMember = randomUUID();
  owner(`INSERT INTO ibeseech.accounts(id) VALUES
      ('${member}'),('${other}'),('${foreignMember}'),('${pendingMember}'),('${bareMember}'),('${legacyMember}');
    WITH attempts AS (
      SELECT gen_random_uuid() AS id, * FROM (VALUES
        ('${member}'::uuid,'local','complete'), ('${other}','local','complete'),
        ('${foreignMember}','development','complete'), ('${pendingMember}','local','pending')
      ) fixture(account_id,environment,state)
    ), recorded AS (
      INSERT INTO ibeseech.registration_attempts(id,binding,environment,state,reserved_until,finished_at)
      SELECT id,'v1.'||repeat('a',64),environment,state,now()+interval '1 hour',
        CASE WHEN state='complete' THEN now() END FROM attempts
    )
    INSERT INTO ibeseech.admission_operations(id,account_id,provisioning)
      SELECT id,account_id,id FROM attempts;
    INSERT INTO ibeseech.admission_operations(id,account_id,provisioning) VALUES
      (gen_random_uuid(),'${legacyMember}',gen_random_uuid());
    INSERT INTO ibeseech.verification_trusted_issuers(id,environment,level) VALUES
      ('${photoIssuer}','local','photo'), ('${idIssuer}','local','identity'), ('${foreignIssuer}','development','photo');
    INSERT INTO ibeseech.discovery_verification_evidence(account_id,environment,level,issuer,expires_at)
      VALUES ('${member}','local','photo','development_attestation',now()+interval '1 day'),
             ('${other}','local','identity','p12',now()+interval '1 day');`);
  const assurance = (env = 'local', account = member) =>
    JSON.parse(
      owner(`SELECT ibeseech.verification_assurance('${env}','${account}');`),
    );
  assert.deepEqual(assurance(), {
    level: 0,
    photoVerified: false,
    identityVerified: false,
  });
  assert.equal(assurance('local', other).level, 0);
  assert.equal(
    owner(`SELECT ibeseech.verification_development_evidence('local','${member}'),
    ibeseech.verification_development_evidence('production','${member}');`),
    't|f',
  );

  const call = ({
    account = member,
    env = 'local',
    level = 'photo',
    issuer = photoIssuer,
    digest = 'a',
    document = 'NULL',
    source = 'NULL',
    expectedId = null,
    version = null,
    request = randomUUID(),
    verified = "clock_timestamp()-interval '1 day'",
  } = {}) =>
    `SELECT ibeseech.verification_record_approval('${env}','${account}','${issuer}','${level}',
      decode(repeat('${digest}',64),'hex'),${verified},${document},${source},
      ${expectedId ? `'${expectedId}'` : 'NULL'},${version ?? 'NULL'},'${request}');`;
  const decide = (options) => JSON.parse(owner(call(options)));
  assert.equal(decide({ issuer: foreignIssuer }).outcome, 'denied');
  assert.equal(decide({ env: 'production' }).outcome, 'denied');
  // The issuer matches the requested environment in each of these denials.
  assert.equal(
    decide({ env: 'development', issuer: foreignIssuer }).outcome,
    'denied',
  );
  assert.equal(decide({ account: foreignMember }).outcome, 'denied');
  assert.equal(decide({ account: pendingMember }).outcome, 'denied');
  assert.equal(decide({ account: bareMember }).outcome, 'denied');
  const withDevelopmentPolicy = (options) =>
    JSON.parse(
      owner(`BEGIN; UPDATE ibeseech.admission_policy SET environment='development';
      ${call({ ...options, env: 'development', issuer: foreignIssuer })} ROLLBACK;`),
    );
  assert.equal(withDevelopmentPolicy({ account: member }).outcome, 'denied');
  assert.equal(
    withDevelopmentPolicy({ account: legacyMember }).outcome,
    'denied',
  );
  assert.equal(withDevelopmentPolicy({ account: foreignMember }).outcome, 'ok');
  assert.equal(decide({ account: legacyMember, digest: 'f' }).outcome, 'ok');
  assert.equal(decide({ issuer: idIssuer }).outcome, 'denied');
  assert.equal(
    decide({ level: 'identity', issuer: idIssuer }).outcome,
    'invalid',
  );
  assert.equal(decide({ source: "now()-interval '1 day'" }).outcome, 'invalid');

  const verified = owner("SELECT (clock_timestamp()-interval '1 day')::text;");
  const photoOptions = {
    request: randomUUID(),
    verified: `'${verified}'::timestamptz`,
  };
  const photo = decide(photoOptions);
  assert.equal(photo.outcome, 'ok');
  assert.deepEqual(decide(photoOptions), photo);
  assert.equal(decide({ ...photoOptions, digest: 'b' }).outcome, 'conflict');
  assert.equal(decide({ account: other }).outcome, 'conflict');
  assert.deepEqual(assurance(), {
    level: 1,
    photoVerified: true,
    identityVerified: false,
  });
  assert.equal(assurance('development').level, 0);
  // The accepted Build 11 badge predicates remain unchanged and do not consume managed evidence.
  assert.equal(
    owner(`SELECT count(*) FROM ibeseech.discovery_verification_evidence
    WHERE account_id='${member}' AND issuer='p12';`),
    '0',
  );

  const document = "now()+interval '180 days'";
  const identity = decide({
    level: 'identity',
    issuer: idIssuer,
    digest: 'b',
    document,
  });
  assert.equal(identity.outcome, 'ok');
  assert.equal(
    owner(`SELECT ibeseech.discovery_public_verified('${member}','local'),
    ibeseech.discovery_verified('${member}','local','photo');`),
    'f|t',
  );
  assert.deepEqual(assurance(), {
    level: 2,
    photoVerified: true,
    identityVerified: true,
  });
  assert.equal(
    owner(`SET TIME ZONE 'America/Chicago';
    SELECT ibeseech.verification_calendar_expiry('2024-02-29 02:30Z',12)='2025-02-28 02:30Z'::timestamptz,
      ibeseech.verification_calendar_expiry('2024-02-29 02:30Z',24)='2026-02-28 02:30Z'::timestamptz,
      ibeseech.verification_calendar_expiry('2026-01-31 02:30Z',1)='2026-02-28 02:30Z'::timestamptz;`),
    't|t|t',
  );
  assert.equal(
    owner(`SELECT expires_at=document_expires_at,
      ibeseech.verification_genuine_level('local','${member}',expires_at-interval '1 microsecond'),
      ibeseech.verification_genuine_level('local','${member}',expires_at)
    FROM ibeseech.discovery_verification_evidence WHERE id='${identity.id}';`),
    't|2|1',
  );
  assert.equal(
    owner(`SELECT expires_at=ibeseech.verification_calendar_expiry(issued_at,12),
      ibeseech.verification_genuine_level('local','${member}',expires_at)
    FROM ibeseech.discovery_verification_evidence WHERE id='${photo.id}';`),
    't|0',
  );

  const founder = randomUUID();
  const reviewer = randomUUID();
  const nobody = randomUUID();
  const memberCase = randomUUID();
  const otherCase = randomUUID();
  const identityCase = randomUUID();
  const ordinaryPhotoCase = randomUUID();
  const genericCase = randomUUID();
  const aliasedCase = randomUUID();
  const sessions = ['1', '2', '3'].map((digit) => digit.repeat(64));
  owner(`SET ibeseech.staff_policy='{"mode":"closed","limits":{"total":3,"founder":1,"administrator":1,"moderator":0,"reviewer":1}}';
    INSERT INTO ibeseech.authorization_staff(id,environment,primary_role,active) VALUES
      ('${founder}','local','founder',true),('${reviewer}','local','reviewer',true),('${nobody}','local','administrator',true);
    INSERT INTO ibeseech.staff_credentials(staff_id,environment,email_key,password_hash,totp_sealed,enrolled_at)
      SELECT id,'local',encode(sha256(convert_to(id::text,'UTF8')),'hex'),repeat('x',90),repeat('x',70),now()
      FROM ibeseech.authorization_staff WHERE id IN ('${founder}','${reviewer}','${nobody}');
    WITH contexts AS (
      INSERT INTO ibeseech.authorization_contexts(environment,staff_id,authority_version,authenticated_at,expires_at)
      SELECT 'local',id,0,now(),now()+interval '1 hour' FROM ibeseech.authorization_staff
      WHERE id IN ('${founder}','${reviewer}','${nobody}') RETURNING id,staff_id
    ) INSERT INTO ibeseech.staff_sessions(context_id,digest,environment,staff_id,last_activity,idle_seconds)
      SELECT id,CASE staff_id WHEN '${founder}' THEN '${sessions[0]}' WHEN '${reviewer}' THEN '${sessions[1]}'
        ELSE '${sessions[2]}' END,'local',staff_id,now(),900 FROM contexts;
    INSERT INTO ibeseech.authorization_resources(id,environment,scope_kind,scope_id,owner_account_id)
      VALUES ('${memberCase}','local','case','${memberCase}','${member}'),
        ('${otherCase}','local','case','${otherCase}','${other}'),
        ('${identityCase}','local','case','${identityCase}','${member}'),
        ('${ordinaryPhotoCase}','local','case','${ordinaryPhotoCase}','${member}'),
        ('${genericCase}','local','case','${genericCase}','${member}'),
        ('${aliasedCase}','local','case','${memberCase}','${member}');
    INSERT INTO ibeseech.verification_cases(environment,resource_id,level,requires_independent_review)
      VALUES ('local','${memberCase}','photo',true), ('local','${otherCase}','photo',false),
        ('local','${identityCase}','identity',false), ('local','${ordinaryPhotoCase}','photo',false),
        ('local','${aliasedCase}','photo',false);
    INSERT INTO ibeseech.authorization_grants(environment,staff_id,capability_id,scope_kind,scope_id,granted_by)
      VALUES ('local','${reviewer}','verification.assurance.reinstate','case','${memberCase}','${founder}'),
        ('local','${reviewer}','verification.assurance.approve','case','${memberCase}','${founder}'),
        ('local','${reviewer}','verification.assurance.reinstate','case','${ordinaryPhotoCase}','${founder}'),
        ('local','${reviewer}','verification.assurance.reinstate','case','${identityCase}','${founder}');`);
  assert.equal(
    owner(`SELECT (ibeseech.staff_live_session('local','${sessions[0]}')).staff_id,
    (ibeseech.staff_live_session('local','${sessions[1]}')).staff_id;`),
    `${founder}|${reviewer}`,
  );
  const transition = ({
    session = sessions[0],
    reviewer,
    caseId = memberCase,
    id = photo.id,
    version = 1,
    action = 'revoke',
    reason = 'withdrawn',
    request = randomUUID(),
  } = {}) =>
    `SELECT ibeseech.verification_change_decision('local','${session}',${reviewer ? `'${reviewer}'` : 'NULL'},
      '${caseId}','${id}',${version},'${action}','${reason}','${request}');`;
  const change = (options) => JSON.parse(owner(transition(options)));
  assert.equal(change({ session: sessions[2] }).outcome, 'denied');
  owner(`UPDATE ibeseech.authorization_contexts SET authenticated_at=now()-interval '6 minutes'
    WHERE staff_id='${founder}';`);
  assert.equal(change().outcome, 'denied');
  owner(
    `UPDATE ibeseech.authorization_contexts SET authenticated_at=now() WHERE staff_id='${founder}';`,
  );
  assert.equal(change({ caseId: otherCase }).outcome, 'denied');
  assert.equal(change({ caseId: identityCase }).outcome, 'denied');
  assert.equal(
    change({ id: identity.id, reviewer: sessions[1] }).outcome,
    'denied',
  );
  assert.equal(change({ caseId: genericCase }).outcome, 'denied');
  assert.equal(change({ caseId: aliasedCase }).outcome, 'denied');
  owner(
    `UPDATE ibeseech.authorization_resources SET assigned_staff_id='${reviewer}' WHERE id='${memberCase}';`,
  );
  assert.equal(change({ reviewer: sessions[1] }).outcome, 'denied');
  owner(
    `UPDATE ibeseech.authorization_resources SET assigned_staff_id=NULL WHERE id='${memberCase}';`,
  );
  owner(
    `INSERT INTO ibeseech.authorization_conflicts VALUES ('local','${memberCase}','${founder}');`,
  );
  assert.equal(change().outcome, 'denied');
  owner(`DELETE FROM ibeseech.authorization_conflicts WHERE resource_id='${memberCase}';
    UPDATE ibeseech.authorization_resources SET independent_reviewer_id='${reviewer}' WHERE id='${memberCase}';`);
  assert.equal(change().outcome, 'denied');
  assert.equal(change({ reviewer: sessions[0] }).outcome, 'denied');

  const concurrent = async (sql) => {
    const result = await run('docker', [
      'exec',
      container,
      'psql',
      '-XqAt',
      '-U',
      'postgres',
      '-d',
      upgraded,
      '-v',
      'ON_ERROR_STOP=1',
      '-c',
      `SET ROLE ibeseech_migrator; ${sql}`,
    ]);
    return JSON.parse(result.stdout.trim());
  };
  const revoke = { reviewer: sessions[1], request: randomUUID() };
  const [first, retry] = await Promise.all([
    concurrent(transition(revoke)),
    concurrent(transition(revoke)),
  ]);
  assert.deepEqual(first, { outcome: 'ok', id: photo.id, version: 2 });
  assert.deepEqual(retry, first);
  assert.equal(
    owner(`SELECT count(*) FROM ibeseech.authorization_audit WHERE operation='verification.revoke'
    AND after_state->>'evidence'='${photo.id}';`),
    '1',
  );
  assert.equal(
    change({ ...revoke, request: randomUUID() }).outcome,
    'conflict',
  );
  assert.deepEqual(assurance(), {
    level: 0,
    photoVerified: false,
    identityVerified: false,
  });
  assert.equal(
    decide({ digest: 'c', expectedId: photo.id, version: 2 }).outcome,
    'conflict',
  );
  owner(
    `UPDATE ibeseech.authorization_resources SET independent_reviewer_id=NULL WHERE id='${memberCase}';`,
  );
  const restore = {
    action: 'reinstate',
    reason: 'review_decision',
    version: 2,
  };
  assert.equal(change({ ...restore, session: sessions[2] }).outcome, 'denied');
  assert.equal(change(restore).outcome, 'denied');
  assert.equal(change({ ...restore, session: sessions[1] }).outcome, 'denied');
  assert.equal(
    change({ ...restore, caseId: ordinaryPhotoCase }).outcome,
    'denied',
  );
  assert.equal(
    change({ ...restore, caseId: ordinaryPhotoCase, session: sessions[1] })
      .outcome,
    'denied',
  );
  owner(
    `UPDATE ibeseech.authorization_resources SET independent_reviewer_id='${founder}' WHERE id='${memberCase}';`,
  );
  assert.equal(
    change({ ...restore, session: sessions[1], reviewer: sessions[0] }).outcome,
    'denied',
  );
  owner(
    `UPDATE ibeseech.authorization_resources SET independent_reviewer_id='${reviewer}' WHERE id='${memberCase}';`,
  );
  assert.equal(
    change({ ...restore, session: sessions[1], reviewer: sessions[1] }).outcome,
    'denied',
  );
  owner(
    `INSERT INTO ibeseech.authorization_conflicts VALUES ('local','${otherCase}','${reviewer}');`,
  );
  // A conflict on the affected subject also applies when recorded on another case.
  owner(
    `UPDATE ibeseech.authorization_resources SET owner_account_id='${member}' WHERE id='${otherCase}';`,
  );
  assert.equal(change({ ...restore, reviewer: sessions[1] }).outcome, 'denied');
  owner(
    `DELETE FROM ibeseech.authorization_conflicts WHERE resource_id='${otherCase}';`,
  );
  assert.equal(
    owner(
      `SELECT count(*) FROM ibeseech.authorization_audit WHERE operation='verification.reinstate';`,
    ),
    '0',
  );
  assert.equal(assurance().level, 0);
  assert.equal(change({ ...restore, reviewer: sessions[1] }).outcome, 'ok');
  assert.equal(assurance().level, 2);

  const renewalOptions = {
    expectedId: identity.id,
    version: 1,
    level: 'identity',
    issuer: idIssuer,
    document,
    verified: "clock_timestamp()-interval '1 hour'",
  };
  const renewals = await Promise.all([
    concurrent(call({ ...renewalOptions, digest: 'd' })),
    concurrent(call({ ...renewalOptions, digest: 'e' })),
  ]);
  assert.deepEqual(renewals.map((result) => result.outcome).sort(), [
    'conflict',
    'ok',
  ]);
  const renewed = renewals.find((result) => result.outcome === 'ok');
  assert.equal(
    owner(
      `SELECT predecessor_id FROM ibeseech.discovery_verification_evidence WHERE id='${renewed.id}';`,
    ),
    identity.id,
  );
  assert.equal(
    change({ caseId: identityCase, id: renewed.id, reason: 'invalid_evidence' })
      .outcome,
    'ok',
  );
  assert.deepEqual(assurance(), {
    level: 1,
    photoVerified: true,
    identityVerified: false,
  });
  assert.equal(
    change({
      ...restore,
      caseId: identityCase,
      id: renewed.id,
      session: sessions[1],
    }).outcome,
    'conflict',
  );

  const publish = (
    photoMonths,
    identityMonths,
    restoredFrom,
    expected = 1,
    session = sessions[0],
  ) =>
    JSON.parse(
      owner(`SELECT ibeseech.verification_publish_policy('local','${session}',${expected},
      ${photoMonths ?? 'NULL'},${identityMonths ?? 'NULL'},${restoredFrom ?? 'NULL'},gen_random_uuid());`),
    );
  assert.equal(publish(11, 24, null).outcome, 'invalid');
  assert.equal(publish(12, 24, null, 1, sessions[2]).outcome, 'denied');
  assert.equal(publish(12, 24, null).revision, 2);
  assert.equal(publish(12, 24, null).outcome, 'conflict');
  assert.equal(publish(null, null, 1, 2).revision, 3);
  assert.equal(
    owner(
      `SELECT policy_revision FROM ibeseech.discovery_verification_evidence WHERE id='${photo.id}';`,
    ),
    '1',
  );
  assert.equal(
    owner("SELECT ibeseech.authorization_verify_audit('local');"),
    't',
  );
}
