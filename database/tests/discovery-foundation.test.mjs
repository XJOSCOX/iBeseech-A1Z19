import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import process from 'node:process';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';
import { verifyReciprocalDiscovery } from './reciprocal-discovery.fixture.mjs';
import { verifyAssuranceFoundation } from './verification-assurance.fixture.mjs';

const directory = new URL('../migrations/', import.meta.url);
const names = readdirSync(directory)
  .filter((name) => /^\d{14}_/.test(name))
  .sort();
const proposed = '20261201001200_discovery_foundation';
const docker = (args, options = {}) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    ...options,
  }).trim();

test(
  'P7 disposable PostgreSQL upgrade and role isolation',
  { timeout: 300_000 },
  async (context) => {
    assert.ok(names.includes(proposed));
    const password = randomBytes(24).toString('hex');
    const container = docker(
      [
        'run',
        '--pull',
        'never',
        '--rm',
        '--label',
        'ibeseech.task=P7-T002',
        '-p',
        '127.0.0.1::5432',
        '-e',
        'POSTGRES_PASSWORD',
        '-d',
        'public.ecr.aws/supabase/postgres:17.12.0.000',
        'postgres',
        '-c',
        'shared_preload_libraries=',
        '-c',
        'listen_addresses=*',
      ],
      { env: { ...process.env, POSTGRES_PASSWORD: password } },
    );
    const psql = (database, sql) =>
      docker(
        [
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
        ],
        { input: sql },
      );
    try {
      for (let i = 0; i < 90; i++) {
        try {
          docker(['exec', container, 'pg_isready', '-U', 'postgres']);
          break;
        } catch (error) {
          if (i === 89) throw error;
          await delay(500);
        }
      }
      // Supabase's image briefly accepts connections before restarting into its
      // final postmaster; do not provision roles during that transient window.
      await delay(4000);
      for (let i = 0; i < 60; i++) {
        try {
          docker([
            'exec',
            container,
            'psql',
            '-U',
            'supabase_admin',
            '-d',
            'postgres',
            '-v',
            'ON_ERROR_STOP=1',
            '-c',
            'ALTER ROLE postgres SUPERUSER',
          ]);
          break;
        } catch (error) {
          if (i === 59) throw error;
          await delay(500);
        }
      }
      await delay(2000);
      psql(
        'postgres',
        `
      CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE ROLE ibeseech_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE ROLE ibeseech_staff_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE DATABASE p7_discovery_fixture;
    `,
      );
      psql(
        'p7_discovery_fixture',
        `
      CREATE SCHEMA extensions;
      CREATE EXTENSION postgis WITH SCHEMA extensions;
      GRANT USAGE ON SCHEMA extensions TO ibeseech_migrator;
      CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
      REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
      GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime,ibeseech_staff_runtime;
    `,
      );
      const migration = (name) =>
        readFileSync(new URL(`${name}/migration.sql`, directory), 'utf8');
      psql(
        'p7_discovery_fixture',
        'SET ROLE ibeseech_migrator;\n' +
          names
            .filter((name) => name < proposed)
            .map(migration)
            .join('\n'),
      );
      const before = psql(
        'p7_discovery_fixture',
        `
      SET ROLE ibeseech_migrator;
      INSERT INTO ibeseech.accounts DEFAULT VALUES;
      SELECT count(*) FROM ibeseech.accounts;
    `,
      );
      psql(
        'p7_discovery_fixture',
        'SET ROLE ibeseech_migrator;\n' + migration(proposed),
      );
      assert.equal(
        psql(
          'p7_discovery_fixture',
          'SET ROLE ibeseech_migrator; SELECT count(*) FROM ibeseech.accounts;',
        ),
        before,
      );
      assert.equal(
        psql(
          'p7_discovery_fixture',
          'SET ROLE ibeseech_migrator; SELECT revision FROM ibeseech.discovery_policy_head;',
        ),
        '1',
      );
      assert.equal(
        psql(
          'p7_discovery_fixture',
          `SET ROLE ibeseech_migrator;
        SELECT settings #>> '{ranking,weights,distance}' FROM ibeseech.discovery_policy_versions WHERE revision=1;`,
        ),
        '40',
      );
      assert.equal(
        psql(
          'p7_discovery_fixture',
          `SET ROLE ibeseech_migrator;
      SELECT ibeseech.discovery_adult(NULL),ibeseech.discovery_adult('bad'),
        ibeseech.discovery_adult('2000-01-01');`,
        ),
        'f|f|t',
      );
      assert.equal(
        psql(
          'p7_discovery_fixture',
          `SET ROLE ibeseech_migrator;
      SELECT ibeseech.discovery_member_eligible(id,'local') FROM ibeseech.accounts;`,
        ),
        'f',
      );
      assert.throws(
        () =>
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
      INSERT INTO ibeseech.discovery_verification_evidence
        (account_id,environment,level,issuer,expires_at)
      SELECT id,'production','photo','development_attestation',now()+interval '1 day'
      FROM ibeseech.accounts;`,
          ),
        /violates check constraint/,
      );
      assert.equal(
        psql(
          'p7_discovery_fixture',
          `SET ROLE ibeseech_migrator;
      INSERT INTO ibeseech.discovery_verification_evidence
        (account_id,environment,level,issuer,expires_at)
      SELECT id,'local','photo','development_attestation',now()+interval '1 day'
      FROM ibeseech.accounts;
      SELECT ibeseech.discovery_verified(id,'local','photo'),
        ibeseech.discovery_verified(id,'production','photo') FROM ibeseech.accounts;`,
        ),
        't|f',
      );
      for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
        assert.throws(
          () =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ${role};
        SELECT * FROM ibeseech.discovery_policy_versions;`,
            ),
          /permission denied/,
        );
        assert.throws(
          () =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ${role};
        SELECT * FROM ibeseech.discovery_verification_evidence;`,
            ),
          /permission denied/,
        );
      }
      const geography = '20261201001300_discovery_geography';
      if (names.includes(geography)) {
        const memberId = psql(
          'p7_discovery_fixture',
          'SET ROLE ibeseech_migrator; SELECT id FROM ibeseech.accounts LIMIT 1;',
        );
        psql(
          'p7_discovery_fixture',
          'SET ROLE ibeseech_migrator;\n' + migration(geography),
        );
        assert.equal(
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_location_set('${memberId}',
              gen_random_uuid(),'0','local',gen_random_uuid(),'[]'::jsonb);`,
          ),
          '{"outcome": "denied"}',
        );
        assert.throws(
          () =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
          SELECT * FROM ibeseech.discovery_selected_locations;`,
            ),
          /permission denied/,
        );
        const otherId = psql(
          'p7_discovery_fixture',
          'SET ROLE ibeseech_migrator; INSERT INTO ibeseech.accounts DEFAULT VALUES RETURNING id;',
        );
        assert.equal(
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
          SELECT ibeseech.discovery_disclosed_band('${memberId}','${otherId}',
            2*1609.344,true,false);`,
          ),
          '5',
        );
        assert.equal(
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
          SELECT ibeseech.discovery_disclosed_band('${memberId}','${otherId}',
            45*1609.344,true,false);`,
          ),
          '5',
        );
        assert.equal(
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
          SELECT ibeseech.discovery_disclosed_band('${memberId}','${otherId}',
            2*1609.344,true,true) IS NULL;`,
          ),
          't',
        );
        assert.equal(
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_runtime;
          SELECT ibeseech.discovery_city_search('${memberId}',gen_random_uuid(),
            'invalid','local','Austin')->>'outcome';`,
          ),
          'denied',
        );
        const queryMigration = '20261201001400_discovery_query';
        if (names.includes(queryMigration)) {
          psql(
            'p7_discovery_fixture',
            'SET ROLE ibeseech_migrator;\n' + migration(queryMigration),
          );
          const managementMigration = '20261201001500_discovery_management';
          if (names.includes(managementMigration)) {
            psql(
              'p7_discovery_fixture',
              'SET ROLE ibeseech_migrator;\n' + migration(managementMigration),
            );
            psql(
              'p7_discovery_fixture',
              'SET ROLE ibeseech_migrator;\n' +
                migration('20261202000000_discovery_profile_catalog'),
            );
            assert.equal(
              psql(
                'p7_discovery_fixture',
                `SET ROLE ibeseech_migrator;
              SELECT cardinality(ibeseech.discovery_policy_errors(ibeseech.discovery_policy(1)));`,
              ),
              '0',
            );
            assert.equal(
              psql(
                'p7_discovery_fixture',
                `SET ROLE ibeseech_migrator;
              SELECT cardinality(ibeseech.discovery_policy_errors(jsonb_set(
                ibeseech.discovery_policy(1),'{status}','"disabled"'::jsonb)));`,
              ),
              '0',
            );
            assert.equal(
              psql(
                'p7_discovery_fixture',
                `SET ROLE ibeseech_migrator;
              SELECT ibeseech.discovery_policy_errors(jsonb_set(ibeseech.discovery_policy(1),
                '{queryBudget,maxRequests}','1001'::jsonb)) @> ARRAY['queryBudget'];`,
              ),
              't',
            );
            assert.equal(
              psql(
                'p7_discovery_fixture',
                `SET ROLE ibeseech_migrator;
              SELECT ibeseech.discovery_policy_errors(jsonb_set(ibeseech.discovery_policy(1),
                '{ranking,weights,distance}','90'::jsonb)) @> ARRAY['ranking'];`,
              ),
              't',
            );
            assert.equal(
              psql(
                'p7_discovery_fixture',
                `SET ROLE ibeseech_staff_runtime;
              SELECT has_table_privilege(current_user,'ibeseech.discovery_policy_versions','SELECT')
                OR has_function_privilege(current_user,
                  'ibeseech.staff_discovery_configuration_api(text,text,text,jsonb)','EXECUTE');`,
              ),
              'f',
            );
          }
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_migrator;
            SELECT ibeseech.discovery_csv('a,b,a')='{"a","b"}'::text[],
              ibeseech.discovery_jaccard(ARRAY['a','b'],ARRAY['b','c']);`,
            ),
            't|0.3333333333333333',
          );
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_query('${memberId}',gen_random_uuid(),'0','local',
              '{}'::jsonb,NULL,NULL,10,NULL,NULL,NULL)->>'outcome';`,
            ),
            'unavailable',
          );
          assert.throws(
            () =>
              psql(
                'p7_discovery_fixture',
                `SET ROLE ibeseech_runtime;
            SELECT * FROM ibeseech.discovery_blocks;`,
              ),
            /permission denied/,
          );
          const fixtureSession = psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
            UPDATE ibeseech.accounts SET onboarding_completed_at=now(),updated_at=now()
              WHERE id IN ('${memberId}','${otherId}');
            INSERT INTO ibeseech.admission_policy(id,environment,required_policy_keys)
              VALUES(true,'local',ARRAY['terms']);
            INSERT INTO ibeseech.legal_policy_references(policy_key,version,language,digest,kind)
              VALUES('terms','1','en',repeat('a',64),'ACCEPTANCE');
            INSERT INTO ibeseech.required_legal_policies(policy_key,language,reference_id)
              SELECT policy_key,language,id FROM ibeseech.legal_policy_references;
            INSERT INTO ibeseech.legal_receipts(account_id,reference_id)
              SELECT a.id,l.id FROM ibeseech.accounts a CROSS JOIN ibeseech.legal_policy_references l;
            INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_method)
              VALUES('${memberId}','https://fixture.invalid','viewer','PASSWORD'),
                ('${otherId}','https://fixture.invalid','subject','PASSWORD');
            INSERT INTO ibeseech.member_profiles(account_id)
              VALUES('${memberId}'),('${otherId}');
            INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
              SELECT p.id,1,1,CASE WHEN p.account_id='${memberId}' THEN
                '{"firstName":"Alex","birthDate":"1990-01-01","sex":"man","datingPreference":"women","relationshipIntentions":"long_term","interests":"music,travel"}'::jsonb
                ELSE '{"firstName":"Sam","birthDate":"1992-01-01","sex":"woman","datingPreference":"men","relationshipIntentions":"long_term,short_term","interests":"music,reading"}'::jsonb END
              FROM ibeseech.member_profiles p;
            INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
              SELECT id,1,1,'{"radius":50}'::jsonb FROM ibeseech.member_profiles;
            INSERT INTO ibeseech.location_catalog(version,city_sha256,boundary_sha256,boundary_source,active)
              VALUES('fixture1',repeat('a',64),repeat('b',64),'synthetic fixture',true);
            INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
              VALUES('fixture1','US-TX',extensions.st_multi(extensions.st_geomfromtext(
                'POLYGON((-98 30,-97 30,-97 31,-98 31,-98 30))',4326)));
            INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
              VALUES('fixture1',1,'US-TX','Fixture One',
                extensions.st_setsrid(extensions.st_makepoint(-97.74,30.27),4326)::extensions.geography),
                ('fixture1',2,'US-TX','Fixture Two',
                extensions.st_setsrid(extensions.st_makepoint(-97.75,30.28),4326)::extensions.geography);
            INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,observed_at,expires_at,precise_point)
              SELECT p.id,'fixture1',CASE WHEN p.account_id='${memberId}' THEN 1 ELSE 2 END,
                now(),now()+interval '1 day',c.center
              FROM ibeseech.member_profiles p JOIN ibeseech.location_city_reference c
                ON c.version='fixture1' AND c.geoname_id=CASE WHEN p.account_id='${memberId}' THEN 1 ELSE 2 END;
            INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,position,
                state,expires_at,width,height,processed_bytes)
              SELECT gen_random_uuid(),p.id,'photo','image/jpeg',300000,n,'review',
                now()+interval '1 day',1080,1350,300000
              FROM ibeseech.member_profiles p CROSS JOIN generate_series(0,1) n;
            INSERT INTO ibeseech.discovery_verification_evidence(account_id,environment,level,issuer,expires_at)
              VALUES('${otherId}','local','photo','development_attestation',now()+interval '1 day');
            INSERT INTO ibeseech.account_sessions(account_id,identity_id,provider_session_id,
                original_method,environment,state,created_at,last_seen_at,expires_at,
                access_digest,refresh_digest,sealed_provider,provider_expires_at,
                absolute_deadline,idle_deadline)
              SELECT '${memberId}',i.id,'fixture-session','PASSWORD','local','ACTIVE',now(),now(),
                now()+interval '720 hours','v1.'||repeat('1',64),'v1.'||repeat('2',64),
                'v1.synthetic',now()+interval '720 hours',now()+interval '2160 hours',
                now()+interval '720 hours'
              FROM ibeseech.provider_identities i WHERE i.account_id='${memberId}';
            SELECT id FROM ibeseech.account_sessions WHERE account_id='${memberId}';`,
          );
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_query('${memberId}','${fixtureSession}',
              'v1.'||repeat('1',64),'local','{}'::jsonb,NULL,NULL,10,NULL,NULL,NULL)
              #>> '{items,0,firstName}';`,
            ),
            'Sam',
          );
          const queryCount = (filter) =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT jsonb_array_length(ibeseech.discovery_query('${memberId}','${fixtureSession}',
              'v1.'||repeat('1',64),'local','${JSON.stringify(filter)}'::jsonb,
              NULL,NULL,10,NULL,NULL,NULL)->'items');`,
            );
          assert.equal(queryCount({ datingCategory: 'woman' }), '0');
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
            INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,
              verified_only,paused,shown,last_operation)
            SELECT id,1,1,'standard',false,false,ARRAY['city','approximateDistance','sex'],gen_random_uuid()
            FROM ibeseech.member_profiles WHERE account_id='${otherId}';`,
          );
          assert.equal(queryCount({ datingCategory: 'woman' }), '1');
          assert.equal(queryCount({ datingCategory: 'man' }), '0');
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_query('${memberId}','${fixtureSession}',
              'v1.'||repeat('1',64),'local','{}'::jsonb,NULL,NULL,10,NULL,NULL,999)->>'outcome';`,
            ),
            'conflict',
          );
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_query('${memberId}','${fixtureSession}',
              'v1.'||repeat('1',64),'local','{}'::jsonb,NULL,NULL,10,NULL,NULL,NULL)
              #>> '{items,0,identityVerified}';`,
            ),
            'false',
          );
          const memberSql = (sql) =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
${sql}`,
            );
          const migratorSql = (sql) =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_migrator;
${sql}`,
            );
          const sessionArgs = `'${memberId}','${fixtureSession}','v1.'||repeat('1',64),'local'`;
          const runPage = ({
            slot = 'NULL',
            detail = 'NULL',
            size = 1,
            snapshot = 'NULL',
            key = 'NULL',
            filters = {},
          } = {}) =>
            JSON.parse(
              memberSql(`SELECT ibeseech.discovery_query(${sessionArgs},
              '${JSON.stringify(filters)}'::jsonb,${slot},${detail},${size},${snapshot},${key},NULL);`),
            );
          // Exercise the deployed 41-migration schema before adding public photo verification.
          const candidateSession = migratorSql(`
            INSERT INTO ibeseech.account_sessions(account_id,identity_id,provider_session_id,
              original_method,environment,state,created_at,last_seen_at,expires_at,
              access_digest,refresh_digest,sealed_provider,provider_expires_at,
              absolute_deadline,idle_deadline)
            SELECT i.account_id,i.id,'fixture-candidate-privacy','PASSWORD','local','ACTIVE',
              now(),now(),now()+interval '1 hour','v1.'||repeat('5',64),'v1.'||repeat('6',64),
              'v1.synthetic',now()+interval '1 hour',now()+interval '2160 hours',now()+interval '720 hours'
            FROM ibeseech.provider_identities i WHERE i.account_id='${otherId}'
            RETURNING id;`);
          const candidatePrivacy = (change) =>
            JSON.parse(
              memberSql(`SELECT ibeseech.profile_privacy_full('${otherId}','${candidateSession}',
                'v1.'||repeat('5',64),'local',${change ? `'${JSON.stringify(change)}'::jsonb` : 'NULL'});`),
            );
          const candidate = () => runPage({ detail: `'${otherId}'` }).items[0];
          const preferences = candidatePrivacy();
          assert.equal(preferences.outcome, 'ok');
          assert.ok(
            preferences.optionalFields.includes('relationshipIntentions'),
          );
          assert.equal(candidate().lookingFor, undefined);
          const sharedIntentions = candidatePrivacy({
            version: 1,
            revision: preferences.revision,
            operationId: randomUUID(),
            mode: preferences.mode,
            verifiedOnly: preferences.verifiedOnly,
            paused: preferences.paused,
            shown: [...preferences.shown, 'relationshipIntentions'],
          });
          assert.equal(sharedIntentions.outcome, 'ok');
          assert.equal(runPage().items[0].lookingFor, 'long_term,short_term');
          const hiddenIntentions = candidatePrivacy({
            version: 1,
            revision: sharedIntentions.revision,
            operationId: randomUUID(),
            mode: preferences.mode,
            verifiedOnly: preferences.verifiedOnly,
            paused: preferences.paused,
            shown: preferences.shown,
          });
          assert.equal(hiddenIntentions.outcome, 'ok');
          assert.equal(candidate().lookingFor, undefined);

          migratorSql(
            migration('20261202000100_discovery_public_photo_verification'),
          );
          const impressions = () =>
            Number(
              migratorSql(`SELECT count(*) FROM ibeseech.discovery_exposure
            WHERE viewer_id='${memberId}';`),
            );
          const impressionsBeforeDetail = impressions();
          const detail = () => runPage({ detail: `'${otherId}'` }).items[0];
          assert.equal(detail().photoVerified, false);
          const queryArgs =
            'uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer';
          assert.equal(
            migratorSql(`SELECT
              has_table_privilege('ibeseech_runtime','ibeseech.discovery_verification_evidence','SELECT'),
              has_function_privilege('ibeseech_staff_runtime','ibeseech.discovery_query(${queryArgs})','EXECUTE');`),
            'f|f',
          );
          migratorSql(`INSERT INTO ibeseech.discovery_verification_evidence
            (account_id,environment,level,issuer,issued_at,expires_at) VALUES
            ('${otherId}','development','photo','p12',now(),now()+interval '1 day'),
            ('${otherId}','local','photo','p12',now()-interval '2 days',now()-interval '1 day');`);
          assert.equal(detail().photoVerified, false);
          migratorSql(`INSERT INTO ibeseech.discovery_verification_evidence
            (account_id,environment,level,issuer,expires_at)
            VALUES ('${otherId}','local','photo','p12',now()+interval '1 day');`);
          const photoOnly = detail();
          assert.equal(photoOnly.photoVerified, true);
          assert.equal(photoOnly.identityVerified, false);
          migratorSql(`INSERT INTO ibeseech.discovery_verification_evidence
            (account_id,environment,level,issuer,expires_at)
            VALUES ('${otherId}','local','identity','p12',now()+interval '1 day');`);
          assert.equal(impressions(), impressionsBeforeDetail);
          const both = runPage({ filters: { distance: 5 } }).items[0];
          assert.equal(both.photoVerified, true);
          assert.equal(both.identityVerified, true);
          const impressionsAfterDelivery = impressions();
          migratorSql(`UPDATE ibeseech.discovery_verification_evidence SET revoked_at=now()
            WHERE account_id='${otherId}' AND issuer='p12';`);
          const revoked = detail();
          assert.equal(revoked.photoVerified, false);
          assert.equal(revoked.identityVerified, false);
          assert.equal(impressions(), impressionsAfterDelivery);
          assert.equal(
            runPage({ filters: { distance: 6 } }).outcome,
            'invalid',
          );
          const mediaId = psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
            UPDATE ibeseech.profile_media SET attempt_id=gen_random_uuid(),member_storage=true
              WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');
            SELECT id FROM ibeseech.profile_media
              WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}')
              ORDER BY position LIMIT 1;`,
          );
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_media_authorize('${memberId}','${fixtureSession}',
              'v1.'||repeat('1',64),'local','${otherId}','${mediaId}',NULL)->>'outcome';`,
            ),
            'ok',
          );
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
            SELECT ibeseech.discovery_media_authorize('${memberId}',gen_random_uuid(),
              'v1.'||repeat('1',64),'local','${otherId}','${mediaId}',NULL)->>'outcome';`,
            ),
            'denied',
          );
          assert.equal(impressions(), impressionsBeforeDetail + 1);
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
            UPDATE ibeseech.onboarding_drafts SET answers=jsonb_set(answers,
              '{datingPreference}','"women"'::jsonb)
              WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');`,
          );
          assert.equal(queryCount({}), '0');
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
            UPDATE ibeseech.onboarding_drafts SET answers=jsonb_set(answers,
              '{datingPreference}','"men"'::jsonb)
              WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');
            INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
              VALUES('${memberId}','local','gold','development_attestation',now()+interval '1 day');
            INSERT INTO ibeseech.member_profile_privacy(profile_id,version,revision,mode,
              verified_only,paused,shown,last_operation)
              SELECT id,1,1,'standard',false,false,ARRAY['city'],gen_random_uuid()
              FROM ibeseech.member_profiles WHERE account_id='${otherId}'
              ON CONFLICT (profile_id) DO UPDATE SET shown=excluded.shown;`,
          );
          const savedId = randomUUID();
          const savedCommand = (action, input) =>
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
              SELECT ibeseech.discovery_saved_filter_command('${memberId}',
                '${fixtureSession}','v1.'||repeat('1',64),'local','${action}',
                '${JSON.stringify(input)}'::jsonb)->>'outcome';`,
            );
          assert.equal(
            savedCommand('save', {
              id: savedId,
              label: 'Nearby',
              filters: { datingCategory: 'woman' },
            }),
            'ok',
          );
          assert.equal(savedCommand('list', {}), 'ok');
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_runtime;
              SELECT jsonb_array_length(ibeseech.discovery_saved_filter_command('${memberId}',
                '${fixtureSession}','v1.'||repeat('1',64),'local','list','{}'::jsonb)->'filters');`,
            ),
            '1',
          );
          assert.equal(savedCommand('delete', { id: savedId }), 'ok');
          assert.equal(
            psql(
              'p7_discovery_fixture',
              `SET ROLE ibeseech_staff_runtime;
              SELECT has_table_privilege(current_user,'ibeseech.discovery_saved_filters','SELECT')
                OR has_function_privilege(current_user,
                'ibeseech.discovery_saved_filter_command(uuid,uuid,text,text,text,jsonb)','EXECUTE');`,
            ),
            'f',
          );
          assert.equal(runPage({ filters: { distance: 200 } }).items.length, 0);
          const citySearch = () =>
            JSON.parse(
              memberSql(
                `SELECT ibeseech.discovery_city_search(${sessionArgs},'Fixture');`,
              ),
            ).cities;
          const chooseCity = () =>
            JSON.parse(
              memberSql(
                `SELECT ibeseech.discovery_location_set(${sessionArgs},gen_random_uuid(),'[1]'::jsonb);`,
              ),
            ).outcome;
          assert.deepEqual(citySearch(), []);
          assert.equal(chooseCity(), 'invalid');
          migratorSql(
            "INSERT INTO ibeseech.discovery_active_markets VALUES ('local','US');",
          );
          assert.equal(citySearch().length, 2);
          assert.equal(chooseCity(), 'ok');
          assert.equal(
            runPage({ slot: 1 }).items[0].distanceWithinMiles,
            undefined,
          );
          assert.equal(
            runPage({ slot: 1, filters: { distance: 200 } }).items.length,
            0,
          );
          migratorSql(`
            INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
              SELECT version,'CA',boundary FROM ibeseech.location_market_reference
              WHERE version='fixture1' AND market_code='US-TX';
            UPDATE ibeseech.location_city_reference SET market_code='CA'
              WHERE version='fixture1' AND geoname_id=2;`);
          assert.equal(citySearch().length, 1);
          assert.equal(runPage({ slot: 1 }).items.length, 0);
          migratorSql(`UPDATE ibeseech.location_city_reference SET market_code='US-TX'
            WHERE version='fixture1' AND geoname_id=2;`);
          migratorSql(
            "DELETE FROM ibeseech.discovery_active_markets WHERE environment='local';",
          );
          assert.equal(runPage({ slot: 1 }).outcome, 'invalid');
          assert.equal(runPage().items.length, 1);

          const additional = [randomUUID(), randomUUID(), randomUUID()];
          const accounts = additional.map((id) => `('${id}'::uuid)`).join(',');
          migratorSql(`
            INSERT INTO ibeseech.accounts(id,onboarding_completed_at)
              SELECT id,now() FROM (VALUES ${accounts}) accounts(id);
            INSERT INTO ibeseech.legal_receipts(account_id,reference_id)
              SELECT a.id,l.id FROM (VALUES ${accounts}) a(id) CROSS JOIN ibeseech.legal_policy_references l;
            INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_method)
              SELECT id,'https://fixture.invalid',id::text,'PASSWORD' FROM (VALUES ${accounts}) a(id);
            INSERT INTO ibeseech.member_profiles(account_id) SELECT id FROM (VALUES ${accounts}) a(id);
            INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
              SELECT p.id,1,1,d.answers FROM ibeseech.member_profiles p
              JOIN (VALUES ${accounts}) a(id) ON a.id=p.account_id
              CROSS JOIN ibeseech.onboarding_drafts d
              WHERE d.profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');
            INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
              SELECT p.id,1,1,'{"radius":50}'::jsonb FROM ibeseech.member_profiles p
              JOIN (VALUES ${accounts}) a(id) ON a.id=p.account_id;
            INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,observed_at,expires_at,precise_point)
              SELECT p.id,'fixture1',2,now(),now()+interval '1 day',c.center
              FROM ibeseech.member_profiles p JOIN (VALUES ${accounts}) a(id) ON a.id=p.account_id
              CROSS JOIN ibeseech.location_city_reference c WHERE c.version='fixture1' AND c.geoname_id=2;
            INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,position,
                state,expires_at,width,height,processed_bytes)
              SELECT gen_random_uuid(),p.id,'photo','image/jpeg',300000,n,'review',
                now()+interval '1 day',1080,1350,300000
              FROM ibeseech.member_profiles p JOIN (VALUES ${accounts}) a(id) ON a.id=p.account_id
              CROSS JOIN generate_series(0,1) n;
            INSERT INTO ibeseech.discovery_verification_evidence(account_id,environment,level,issuer,expires_at)
              SELECT id,'local','photo','development_attestation',now()+interval '1 day'
              FROM (VALUES ${accounts}) a(id);`);
          const page1 = runPage();
          assert.ok(page1.snapshotId && page1.nextKey);
          const order =
            migratorSql(`SELECT subject_id FROM ibeseech.discovery_page_keys
            WHERE snapshot_id='${page1.snapshotId}' ORDER BY key;`).split(
              /\r?\n/,
            );
          assert.equal(order.length, 4);
          assert.equal(page1.items[0].id, order[0]);
          migratorSql(`INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id)
            VALUES('${memberId}','${order[1]}');`);
          migratorSql(`INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
            SELECT '${memberId}','${order[2]}',now() FROM generate_series(1,5);`);
          const continuation = {
            snapshot: `'${page1.snapshotId}'`,
            key: page1.nextKey,
          };
          const page2 = runPage(continuation);
          assert.equal(page2.items[0].id, order[2]);
          const impressionsAfterPage = impressions();
          assert.equal(runPage(continuation).items[0].id, order[2]);
          assert.equal(impressions(), impressionsAfterPage);
          assert.equal(
            runPage({ ...continuation, key: page2.nextKey }).items[0].id,
            order[3],
          );
          migratorSql(`UPDATE ibeseech.accounts SET lifecycle='SUSPENDED'
            WHERE id IN (SELECT id FROM (VALUES ${accounts}) a(id));
            DELETE FROM ibeseech.discovery_blocks WHERE blocker_id='${memberId}';`);
          const oldHead = Number(
            migratorSql('SELECT ibeseech.onboarding_configuration_current()'),
          );
          const extendedDraft = (patch = null) => {
            const args = patch
              ? `gen_random_uuid(),${patch.revision},'${JSON.stringify(patch.answers)}'::jsonb`
              : 'NULL,NULL,NULL';
            return JSON.parse(
              memberSql(`SELECT ibeseech.onboarding_draft_full(
              ${sessionArgs},1,${args},${oldHead});`),
            );
          };
          const previousDraft = extendedDraft();
          assert.equal(previousDraft.outcome, 'ok');
          for (const key of ['cannabis', 'pets', 'occupationCategory']) {
            assert.equal(
              previousDraft.fields.find((field) => field.key === key).required,
              false,
            );
          }
          const cannabisSaved = extendedDraft({
            revision: previousDraft.revision,
            answers: { cannabis: 'never' },
          });
          assert.equal(cannabisSaved.answers.cannabis, 'never');
          assert.equal(
            cannabisSaved.answers.firstName,
            previousDraft.answers.firstName,
          );
          const legacyDraft = JSON.parse(
            memberSql(`SELECT ibeseech.onboarding_draft(
            ${sessionArgs},1,NULL,NULL,NULL,NULL);`),
          );
          assert.equal(legacyDraft.answers.cannabis, undefined);
          assert.equal(
            legacyDraft.fields.some((field) => field.key === 'cannabis'),
            false,
          );
          const privacy = (extended, revision, shown) => {
            const change = JSON.stringify({
              version: 1,
              revision,
              operationId: randomUUID(),
              mode: 'standard',
              verifiedOnly: false,
              paused: false,
              shown,
            });
            return JSON.parse(
              memberSql(
                `SELECT ibeseech.${extended ? 'profile_privacy_full' : 'profile_privacy_command'}(
                ${sessionArgs},'${change}'::jsonb);`,
              ),
            );
          };
          const shared = privacy(true, 0, [
            'cannabis',
            'recentlyActive',
            'city',
          ]);
          assert.deepEqual(shared.shown, [
            'cannabis',
            'city',
            'recentlyActive',
          ]);
          assert.equal(shared.preview.cannabis, 'never');
          const oldClient = privacy(false, shared.revision, []);
          assert.deepEqual(oldClient.shown, []);
          const afterLegacyEdit = JSON.parse(
            memberSql(
              `SELECT ibeseech.profile_privacy_full(${sessionArgs},NULL);`,
            ),
          );
          assert.deepEqual(afterLegacyEdit.shown, [
            'cannabis',
            'recentlyActive',
          ]);
          assert.equal(
            migratorSql(`SELECT onboarding_completed_at IS NOT NULL FROM ibeseech.accounts
            WHERE id='${memberId}';`),
            't',
          );
          assert.equal(
            migratorSql(`SELECT ibeseech.onboarding_configuration(1)->'fields' @>
            '[{"key":"cannabis","enabled":false}]'::jsonb;`),
            't',
          );

          const catalogCases = {
            datingCategory: 'woman',
            relationshipIntentions: 'long_term',
            relationshipStructure: 'monogamous',
            children: 'no_children',
            familyPlans: 'want_children',
            religion: 'christian',
            languages: 'lang_en',
            smoking: 'never_smoke',
            drinking: 'never_drink',
            cannabis: 'never',
            hasBiography: true,
            age: [18, 90],
            distance: 50,
            identityVerified: true,
            minimumPhotos: 2,
            height: [160, 180],
            education: 'bachelor',
            occupation: 'technology',
            fitness: 'regularly',
            pets: 'dog',
            diet: 'vegan',
            zodiac: 'leo',
            loveLanguage: 'quality_time',
            communicationStyle: 'texting',
            interests: 'music',
            personalityType: 'introvert',
            recentlyActive: true,
          };
          const answers = {
            sex: 'woman',
            relationshipIntentions: 'long_term,marriage',
            relationshipStructure: 'monogamous',
            children: 'no_children',
            familyPlans: 'want_children',
            religion: 'christian',
            languages: 'lang_en,lang_fr',
            smoking: 'never_smoke',
            drinking: 'never_drink',
            cannabis: 'never',
            biography: 'Fixture biography',
            height: '170 cm',
            educationLevel: 'bachelor',
            occupationCategory: 'technology',
            fitness: 'regularly',
            pets: 'dog,cat',
            diet: 'vegan',
            zodiac: 'leo',
            loveLanguage: 'quality_time',
            communicationStyle: 'texting',
            interests: 'music,reading',
            personalityType: 'introvert',
          };
          const sqlCases = Object.entries(catalogCases)
            .map(([id, value]) => `('${id}','${JSON.stringify(value)}'::jsonb)`)
            .join(',');
          assert.equal(
            migratorSql(`SELECT count(*) FROM (VALUES ${sqlCases}) filters(id,value)
            WHERE ibeseech.discovery_filter_match(id,value,'${JSON.stringify(answers)}'::jsonb,
              ibeseech.profile_optional_visibility_fields(),30,5,2,true,true)
              AND ibeseech.discovery_filters_valid(jsonb_build_object(id,value),'gold',ibeseech.discovery_policy(1));`),
            String(Object.keys(catalogCases).length),
          );
          assert.equal(
            migratorSql(`SELECT count(*) FROM (VALUES ${sqlCases}) filters(id,value)
            WHERE ibeseech.discovery_filters_valid(jsonb_build_object(id,value),'free',ibeseech.discovery_policy(1));`),
            '15',
          );
          const hidden = [
            'datingCategory',
            'relationshipIntentions',
            'religion',
            'cannabis',
            'pets',
            'height',
            'recentlyActive',
          ];
          assert.equal(
            migratorSql(`SELECT count(*) FROM (VALUES ${sqlCases}) filters(id,value)
            WHERE id=ANY(ARRAY[${hidden.map((id) => `'${id}'`).join(',')}]) AND ibeseech.discovery_filter_match(
              id,value,'${JSON.stringify(answers)}'::jsonb,'{}'::text[],30,5,2,true,true);`),
            '0',
          );

          migratorSql(`
            UPDATE ibeseech.onboarding_drafts d SET answers=d.answers||'${JSON.stringify(answers)}'::jsonb
              FROM ibeseech.member_profiles p WHERE p.id=d.profile_id AND p.account_id='${otherId}';
            INSERT INTO ibeseech.account_sessions(account_id,identity_id,provider_session_id,
              original_method,environment,state,created_at,last_seen_at,expires_at,access_digest,refresh_digest,
              sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
            SELECT i.account_id,i.id,'fixture-recent','PASSWORD','local','ACTIVE',now(),now(),now()+interval '1 hour',
              'v1.'||repeat('3',64),'v1.'||repeat('4',64),'v1.synthetic',now()+interval '1 hour',
              now()+interval '2160 hours',now()+interval '720 hours'
            FROM ibeseech.provider_identities i WHERE i.account_id='${otherId}';`);
          assert.equal(
            runPage({ filters: { recentlyActive: true } }).items.length,
            0,
          );
          assert.equal(runPage({ filters: { pets: 'dog' } }).items.length, 0);
          migratorSql(`UPDATE ibeseech.member_profile_privacy SET shown=shown||ARRAY['recentlyActive','pets','cannabis']
            WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');`);
          const visible = runPage({
            filters: { recentlyActive: true, pets: 'dog', cannabis: 'never' },
          }).items[0];
          assert.equal(visible.recentlyActive, true);
          assert.equal(visible.lifestyle.pets, 'dog,cat');
          assert.equal(visible.lifestyle.cannabis, 'never');
          assert.equal(visible.lookingFor, undefined);
          assert.equal(visible.commonGround.intentions, undefined);
          assert.equal(visible.lastActivityAt, undefined);
          const privacyRows = () =>
            migratorSql(`SELECT jsonb_agg(to_jsonb(p) ORDER BY p.profile_id)
            FROM ibeseech.member_profile_privacy p;`);
          const existingPrivacy = privacyRows();
          migratorSql(migration('20261202000200_new_profile_sharing_defaults'));
          assert.equal(privacyRows(), existingPrivacy);
          migratorSql(migration('20261202000300_member_presence'));
          assert.equal(privacyRows(), existingPrivacy);
          const presenceCommand = (
            providerSession,
            foreground,
            unauthorized = false,
          ) => {
            const id = migratorSql(`SELECT id FROM ibeseech.account_sessions
              WHERE provider_session_id='${providerSession}' AND account_id='${otherId}';`);
            const digest = unauthorized
              ? '0'
              : providerSession === 'fixture-recent'
                ? '3'
                : '5';
            return JSON.parse(
              psql(
                'p7_discovery_fixture',
                `
              SET ROLE ibeseech_runtime;
              SELECT ibeseech.member_presence_update('${otherId}','${id}','v1.${digest.repeat(64)}','local',${foreground});
            `,
              ),
            );
          };
          assert.equal(
            migratorSql(`SELECT
            has_table_privilege('ibeseech_runtime','ibeseech.member_presence','SELECT'),
            has_function_privilege('ibeseech_staff_runtime','ibeseech.member_presence_update(uuid,uuid,text,text,boolean)','EXECUTE');`),
            'f|f',
          );
          assert.equal(runPage().items[0].activityStatus, undefined);
          assert.equal(
            presenceCommand('fixture-recent', true).heartbeatSeconds,
            60,
          );
          assert.equal(runPage().items[0].activityStatus, undefined);
          assert.equal(
            runPage({ filters: { recentlyActive: true } }).items.length,
            0,
          );
          migratorSql(`UPDATE ibeseech.member_profile_privacy SET shown=shown||ARRAY['online']
            WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');
            INSERT INTO ibeseech.account_sessions(account_id,identity_id,provider_session_id,
              original_method,environment,state,created_at,last_seen_at,expires_at,access_digest,refresh_digest,
              sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
            SELECT i.account_id,i.id,'fixture-device-two','PASSWORD','local','ACTIVE',now(),now(),now()+interval '1 hour',
              'v1.'||repeat('5',64),'v1.'||repeat('6',64),'v1.synthetic',now()+interval '1 hour',
              now()+interval '2160 hours',now()+interval '720 hours'
            FROM ibeseech.provider_identities i WHERE i.account_id='${otherId}';`);
          assert.equal(runPage().items[0].activityStatus, 'online');
          assert.equal(detail().activityStatus, 'online');
          assert.equal(
            presenceCommand('fixture-recent', false, true).outcome,
            'denied',
          );
          const subjectSession =
            migratorSql(`SELECT id FROM ibeseech.account_sessions
            WHERE provider_session_id='fixture-recent' AND account_id='${otherId}';`);
          const readSubjectPrivacy = (activity) =>
            JSON.parse(
              memberSql(
                `SELECT ibeseech.${activity ? 'profile_privacy_presence' : 'profile_privacy_full'}(
              '${otherId}','${subjectSession}','v1.${'3'.repeat(64)}','local',NULL);`,
              ),
            );
          assert.ok(readSubjectPrivacy(true).shown.includes('online'));
          const olderPrivacy = readSubjectPrivacy(false);
          assert.ok(!olderPrivacy.optionalFields.includes('online'));
          assert.ok(!olderPrivacy.shown.includes('online'));
          const olderWrite = {
            version: 1,
            revision: olderPrivacy.revision,
            operationId: randomUUID(),
            mode: olderPrivacy.mode,
            verifiedOnly: olderPrivacy.verifiedOnly,
            paused: olderPrivacy.paused,
            shown: olderPrivacy.shown,
          };
          assert.equal(
            JSON.parse(
              memberSql(
                `SELECT ibeseech.profile_privacy_full(
              '${otherId}','${subjectSession}','v1.${'3'.repeat(64)}','local','${JSON.stringify(olderWrite)}');`,
              ),
            ).outcome,
            'ok',
          );
          assert.ok(readSubjectPrivacy(true).shown.includes('online'));

          assert.equal(detail().lastSeenAt, undefined);
          assert.equal(
            presenceCommand('fixture-device-two', true).outcome,
            'ok',
          );
          assert.equal(presenceCommand('fixture-recent', false).outcome, 'ok');
          assert.equal(runPage().items[0].activityStatus, 'online');
          migratorSql(`UPDATE ibeseech.member_presence SET heartbeat_at=now()-interval '2 minutes'
            WHERE session_id=(SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='fixture-device-two');`);
          assert.equal(runPage().items[0].activityStatus, 'recently_active');
          assert.equal(
            runPage({ filters: { recentlyActive: true } }).items.length,
            1,
          );
          migratorSql(`UPDATE ibeseech.member_profile_privacy SET shown=array_remove(shown,'recentlyActive')
            WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');`);
          assert.equal(runPage().items[0].activityStatus, undefined);
          assert.equal(
            runPage({ filters: { recentlyActive: true } }).items.length,
            0,
          );
          assert.equal(
            presenceCommand('fixture-device-two', true).outcome,
            'ok',
          );
          assert.equal(runPage().items[0].activityStatus, 'online');
          migratorSql(`UPDATE ibeseech.member_profile_privacy SET shown=shown||ARRAY['recentlyActive']
            WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');
            UPDATE ibeseech.member_presence SET heartbeat_at=now()-interval '30 minutes';`);
          assert.equal(runPage().items[0].activityStatus, undefined);
          assert.equal(
            runPage({ filters: { recentlyActive: true } }).items.length,
            0,
          );
          assert.equal(
            migratorSql(`SELECT
            ibeseech.discovery_presence_settings_valid(ibeseech.discovery_presence_defaults()),
            ibeseech.discovery_presence_settings_valid('{"heartbeatSeconds":60,"onlineTimeoutSeconds":119,"recentlyActiveSeconds":1800}'),
            ibeseech.discovery_policy_errors(ibeseech.discovery_policy(1))::text;`),
            't|f|{}',
          );

          assert.equal(queryCount({ interests: 'music' }), '0');
          assert.equal(queryCount({}), '1');
          psql(
            'p7_discovery_fixture',
            `SET ROLE ibeseech_migrator;
            UPDATE ibeseech.device_dating_location SET observed_at=now()-interval '2 days',
              expires_at=now()-interval '1 day'
              WHERE profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}');`,
          );
          assert.equal(queryCount({}), '0');

          assert.equal(
            memberSql(`SELECT has_function_privilege(current_user,
              'ibeseech.initialize_new_profile_sharing()','EXECUTE');`),
            'f',
          );

          const newMember = randomUUID();
          const newSession = migratorSql(`
            INSERT INTO ibeseech.accounts(id) VALUES('${newMember}');
            INSERT INTO ibeseech.legal_receipts(account_id,reference_id)
              SELECT '${newMember}',id FROM ibeseech.legal_policy_references;
            INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_method)
              VALUES('${newMember}','https://fixture.invalid','new-sharing-defaults','PASSWORD');
            INSERT INTO ibeseech.account_sessions(account_id,identity_id,provider_session_id,
              original_method,environment,state,created_at,last_seen_at,expires_at,
              access_digest,refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline)
            SELECT i.account_id,i.id,'fixture-new-sharing','PASSWORD','local','ACTIVE',
              now(),now(),now()+interval '1 hour','v1.'||repeat('7',64),'v1.'||repeat('8',64),
              'v1.synthetic',now()+interval '1 hour',now()+interval '2160 hours',now()+interval '720 hours'
            FROM ibeseech.provider_identities i WHERE i.account_id='${newMember}'
            RETURNING id;`);
          const newMemberArgs = `'${newMember}','${newSession}','v1.'||repeat('7',64),'local'`;
          const newDraft = JSON.parse(
            memberSql(`SELECT ibeseech.onboarding_draft_full(
              ${newMemberArgs},1,NULL,NULL,NULL,NULL);`),
          );
          assert.equal(newDraft.outcome, 'ok');
          const firstAnswer = JSON.parse(
            memberSql(`SELECT ibeseech.onboarding_draft_full(
              ${newMemberArgs},1,gen_random_uuid(),0,'{"firstName":"Casey"}',${newDraft.configurationRevision});`),
          );
          assert.equal(firstAnswer.outcome, 'ok');
          const newPrivacy = JSON.parse(
            memberSql(
              `SELECT ibeseech.profile_privacy_full(${newMemberArgs},NULL);`,
            ),
          );
          assert.equal(newPrivacy.outcome, 'ok');
          assert.equal(newPrivacy.revision, 1);
          for (const field of [
            'relationshipIntentions',
            'biography',
            'pets',
            'smoking',
            'approximateDistance',
          ]) {
            assert.ok(newPrivacy.shown.includes(field), field);
          }
          for (const field of [
            'birthDate',
            'sex',
            'datingPreference',
            'religion',
            'children',
            'familyPlans',
            'relationshipStructure',
            'cannabis',
            'recentlyActive',
          ]) {
            assert.ok(!newPrivacy.shown.includes(field), field);
          }
          migratorSql(`
            UPDATE ibeseech.accounts SET onboarding_completed_at=now() WHERE id='${newMember}';
            UPDATE ibeseech.onboarding_drafts d SET answers=prior.answers||'{"firstName":"Casey"}'::jsonb
              FROM ibeseech.onboarding_drafts prior
              WHERE prior.profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${otherId}')
                AND d.profile_id=(SELECT id FROM ibeseech.member_profiles WHERE account_id='${newMember}');
            INSERT INTO ibeseech.dating_preferences(profile_id,version,revision,answers)
              SELECT id,1,1,'{"radius":50}' FROM ibeseech.member_profiles WHERE account_id='${newMember}';
            INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,observed_at,expires_at,precise_point)
              SELECT p.id,'fixture1',2,now(),now()+interval '1 day',c.center
              FROM ibeseech.member_profiles p CROSS JOIN ibeseech.location_city_reference c
              WHERE p.account_id='${newMember}' AND c.version='fixture1' AND c.geoname_id=2;
            INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,position,
              state,expires_at,width,height,processed_bytes)
              SELECT gen_random_uuid(),p.id,'photo','image/jpeg',300000,n,'review',
                now()+interval '1 day',1080,1350,300000
              FROM ibeseech.member_profiles p CROSS JOIN generate_series(0,1) n
              WHERE p.account_id='${newMember}';
            INSERT INTO ibeseech.discovery_verification_evidence(account_id,environment,level,issuer,expires_at)
              VALUES('${newMember}','local','photo','development_attestation',now()+interval '1 day');`);
          const discoverNewProfile = () =>
            runPage({ detail: `'${newMember}'` }).items[0];
          const projected = discoverNewProfile();
          assert.equal(projected.lookingFor, 'long_term,marriage');
          assert.equal(projected.lifestyle.religion, undefined);
          assert.equal(projected.lifestyle.cannabis, undefined);
          assert.equal(projected.birthDate, undefined);
          const hideIntentions = JSON.stringify({
            version: 1,
            revision: newPrivacy.revision,
            operationId: randomUUID(),
            mode: newPrivacy.mode,
            verifiedOnly: newPrivacy.verifiedOnly,
            paused: newPrivacy.paused,
            shown: newPrivacy.shown.filter(
              (field) => field !== 'relationshipIntentions',
            ),
          });
          const savedNewPrivacy = JSON.parse(
            memberSql(
              `SELECT ibeseech.profile_privacy_full(${newMemberArgs},'${hideIntentions}'::jsonb);`,
            ),
          );
          assert.equal(savedNewPrivacy.outcome, 'ok');
          assert.equal(discoverNewProfile().lookingFor, undefined);

          migratorSql(`INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
            SELECT '${memberId}',date_trunc('minute',now())+offset_minutes*interval '1 minute',60
            FROM generate_series(0,1) offset_minutes
            ON CONFLICT (account_id,window_start) DO UPDATE SET requests=excluded.requests;`);
          assert.equal(
            runPage({ filters: { distance: 200 } }).outcome,
            'rate_limited',
          );
          assert.equal(
            runPage({ detail: `'${otherId}'` }).outcome,
            'rate_limited',
          );
        }
      }
      await context.test(
        'P8.1 assurance clean install, upgrade and protected decisions',
        () => verifyAssuranceFoundation({ container, psql, names, migration }),
      );
      await context.test(
        'P8 reciprocal Discovery, private media and protected Location Management',
        () => verifyReciprocalDiscovery({ psql, names, migration, container }),
      );
    } finally {
      docker(['rm', '-f', container]);
    }
  },
);
