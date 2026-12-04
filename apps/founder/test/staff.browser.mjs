import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { chromium } from 'playwright-core';
import pg from 'pg';
import {
  StaffGateway,
  StaffCrypto,
  staffDatabaseSigningKey,
  staffToken,
} from '@ibeseech/database/staff';
import {
  hashStaffPassword,
  staffTotp,
} from '../../../database/dist/src/staff-crypto.js';
import { androidOnboardingFixture } from './dynamic-onboarding-device.mjs';
import { verifyFounderShell } from './founder.browser.mjs';
import { verifyStaffFoundation } from './staff-foundation.browser.mjs';
import {
  verifyAdminScreens,
  verifyStaffAdministration,
} from './staff-administration.browser.mjs';
import {
  verifyMemberAdministration,
  verifyMemberScreens,
} from './member-registration.browser.mjs';

const database = 'staff_fixture';
let origin;
const privateEntry = '/fixture-staff-entry/redeem';
const localPassword = randomBytes(24).toString('base64url');
const fixtureRole = 'ibeseech_staff_runtime';
const config = {
  key: staffToken(),
  tokenSeconds: 300,
  idleSeconds: 900,
  lifetimeSeconds: 28_800,
};
const databaseMigrations = new URL(
  '../../../database/migrations/',
  import.meta.url,
);
const legacyOperation = randomUUID();
const legacyAnswer = 'Synthetic \u201clegacy\u201d "quoted"';
const legacyFingerprint = createHash('sha256')
  .update(JSON.stringify([1, 0, 'firstName', legacyAnswer]))
  .digest('hex');
const migrations = readdirSync(databaseMigrations)
  .filter((name) => /^\d{14}_/.test(name))
  .filter(
    (name) =>
      !process.env.IB_TEST_LAST_MIGRATION ||
      name <= process.env.IB_TEST_LAST_MIGRATION,
  )
  .sort()
  .map((name) =>
    readFileSync(new URL(`${name}/migration.sql`, databaseMigrations), 'utf8'),
  );
const tools = (args, options = {}) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    ...options,
  }).trim();
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function totp(key, offset = 0) {
  let buffer = 0;
  let bits = 0;
  const bytes = [];
  for (const letter of key) {
    const value = alphabet.indexOf(letter);
    assert.notEqual(value, -1);
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) bytes.push((buffer >>> (bits -= 8)) & 255);
  }
  return staffTotp(
    Buffer.from(bytes),
    Math.floor(Date.now() / 30_000) + offset,
  );
}

async function ready(check) {
  for (let count = 0; count < 90; count++) {
    try {
      if (await check()) return;
    } catch {
      // Readiness is bounded. The copied test logs contain no credential data.
    }
    await delay(500);
  }
  throw new Error('Local fixture did not become ready.');
}

test(
  'local staff authentication, gateway and browser',
  { timeout: 210_000 },
  async (t) => {
    const administratorPassword = randomBytes(24).toString('hex');
    const runtimePassword = randomBytes(24).toString('hex');
    const container = tools(
      [
        'run',
        '--pull',
        'never',
        '--rm',
        '--label',
        'ibeseech.task=P5-T002',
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
      { env: { ...process.env, POSTGRES_PASSWORD: administratorPassword } },
    );
    const policySql = `SET ibeseech.staff_policy = '${JSON.stringify({
      mode: 'invite_only',
      limits: {
        total: 100,
        founder: 1,
        administrator: 5,
        moderator: 20,
        reviewer: 30,
      },
    })}';`;
    const psql = (name, sql) =>
      tools(
        [
          'exec',
          '-i',
          container,
          'psql',
          '-XqAt',
          '-U',
          'postgres',
          '-d',
          name,
          '-v',
          'ON_ERROR_STOP=1',
        ],
        { input: policySql + '\n' + sql },
      );
    const provisionStaffKey = (target, key = config.key) => {
      psql(
        target,
        `SET ROLE ibeseech_migrator; INSERT INTO ibeseech.staff_database_keys(environment,signing_key)
        VALUES ('local',decode('${staffDatabaseSigningKey(key).toString('hex')}','hex'));`,
      );
    };
    const docker = (...args) => tools(['exec', container, ...args]);
    let gateway;
    let pool;
    let web;
    let browser;
    try {
      await ready(
        () => !!docker('pg_isready', '-h', '127.0.0.1', '-U', 'postgres'),
      );
      // The cached Supabase image reserves extension provisioning for its admin.
      // All roles and databases in this container are disposable fixture state.
      docker(
        'psql',
        '-U',
        'supabase_admin',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        'ALTER ROLE postgres SUPERUSER',
      );
      const mapped = /^127\.0\.0\.1:(\d+)$/.exec(
        tools(['port', container, '5432/tcp']),
      );
      assert.ok(mapped);
      const port = Number(mapped[1]);
      const databaseUrl = new URL(`postgresql://127.0.0.1:${port}/${database}`);
      databaseUrl.username = fixtureRole;
      databaseUrl.password = runtimePassword;
      pool = new pg.Pool({
        host: '127.0.0.1',
        port,
        user: 'postgres',
        password: administratorPassword,
        database,
        onConnect: (client) => client.query(policySql),
      });
      psql(
        'postgres',
        `
      CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE ROLE ibeseech_runtime LOGIN NOINHERIT NOBYPASSRLS PASSWORD '${runtimePassword}';
      CREATE ROLE ${fixtureRole} LOGIN NOINHERIT NOBYPASSRLS PASSWORD '${runtimePassword}';
      CREATE DATABASE ${database};
      CREATE DATABASE staff_clean;
      CREATE DATABASE staff_t000;
      CREATE DATABASE staff_upgrade;
      CREATE DATABASE ibeseech_p4_t003;
      COMMENT ON DATABASE ibeseech_p4_t003 IS 'disposable P4-T003 only';
      CREATE DATABASE staff_restore;
      CREATE DATABASE p5_upgrade;
      CREATE DATABASE p5_upgrade_restore;
    `,
      );
      const installPostgis = `
      CREATE SCHEMA IF NOT EXISTS extensions;
      CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
      GRANT USAGE ON SCHEMA extensions TO ibeseech_migrator;
    `;
      for (const target of [
        database,
        'staff_clean',
        'staff_t000',
        'staff_upgrade',
        'ibeseech_p4_t003',
        'staff_restore',
        'p5_upgrade',
        'p5_upgrade_restore',
      ]) {
        psql(target, installPostgis);
      }
      const provision = `
      CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
      REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
      GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime;
      SET ROLE ibeseech_migrator;
    `;
      await t.test('clean apply and upgrade preserve P4 and T001 scope', () => {
        assert.ok(
          migrations.length >= 41,
          'The browser fixture requires the P7 profile catalog',
        );
        psql('staff_clean', provision + migrations.join('\n'));
        psql(database, provision + migrations.slice(0, 3).join('\n'));
        psql(database, 'INSERT INTO ibeseech.accounts DEFAULT VALUES;');
        const before = psql(database, 'SELECT id FROM ibeseech.accounts');
        psql(
          database,
          'SET ROLE ibeseech_migrator;\n' + migrations.slice(3).join('\n'),
        );
        assert.equal(
          psql(database, 'SELECT id FROM ibeseech.accounts'),
          before,
        );
        assert.equal(
          psql(
            'staff_clean',
            'SELECT count(*) FROM ibeseech.authorization_staff',
          ),
          '0',
        );
        assert.equal(
          psql(
            database,
            `SELECT
        has_function_privilege('ibeseech_runtime','ibeseech.staff_api(text,text,jsonb)','EXECUTE'),
        has_table_privilege('${fixtureRole}','ibeseech.staff_credentials','SELECT'),
        has_function_privilege('${fixtureRole}','ibeseech.staff_bootstrap(text,text,text)','EXECUTE'),
        has_function_privilege('${fixtureRole}','ibeseech.authorization_assign_role(text,uuid,uuid,text,boolean,timestamptz)','EXECUTE'),
        has_function_privilege('ibeseech_runtime','ibeseech.staff_member_admin_api(text,text,text,jsonb,bigint,boolean)','EXECUTE'),
        has_table_privilege('${fixtureRole}','ibeseech.registration_policy_proposals','SELECT'),
        has_table_privilege('${fixtureRole}','ibeseech.accounts','SELECT'),
        has_table_privilege('${fixtureRole}','ibeseech.admission_policy','UPDATE');`,
          ),
          'f|f|f|f|f|f|f|f',
        );
        assert.equal(
          psql(
            database,
            `SELECT ibeseech.staff_member_admin_api(
          'development',repeat('a',64),'member.list','{}'::jsonb,2,true)->>'ok'`,
          ),
          'false',
        );
      });
      provisionStaffKey(database);
      await t.test(
        'T000 staff registration, MFA, recovery and authority lifecycle',
        async () => {
          psql('staff_t000', provision + migrations.join('\n'));
          const custody = staffToken();
          provisionStaffKey('staff_t000', custody);
          const staffFixtureUrl = new URL(databaseUrl);
          staffFixtureUrl.pathname = '/staff_t000';
          await verifyStaffFoundation({
            databaseUrl: staffFixtureUrl.href,
            custody,
            sql: (query) => psql('staff_t000', query),
            totp,
          });
        },
      );
      await t.test(
        'member HTTP signup and staff enrollment can independently use the same email',
        async (scenario) => {
          const target = 'ibeseech_p4_t003';
          psql(target, provision);
          const [
            { createPasswordFixture, fixtureConfig },
            { createApiApplication },
            { readApiConfiguration },
            { readStaffRegistration },
          ] = await Promise.all([
            import('../../api/tests/fixtures/password-fixture.mjs'),
            import('../../api/dist/bootstrap.js'),
            import('../../api/dist/config/api-configuration.js'),
            import('@ibeseech/configuration/server'),
          ]);
          const fixture = await createPasswordFixture(scenario, {
            port,
            adminPassword: administratorPassword,
            runtimePassword,
          });
          psql(
            target,
            'SET ROLE ibeseech_migrator;\n' + migrations.slice(3).join('\n'),
          );
          provisionStaffKey(target);
          await fixture.admin.query(
            'UPDATE ibeseech.admission_policy SET enabled=true,password_enabled=true',
          );
          const email = 'member-and-staff@example.invalid';
          const memberPassword = 'Fixture-MemberPassword1!';
          const founderCode = staffToken();
          const staffUrl = new URL(databaseUrl);
          staffUrl.pathname = '/' + target;
          const staff = new StaffGateway({
            ...config,
            databaseUrl: staffUrl.href,
            staffRegistration: readStaffRegistration({
              FOUNDER_1: founderCode,
            }),
          });
          scenario.after(() => staff.close());
          const input = {
            ...fixtureConfig,
            PUBLIC_REGISTRATION_ALLOWED: 'true',
            LIMIT_USER: '10',
          };
          const member = await createApiApplication(
            readApiConfiguration(input),
            async () => ({ client: fixture.db.client, close: async () => {} }),
            undefined,
            {
              configuration: input,
              sessions: fixture.makeService(),
              registration: fixture.makeRegistration(10),
            },
          );
          scenario.after(() => member.close());
          const http = member.getHttpAdapter().getInstance();
          const send = (path, payload, token) =>
            http.inject({
              method: 'POST',
              url: '/auth/' + path,
              payload,
              ...(token
                ? { headers: { authorization: 'Bearer ' + token } }
                : {}),
            });
          const signup = await send('register', {
            email,
            password: memberPassword,
            confirmation: memberPassword,
            language: 'en',
            evidence: [fixture.policy],
            operationId: randomUUID(),
          });
          assert.equal(signup.statusCode, 202);
          const memberLogin = await send('password', {
            email,
            password: memberPassword,
          });
          assert.equal(memberLogin.statusCode, 200);
          const memberToken = memberLogin.json().accessToken;
          const memberSession = await send(
            'session/restore',
            undefined,
            memberToken,
          );
          assert.equal(memberSession.statusCode, 200);
          const browser = staffToken();
          assert.equal(
            (await staff.password(email, memberPassword, browser)).ok,
            false,
          );
          const staged = await staff.enroll(
            email,
            localPassword,
            founderCode,
            browser,
          );
          assert.equal(staged.ok, true);
          const mfa = await staff.verify(
            staged.token,
            browser,
            totp(staged.setupKey),
          );
          assert.equal(
            (await staff.redeem(mfa.gateway, browser, true)).profileRequired,
            true,
          );
          const staffSession = await staff.completeProfile(
            mfa.gateway,
            browser,
            'Standalone staff profile',
            email,
          );
          assert.equal(staffSession.ok, true);
          const currentStaff = await staff.session(staffSession.session);
          assert.equal(currentStaff.role, 'founder');
          assert.notEqual(currentStaff.staff, memberSession.json().accountId);
          assert.equal((await staff.session(memberToken)).ok, false);
          assert.equal(
            (await send('session/restore', undefined, staffSession.session))
              .statusCode,
            401,
          );
          assert.equal(
            (await send('password', { email, password: localPassword }))
              .statusCode,
            401,
          );
          assert.equal(
            (await send('session/restore', undefined, memberToken)).statusCode,
            200,
          );
          assert.equal((await staff.session(staffSession.session)).ok, true);
          await scenario.test(
            'signed configuration preserves cohorts and audits rollback',
            async (configurationTest) => {
              const signed = (operation, data) =>
                staff.admin(
                  staffSession.session,
                  'onboarding.' + operation,
                  data,
                );
              const state = await signed('state');
              assert.equal(state.ok, true);
              const initialRevision = state.revision;
              assert.equal(initialRevision, 2);
              assert.equal(state.canPublish, true);
              assert.equal(state.draft.id, null);
              assert.equal(state.draft.generation, null);
              assert.equal(state.draft.base_revision, null);
              assert.equal(state.draft.settings, null);
              assert.equal(
                (await staff.admin(memberToken, 'onboarding.state')).ok,
                false,
              );
              const [{ AUTHENTICATION }, { ProfileMedia }] = await Promise.all([
                import('../../api/dist/auth/auth-controller.js'),
                import('../../api/dist/media/profile-media.js'),
              ]);
              const mediaApi = new ProfileMedia(() => fixture.db.client, {});
              member.get(AUTHENTICATION).profileMedia = mediaApi;
              configurationTest.after(() => mediaApi.onApplicationShutdown());
              const android = await androidOnboardingFixture(
                configurationTest,
                http,
                memberToken,
              );
              const memberId = memberSession.json().accountId;
              await fixture.admin.query(
                `
                INSERT INTO ibeseech.member_profiles(account_id) VALUES ($1) ON CONFLICT (account_id) DO NOTHING
              `,
                [memberId],
              );
              await fixture.admin.query(
                `
                INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
                SELECT id,1,1,'{"firstName":"Fixture member","sex":"woman","birthDate":"1995-01-01",
                  "datingPreference":"both","relationshipIntentions":"long_term"}'
                FROM ibeseech.member_profiles WHERE account_id=$1
              `,
                [memberId],
              );
              await fixture.admin.query(
                `
                INSERT INTO ibeseech.profile_media(id,profile_id,kind,original_mime,declared_bytes,position,state,expires_at)
                SELECT gen_random_uuid(),p.id,'photo','image/jpeg',1000,n,'review',now()+interval '1 day'
                FROM ibeseech.member_profiles p CROSS JOIN generate_series(0,1) n WHERE p.account_id=$1
              `,
                [memberId],
              );
              const memberGet = (route) =>
                http.inject({
                  url: '/auth/onboarding' + route,
                  headers: { authorization: 'Bearer ' + memberToken },
                });
              const baseline = {
                revision: initialRevision,
                first: 'firstName',
                title: 'Religion',
                occupationRequired: false,
                radiusDefault: 25,
                minPhotos: 2,
                minVideos: 0,
                photoCount: 2,
                answer: 'Fixture member',
              };
              const selectedRadius = await send(
                'onboarding/preferences',
                {
                  operationId: randomUUID(),
                  revision: 0,
                  version: 1,
                  field: 'radius',
                  value: 25,
                },
                memberToken,
              );
              assert.equal(selectedRadius.statusCode, 200);
              await android?.(baseline);
              const session = (
                await fixture.admin.query(
                  'SELECT id,access_digest FROM ibeseech.account_sessions WHERE account_id=$1',
                  [memberId],
                )
              ).rows[0];
              const reservedId = randomUUID();
              const reservation = async (action, parameters = {}) =>
                (
                  await fixture.admin.query(
                    "SELECT ibeseech.profile_media_member_command($1,$2,$3,'local',$4,$5,$6,NULL,true) AS result",
                    [
                      memberId,
                      session.id,
                      session.access_digest,
                      action,
                      reservedId,
                      JSON.stringify(parameters),
                    ],
                  )
                ).rows[0].result;
              assert.equal(
                (
                  await reservation('init', {
                    kind: 'photo',
                    mime: 'image/jpeg',
                    bytes: 400000,
                  })
                ).outcome,
                'ok',
              );
              const settings = globalThis.structuredClone(state.published);
              settings.dating.defaultMiles = 35;
              settings.dating.minMiles = 30;
              settings.media.minPhotos = 3;
              settings.media.minVideos = 1;
              settings.media.photoTargetMax = 250000;
              const occupationIndex = settings.fields.findIndex(
                ({ key }) => key === 'occupation',
              );
              const [occupation] = settings.fields.splice(occupationIndex, 1);
              settings.fields.unshift({ ...occupation, required: true });
              const preview = await signed('preview', { settings });
              assert.deepEqual(preview.errors, []);
              const invalid = globalThis.structuredClone(settings);
              invalid.fields.find(({ key }) => key === 'birthDate').required =
                false;
              assert.deepEqual(
                (await signed('preview', { settings: invalid })).errors,
                ['fields.birthDate'],
              );
              const saved = await signed('save', {
                revision: initialRevision,
                settings,
              });
              assert.equal(saved.ok, true);
              const publication = {
                revision: initialRevision,
                draftId: saved.draft.id,
                generation: saved.draft.generation,
                reason: 'Local configuration fixture',
                transitionIncomplete: false,
              };
              const races = await Promise.all([
                signed('publish', publication),
                signed('publish', publication),
              ]);
              assert.deepEqual(races.map(({ ok }) => ok).sort(), [false, true]);
              const after = await signed('state');
              assert.equal(after.revision, initialRevision + 1);
              assert.equal(after.published.dating.defaultMiles, 35);
              const cohort = () =>
                fixture.admin.query(
                  'SELECT ibeseech.onboarding_configuration_effective(id) AS revision FROM ibeseech.accounts ORDER BY revision',
                );
              assert.deepEqual((await cohort()).rows, [
                { revision: initialRevision },
                { revision: initialRevision + 1 },
                { revision: initialRevision + 1 },
              ]);
              assert.equal(
                (await memberGet('')).json().configurationRevision,
                initialRevision,
              );
              const transitionDraft = await signed('save', {
                revision: initialRevision + 1,
                settings,
              });
              const transition = await signed('publish', {
                revision: initialRevision + 1,
                draftId: transitionDraft.draft.id,
                generation: transitionDraft.draft.generation,
                reason: 'Explicitly transition the local fixture',
                transitionIncomplete: true,
              });
              assert.equal(transition.revision, initialRevision + 2);
              const updated = (await memberGet('')).json();
              assert.equal(updated.configurationRevision, initialRevision + 2);
              assert.equal(updated.fields[0].key, 'occupation');
              assert.equal(updated.answers.firstName, baseline.answer);
              assert.equal(
                (await memberGet('/preferences')).json().policy.defaultMiles,
                35,
              );
              assert.equal(
                (await memberGet('/media')).json().policy.minVideos,
                1,
              );
              assert.equal(
                (
                  await send(
                    'onboarding',
                    {
                      operationId: randomUUID(),
                      version: 1,
                      configurationRevision: initialRevision,
                      revision: updated.revision,
                      field: 'occupation',
                      value: 'Synthetic work',
                    },
                    memberToken,
                  )
                ).statusCode,
                409,
              );
              await android?.({
                ...baseline,
                revision: initialRevision + 2,
                first: 'occupation',
                title: 'Occupation',
                occupationRequired: true,
                radiusDefault: 35,
                minPhotos: 3,
                minVideos: 1,
              });
              const claim = await reservation('claim');
              assert.equal(claim.outcome, 'ok');
              assert.equal(claim.policy.photoTargetMax, 250000);
              assert.equal(claim.reservationPolicy.photoTargetMax, 500000);
              const processed = await reservation('complete', {
                attemptId: claim.selected.attempt_id,
                bytes: 300000,
                width: 800,
                height: 1000,
              });
              assert.equal(processed.outcome, 'ok');
              assert.equal(processed.photoCount, 3);
              assert.equal(processed.mediaComplete, false);
              const rolled = await signed('rollback', {
                revision: initialRevision + 2,
                restore: initialRevision,
                reason: 'Restore local baseline',
                transitionIncomplete: true,
              });
              assert.equal(rolled.revision, initialRevision + 3);
              assert.deepEqual((await cohort()).rows, [
                { revision: initialRevision + 3 },
                { revision: initialRevision + 3 },
                { revision: initialRevision + 3 },
              ]);
              await android?.({
                ...baseline,
                revision: initialRevision + 3,
                photoCount: 3,
              });
              assert.equal((await memberGet('/media')).json().photoCount, 3);
              const history = (await signed('history')).versions;
              assert.deepEqual(
                history.map(({ revision }) => revision),
                [
                  initialRevision + 3,
                  initialRevision + 2,
                  initialRevision + 1,
                  initialRevision,
                  1,
                ],
              );
              assert.equal(history[0].restored_from, initialRevision);
              const checks = await fixture.admin.query(`
              SELECT has_function_privilege('ibeseech_staff_runtime',
                'ibeseech.staff_onboarding_configuration_api(text,text,text,jsonb)','EXECUTE') AS direct,
                has_table_privilege('ibeseech_runtime',
                'ibeseech.onboarding_configuration_versions','SELECT') AS read
            `);
              assert.deepEqual(checks.rows, [{ direct: false, read: false }]);
            },
          );
        },
      );
      await t.test(
        'the boundary migration preserves an existing verified Founder and session',
        async () => {
          const target = 'staff_upgrade';
          psql(target, provision + migrations.slice(0, 29).join('\n'));
          const crypto = new StaffCrypto(config.key);
          const email = 'existing-founder@fixture.invalid';
          const invitation = staffToken();
          const client = staffToken();
          const browserDigest = crypto.digest('browser', client);
          const emailDigest = crypto.digest('email', email);
          const invitationDigest = crypto.digest('invitation', invitation);
          const challenge = crypto.digest('challenge', staffToken());
          const proof = crypto.digest('challenge', staffToken());
          const session = staffToken();
          const factor = crypto.factor();
          const command = (operation, input) =>
            JSON.parse(
              psql(
                target,
                `SET ROLE ibeseech_migrator; SELECT ibeseech.staff_api('local','${operation}', '${JSON.stringify(input)}'::jsonb);`,
              ),
            );
          assert.equal(
            psql(
              target,
              `SET ROLE ibeseech_migrator; SELECT ibeseech.staff_bootstrap('local','${invitationDigest}','${emailDigest}');`,
            ),
            't',
          );
          assert.equal(
            command('enroll', {
              email: emailDigest,
              invitation: invitationDigest,
              browser: browserDigest,
              password_hash: await hashStaffPassword(localPassword),
              sealed: factor.sealed,
              next: challenge,
            }).ok,
            true,
          );
          assert.equal(
            command('factor_complete', {
              challenge,
              browser: browserDigest,
              step: crypto.verifyFactor(
                factor.sealed,
                totp(factor.setupKey, -1),
              ),
              next: proof,
              ttl: 300,
              codes: crypto
                .recoveryCodes()
                .map((code) => crypto.digest('recovery', code)),
            }).ok,
            true,
          );
          assert.equal(
            command('redeem', {
              challenge: proof,
              browser: browserDigest,
              next: crypto.digest('session', session),
              idle: 900,
              lifetime: 28800,
            }).ok,
            true,
          );
          psql(
            target,
            'SET ROLE ibeseech_migrator;\n' +
              migrations.slice(29, 31).join('\n'),
          );
          provisionStaffKey(target);
          const upgradeUrl = new URL(databaseUrl);
          upgradeUrl.pathname = '/' + target;
          const service = new StaffGateway({
            ...config,
            databaseUrl: upgradeUrl.href,
          });
          try {
            assert.equal((await service.session(session)).role, 'founder');
            assert.equal(
              (await service.admin(session, 'account.profile')).contact,
              null,
            );
            const login = await service.password(email, localPassword, client);
            const next = await service.verify(
              login.token,
              client,
              totp(factor.setupKey),
            );
            assert.equal((await service.redeem(next.gateway, client)).ok, true);
          } finally {
            await service.close();
          }
        },
      );

      await t.test(
        'staff database login exposes only the signed dispatcher',
        async () => {
          const role = 'ibeseech_staff_runtime';
          assert.equal(
            psql(
              database,
              `SELECT string_agg(p.proname,',' ORDER BY p.proname)
          FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='ibeseech' AND has_function_privilege('${role}',p.oid,'EXECUTE');`,
            ),
            'staff_database_command',
          );
          assert.equal(
            psql(
              database,
              `SELECT count(*) FROM pg_catalog.pg_class p
          JOIN pg_catalog.pg_namespace n ON n.oid=p.relnamespace
          WHERE n.nspname='ibeseech' AND p.relkind IN ('r','p','v','m')
            AND has_table_privilege('${role}',p.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');`,
            ),
            '0',
          );
          const client = await pool.connect();
          try {
            await client.query('SET ROLE ibeseech_staff_runtime');
            const request = JSON.stringify({
              environment: 'local',
              operation: 'mode',
              args: {},
              policy: { mode: 'invite_only' },
              time: Math.floor(Date.now() / 1000),
              nonce: randomBytes(16).toString('hex'),
            });
            const mac = createHmac(
              'sha256',
              staffDatabaseSigningKey(config.key),
            )
              .update(request)
              .digest('hex');
            const command = async (raw, signature) =>
              (
                await client.query(
                  'SELECT ibeseech.staff_database_command($1,$2) AS r',
                  [raw, signature],
                )
              ).rows[0].r;
            assert.equal((await command(request, '0'.repeat(64))).ok, false);
            assert.equal(
              (await command(request.replace('invite_only', 'open'), mac)).ok,
              false,
            );
            assert.equal((await command(request, mac)).mode, 'invite_only');
            assert.equal((await command(request, mac)).ok, false);
          } finally {
            await client.query('RESET ROLE');
            client.release();
          }
        },
      );

      await t.test(
        'staff HTTPS replay claims serialize across instances and revocation survives new connections',
        async () => {
          const first = new StaffGateway({
            ...config,
            databaseUrl: databaseUrl.href,
          });
          const second = new StaffGateway({
            ...config,
            databaseUrl: databaseUrl.href,
          });
          const claim = (
            service,
            keyId,
            nonce = randomBytes(16).toString('hex'),
            offset = 0,
          ) =>
            service.claimSignedRequest({
              client: 'founder-center',
              keyId,
              nonce,
              signedAt: Math.floor(Date.now() / 1000) + offset,
            });
          const nonce = randomBytes(16).toString('hex');
          try {
            const claims = await Promise.all([
              claim(first, 'fixture-key', nonce),
              claim(second, 'fixture-key', nonce),
            ]);
            assert.equal(claims.filter(Boolean).length, 1);
            assert.equal(await claim(second, 'rotated-key', nonce), false);
            assert.equal(
              await claim(first, 'fixture-key', undefined, -65),
              false,
            );
            assert.equal(
              await claim(first, 'fixture-key', undefined, 65),
              false,
            );
            assert.equal(
              psql(
                database,
                `SET ROLE ibeseech_migrator; SELECT ibeseech.revoke_staff_signing_key('founder-center','fixture-key')`,
              ),
              't',
            );
            const restarted = new StaffGateway({
              ...config,
              databaseUrl: databaseUrl.href,
            });
            try {
              assert.equal(await claim(restarted, 'fixture-key'), false);
              assert.equal(await claim(restarted, 'rotated-key'), true);
            } finally {
              await restarted.close();
            }
          } finally {
            await Promise.all([first.close(), second.close()]);
          }
        },
      );
      await t.test(
        'accepted P4 data survives P5 and P6 Group A migrations and restoration',
        () => {
          const upgrade = 'p5_upgrade';
          psql(upgrade, provision + migrations.slice(0, 3).join('\n'));
          psql(
            upgrade,
            `
          SET ROLE ibeseech_migrator;
          BEGIN;
          INSERT INTO ibeseech.admission_policy (id,environment,enabled,password_enabled,operational_maximum,required_policy_keys)
            VALUES (true,'development',true,true,10000,ARRAY['terms']);
          INSERT INTO ibeseech.legal_policy_references (policy_key,version,language,digest,kind)
            VALUES ('terms','fixture','en',repeat('a',64),'ACCEPTANCE');
          INSERT INTO ibeseech.required_legal_policies SELECT policy_key,language,id FROM ibeseech.legal_policy_references;
          INSERT INTO ibeseech.accounts (eligible,onboarding_completed_at) VALUES (true,now()), (true,now());
          INSERT INTO ibeseech.provider_identities (account_id,issuer,subject,verified_method)
            SELECT id,'fixture-issuer',id::text,'PASSWORD' FROM ibeseech.accounts;
          INSERT INTO ibeseech.legal_receipts (account_id,reference_id)
            SELECT a.id,r.id FROM ibeseech.accounts a CROSS JOIN ibeseech.legal_policy_references r;
          INSERT INTO ibeseech.admission_operations (id,account_id,provisioning)
            SELECT gen_random_uuid(),id,gen_random_uuid() FROM ibeseech.accounts;
          INSERT INTO ibeseech.account_sessions
            (account_id,identity_id,provider_session_id,original_method,environment,state,created_at,last_seen_at,expires_at,
             access_digest,refresh_digest,sealed_provider,provider_expires_at,absolute_deadline,idle_deadline,refresh_version)
            SELECT w.account_id,w.id,w.id::text,'PASSWORD','development','ACTIVE',now(),now(),now()+interval '15 minutes',
              'v1.'||repeat('b',64),'v1.'||repeat('c',64),'v1.fixture',now()+interval '1 hour',
              now()+interval '2160 hours',now()+interval '720 hours',1
            FROM ibeseech.provider_identities w;
          COMMIT;
        `,
          );
          // Fingerprint data inside PostgreSQL. Return no credentials or personal records.
          const existingData = `
          SET ROLE ibeseech_migrator;
          SELECT md5(jsonb_build_array(
            (SELECT jsonb_agg(a ORDER BY a.id) FROM ibeseech.accounts a),
            (SELECT jsonb_agg(i ORDER BY i.id) FROM ibeseech.provider_identities i),
            (SELECT jsonb_agg(l ORDER BY l.account_id,l.reference_id) FROM ibeseech.legal_receipts l),
            (SELECT jsonb_agg(o ORDER BY o.id) FROM ibeseech.admission_operations o),
            (SELECT jsonb_agg(s ORDER BY s.id) FROM ibeseech.account_sessions s),
            (SELECT to_jsonb(p) - ARRAY['revision','published_at','published_by'] FROM ibeseech.admission_policy p),
            (SELECT jsonb_agg(r ORDER BY r.policy_key,r.language) FROM ibeseech.required_legal_policies r)
          )::text);
        `;
          const counts = `
          SELECT (SELECT count(*) FROM ibeseech.accounts),
            (SELECT count(*) FROM ibeseech.provider_identities),
            (SELECT count(*) FROM ibeseech.legal_receipts),
            (SELECT count(*) FROM ibeseech.account_sessions WHERE state='ACTIVE' AND refresh_version=1);
        `;
          assert.equal(psql(upgrade, counts), '2|2|2|2');
          const before = psql(upgrade, existingData);
          psql(
            upgrade,
            'SET ROLE ibeseech_migrator;\n' + migrations.slice(3, 8).join('\n'),
          );
          psql(
            upgrade,
            `
            SET ROLE ibeseech_migrator;
            WITH seeded_profile AS (
              INSERT INTO ibeseech.member_profiles(account_id)
              SELECT account_id FROM ibeseech.account_sessions ORDER BY id DESC LIMIT 1
              RETURNING id
            ), seeded_draft AS (
              INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
              SELECT id,1,1,jsonb_build_object('firstName','${legacyAnswer}'::text) FROM seeded_profile
              RETURNING profile_id
            )
            INSERT INTO ibeseech.onboarding_writes(profile_id,operation_id,fingerprint,revision)
            SELECT profile_id,'${legacyOperation}','${legacyFingerprint}',1 FROM seeded_draft;
            `,
          );
          psql(
            upgrade,
            'SET ROLE ibeseech_migrator;\n' + migrations.slice(8).join('\n'),
          );
          assert.equal(psql(upgrade, existingData), before);
          assert.equal(
            psql(
              upgrade,
              `
            SELECT (SELECT count(*) FROM ibeseech.authorization_staff),
              (SELECT count(*) FROM ibeseech.registration_policy_proposals),
              (SELECT count(*) FROM pg_class AS c JOIN pg_namespace AS n ON n.oid=c.relnamespace
                WHERE n.nspname='ibeseech' AND c.relkind='r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity));
          `,
            ),
            '0|0|0',
          );
          docker(
            'pg_dump',
            '-U',
            'postgres',
            '-d',
            upgrade,
            '--schema=ibeseech',
            '--no-unlogged-table-data',
            '-Fc',
            '-f',
            '/tmp/p5_upgrade.dump',
          );
          docker(
            'pg_restore',
            '-U',
            'postgres',
            '--exit-on-error',
            '--single-transaction',
            '-d',
            'p5_upgrade_restore',
            '/tmp/p5_upgrade.dump',
          );
          assert.equal(psql('p5_upgrade_restore', existingData), before);
          assert.equal(psql('p5_upgrade_restore', counts), '2|2|2|2');
          assert.equal(
            psql(
              'p5_upgrade_restore',
              `
            SELECT has_table_privilege('ibeseech_staff_runtime','ibeseech.account_sessions','SELECT'),
              has_column_privilege('ibeseech_runtime','ibeseech.account_sessions','sealed_provider','SELECT');
          `,
            ),
            'f|f',
          );
        },
      );
      await t.test(
        'P6 drafts remain private, serialize updates and survive reconnect',
        async () => {
          const client = new pg.Client({
            host: '127.0.0.1',
            port,
            user: 'postgres',
            password: administratorPassword,
            database: 'p5_upgrade_restore',
          });
          await client.connect();
          try {
            const {
              rows: [one, two],
            } = await client.query(
              'SELECT id,account_id,access_digest FROM ibeseech.account_sessions ORDER BY id',
            );
            await client.query(
              'UPDATE ibeseech.accounts SET onboarding_completed_at=NULL',
            );
            await client.query('SET ROLE ibeseech_runtime');
            const call = async (
              session,
              account = session.account_id,
              operation = null,
              revision = null,
              patch = null,
              connection = client,
              version = 1,
            ) => {
              const { rows } = await connection.query(
                "SELECT ibeseech.onboarding_draft($1,$2,$3,'development',$4,$5,$6,$7) AS draft",
                [
                  account,
                  session.id,
                  session.access_digest,
                  version,
                  operation,
                  revision,
                  patch === null ? null : JSON.stringify(patch),
                ],
              );
              return rows[0].draft;
            };
            const initial = await call(one);
            assert.equal(initial.outcome, 'ok');
            assert.equal(initial.revision, 0);
            assert.deepEqual(initial.answers, {});
            assert.equal(initial.fields.length, 27);
            assert.equal(initial.configurationRevision, 2);
            assert.equal(initial.fields[0].key, 'firstName');

            // Exercise the trusted SQL entry point directly as the runtime role.
            assert.equal(
              (
                await call(one, one.account_id, null, 0, {
                  firstName: 'Invalid',
                })
              ).outcome,
              'invalid',
            );
            assert.equal(
              (
                await call(one, one.account_id, randomUUID(), -1, {
                  firstName: 'Invalid',
                })
              ).outcome,
              'invalid',
            );
            assert.equal(
              (await call(one, one.account_id, null, null, null, client, 2))
                .outcome,
              'invalid',
            );
            for (const patch of [
              null,
              [],
              {},
              { firstName: 'Synthetic', religion: null },
              { eligibility: 'complete' },
              { firstName: null },
              { firstName: true },
              { firstName: ' ' },
              { firstName: 'x'.repeat(81) },
              { firstName: 'Invalid' + String.fromCharCode(1) },
              { datingPreference: 'unknown' },
              { preferredAgeRange: '17-30' },
              { preferredAgeRange: '45-25' },
              { birthDate: '2007-02-29' },
            ]) {
              assert.equal(
                (await call(one, one.account_id, randomUUID(), 0, patch))
                  .outcome,
                'invalid',
              );
            }
            const underage = new Date(Date.now() - 86_400_000)
              .toISOString()
              .slice(0, 10);
            assert.equal(
              (
                await call(one, one.account_id, randomUUID(), 0, {
                  birthDate: underage,
                })
              ).outcome,
              'age_required',
            );
            assert.deepEqual(await call(one), initial);
            assert.equal(
              (
                await call(two, two.account_id, legacyOperation, 0, {
                  firstName: legacyAnswer,
                })
              ).revision,
              1,
            );
            await assert.rejects(
              client.query('SELECT answers FROM ibeseech.onboarding_drafts'),
              { code: '42501' },
            );
            const operation = randomUUID();
            const changed = await call(one, one.account_id, operation, 0, {
              firstName: 'Synthetic',
            });
            assert.deepEqual(changed, {
              outcome: 'ok',
              revision: 1,
              answers: { firstName: 'Synthetic' },
              fields: initial.fields,
              configurationRevision: initial.configurationRevision,
            });
            assert.deepEqual(
              await call(one, one.account_id, operation, 0, {
                firstName: 'Synthetic',
              }),
              changed,
            );
            assert.equal(
              (
                await call(one, one.account_id, operation, 1, {
                  firstName: 'Synthetic',
                })
              ).outcome,
              'conflict',
            );
            assert.equal(
              (
                await call(one, one.account_id, operation, 0, {
                  firstName: 'Changed',
                })
              ).outcome,
              'conflict',
            );
            assert.equal(
              (
                await call(one, one.account_id, randomUUID(), 0, {
                  religion: null,
                })
              ).outcome,
              'conflict',
            );
            assert.equal((await call(one, two.account_id)).outcome, 'denied');
            assert.deepEqual((await call(two)).answers, {
              firstName: legacyAnswer,
            });
            const second = await call(one, one.account_id, randomUUID(), 1, {
              religion: null,
            });
            assert.equal(second.revision, 2);
            assert.deepEqual(await call(one), second);
            assert.equal(
              (await call({ ...one, access_digest: 'wrong' })).outcome,
              'denied',
            );
            const competing = new pg.Client({
              host: '127.0.0.1',
              port,
              user: 'postgres',
              password: administratorPassword,
              database: 'p5_upgrade_restore',
            });
            await competing.connect();
            try {
              await competing.query('SET ROLE ibeseech_runtime');
              await client.query('BEGIN');
              assert.equal(
                (
                  await call(one, one.account_id, randomUUID(), 2, {
                    occupation: 'Synthetic occupation',
                  })
                ).revision,
                3,
              );
              const stale = call(
                one,
                one.account_id,
                randomUUID(),
                2,
                { occupation: 'Concurrent edit' },
                competing,
              );
              await delay(25);
              await client.query('COMMIT');
              assert.equal((await stale).outcome, 'conflict');
              assert.equal(
                (await call(one)).answers.occupation,
                'Synthetic occupation',
              );
            } finally {
              await client.query('ROLLBACK');
              await competing.end();
            }
            await client.query('RESET ROLE');
            const {
              rows: [state],
            } = await client.query(
              `SELECT count(*)::integer AS profiles,
                (SELECT count(*)::integer FROM ibeseech.onboarding_writes) AS receipts
                FROM ibeseech.member_profiles`,
            );
            assert.deepEqual(state, { profiles: 2, receipts: 4 });
            await client.query(
              `UPDATE ibeseech.onboarding_drafts d SET answers = answers || '{"sex":"legacy text"}'
               FROM ibeseech.member_profiles p WHERE p.id=d.profile_id AND p.account_id=$1`,
              [one.account_id],
            );
            await client.query('SET ROLE ibeseech_runtime');
            const needsSelection = await call(one);
            assert.deepEqual(
              needsSelection.fields.find((field) => field.key === 'sex')
                .options,
              ['man', 'woman'],
            );
            assert.equal(Object.hasOwn(needsSelection.answers, 'sex'), false);
            assert.equal(needsSelection.answers.firstName, 'Synthetic');
            for (const value of [null, 'legacy text']) {
              assert.equal(
                (
                  await call(one, one.account_id, randomUUID(), 3, {
                    sex: value,
                  })
                ).outcome,
                'invalid',
              );
            }
            const chosen = await call(one, one.account_id, randomUUID(), 3, {
              sex: 'woman',
            });
            assert.equal(chosen.answers.sex, 'woman');
            assert.equal(chosen.answers.occupation, 'Synthetic occupation');
            assert.equal(chosen.revision, 4);
            assert.equal(
              (
                await call(one, one.account_id, randomUUID(), 4, {
                  religion: 'arbitrary text',
                })
              ).outcome,
              'invalid',
            );
            const religion = await call(one, one.account_id, randomUUID(), 4, {
              religion: 'other',
            });
            assert.equal(religion.answers.religion, 'other');
            const highSchool = await call(
              one,
              one.account_id,
              randomUUID(),
              5,
              { educationLevel: 'high_school' },
            );
            assert.equal(highSchool.answers.school, null);
            assert.equal(
              (
                await call(one, one.account_id, randomUUID(), 6, {
                  school: 'Unneeded school',
                })
              ).outcome,
              'invalid',
            );
            const college = await call(one, one.account_id, randomUUID(), 6, {
              educationLevel: 'bachelor',
            });
            assert.equal(Object.hasOwn(college.answers, 'school'), false);
            const school = await call(one, one.account_id, randomUUID(), 7, {
              school: 'Synthetic university',
            });
            assert.equal(school.answers.school, 'Synthetic university');
            const equivalency = await call(
              one,
              one.account_id,
              randomUUID(),
              8,
              { educationLevel: 'ged' },
            );
            assert.equal(equivalency.answers.school, null);
            assert.equal(
              equivalency.fields.find(({ key }) => key === 'languages')
                .multiple,
              true,
            );
            for (const patch of [
              { smoking: 'arbitrary text' },
              { drinking: 'arbitrary text' },
              { children: 'arbitrary text' },
              { familyPlans: 'arbitrary text' },
              { height: '000 cm' },
              { relationshipIntentions: '' },
              { relationshipIntentions: 'marriage,marriage' },
              { relationshipIntentions: 'marriage,unknown' },
              { languages: 'lang_en,lang_en' },
              { languages: 'lang_en,unknown' },
              { interests: 'music,' },
            ]) {
              assert.equal(
                (await call(one, one.account_id, randomUUID(), 9, patch))
                  .outcome,
                'invalid',
              );
            }
            const originalIntention = await call(
              one,
              one.account_id,
              randomUUID(),
              9,
              {
                relationshipIntentions: 'long_term',
              },
            );
            assert.equal(
              originalIntention.answers.relationshipIntentions,
              'long_term',
            );
            assert.equal(
              originalIntention.fields.find(
                ({ key }) => key === 'relationshipIntentions',
              ).multiple,
              true,
            );
            let revision = 10;
            for (const [field, value] of Object.entries({
              relationshipIntentions:
                'marriage,life_partner,long_term,short_term,casual,friendship,exploring,undecided',
              smoking: 'never_smoke',
              drinking: 'drink_sometimes',
              children: 'have_children',
              familyPlans: 'open_to_children',
              height: '175 cm',
              languages: 'lang_en,lang_ht',
              interests: 'music,travel',
            })) {
              const updated = await call(
                one,
                one.account_id,
                randomUUID(),
                revision,
                { [field]: value },
              );
              assert.equal(updated.answers[field], value);
              assert.equal(updated.revision, ++revision);
            }
            await client.query('RESET ROLE');

            await client.query(
              "UPDATE ibeseech.accounts SET lifecycle='SUSPENDED' WHERE id=$1",
              [one.account_id],
            );
            await client.query('SET ROLE ibeseech_runtime');
            assert.equal((await call(one)).outcome, 'denied');
          } finally {
            await client.end();
          }
        },
      );
      await t.test(
        'synthetic location and preference mutations preserve the private policy boundary',
        async () => {
          const client = new pg.Client({
            host: '127.0.0.1',
            port,
            user: 'postgres',
            password: administratorPassword,
            database: 'p5_upgrade_restore',
          });
          await client.connect();
          try {
            // The fixture's sessions are marked local solely for synthetic location testing.
            await client.query(`
            UPDATE ibeseech.accounts SET lifecycle='ACTIVE',onboarding_completed_at=NULL;
            UPDATE ibeseech.account_sessions SET environment='local';
            UPDATE ibeseech.admission_policy SET environment='local';
            INSERT INTO ibeseech.dating_city(code,label,center) VALUES
              ('fixture-east','Fixture East',extensions.st_geogfromtext('POINT(0 0)')),
              ('fixture-west','Fixture West',extensions.st_geogfromtext('POINT(-0.6 0)'));
          `);
            const {
              rows: [one, two],
            } = await client.query(
              'SELECT id,account_id,access_digest FROM ibeseech.account_sessions ORDER BY id',
            );
            await client.query('SET ROLE ibeseech_runtime');
            const call = async (
              session,
              field = null,
              value = null,
              revision = null,
              operation = null,
              account = session.account_id,
              environment = 'local',
              catalog = environment === 'local' ? null : 'fixture-v1',
            ) => {
              const {
                rows: [row],
              } = await client.query(
                'SELECT ibeseech.dating_preferences_with_location($1,$2,$3,$4,1,$5,$6,$7,$8,$9) AS result',
                [
                  account,
                  session.id,
                  session.access_digest,
                  environment,
                  operation,
                  revision,
                  field,
                  field ? JSON.stringify(value) : null,
                  catalog,
                ],
              );
              return row.result;
            };
            const initial = await call(one);
            assert.equal(initial.outcome, 'ok');
            assert.equal(initial.revision, 0);
            assert.deepEqual(initial.policy, {
              version: 1,
              minMiles: 5,
              maxMiles: 200,
              stepMiles: 5,
              defaultMiles: 25,
              kilometresPerMile: 1.609344,
              requiredModes: [
                'datingPreference',
                'relationshipIntentions',
                'ageRange',
                'radius',
                'smoking',
                'drinking',
                'relationshipStructure',
              ],
              lifestyleFields: ['smoking', 'drinking', 'relationshipStructure'],
              structureOptions: [
                'monogamous',
                'non_monogamous',
                'open',
                'polyamorous',
                'undecided',
              ],
            });
            assert.deepEqual(initial.cities, []);
            assert.equal(initial.location, null);
            assert.equal(
              (await call(one, null, null, null, null, two.account_id)).outcome,
              'denied',
            );
            await assert.rejects(
              client.query('SELECT center FROM ibeseech.dating_city'),
              { code: '42501' },
            );
            for (const [field, value] of [
              ['radius', 0],
              ['radius', 201],
              ['radius', 27],
              ['radius', 25.5],
              ['unit', 'meters'],
              ['ageRange', [17, 32]],
              ['ageRange', [45, 35]],
              ['modes', { verified: 'required' }],
              ['modes', { smoking: 'required' }],
              ['city', 'unapproved'],
              [
                'foreground',
                {
                  latitude: 0,
                  longitude: 0,
                  capturedAtMs: Date.now() - 901_000,
                },
              ],
              [
                'foreground',
                { latitude: 0, longitude: 80, capturedAtMs: Date.now() },
              ],
              ['selectedDiscoveryLocation', 'fixture-east'],
            ]) {
              assert.equal(
                (await call(one, field, value, 0, randomUUID())).outcome,
                'invalid',
                field,
              );
            }
            const op = randomUUID();
            assert.equal(
              (await call(one, 'city', 'fixture-west', 0, op)).outcome,
              'invalid',
            );
            const saved = await call(one, 'radius', 30, 0, op);
            assert.equal(saved.outcome, 'ok', JSON.stringify(saved));
            assert.equal(saved.preferences.radius, 30);
            assert.deepEqual(await call(one, 'radius', 30, 0, op), saved);
            assert.equal(
              (await call(one, 'radius', 35, 0, op)).outcome,
              'conflict',
            );
            assert.equal((await call(two)).location, null);
            assert.equal(
              (await call(one, 'radius', 5, 1, randomUUID())).preferences
                .radius,
              5,
            );
            assert.equal(
              (await call(one, 'radius', 200, 2, randomUUID())).preferences
                .radius,
              200,
            );
            assert.equal(
              (await call(one, 'unit', 'km', 3, randomUUID())).preferences.unit,
              'km',
            );
            assert.equal(
              (await call(one, 'smoking', 'Never', 4, randomUUID())).preferences
                .smoking,
              'Never',
            );
            const required = await call(
              one,
              'modes',
              { smoking: 'required' },
              5,
              randomUUID(),
            );
            assert.equal(required.preferences.modes.smoking, 'required');
            assert.equal(
              (await call(one, 'smoking', null, 6, randomUUID())).outcome,
              'invalid',
            );
            const foreground = await call(
              one,
              'foreground',
              { latitude: 0.1, longitude: 0.1, capturedAtMs: Date.now() },
              6,
              randomUUID(),
            );
            assert.deepEqual(foreground.location, {
              code: 'fixture-east',
              label: 'Fixture East',
              source: 'foreground',
            });
            assert.equal(foreground.revision, 7);
            assert.deepEqual(await call(one), foreground);
            assert.equal(
              (await call(one, 'radius', 25, 6, randomUUID())).outcome,
              'conflict',
            );
            await client.query(`
              RESET ROLE;
              UPDATE ibeseech.account_sessions SET environment='development';
              UPDATE ibeseech.admission_policy SET environment='development';
              SET ROLE ibeseech_runtime;
            `);
            const hosted = await call(
              one,
              null,
              null,
              null,
              null,
              one.account_id,
              'development',
            );
            assert.equal(hosted.syntheticLocation, false);
            assert.equal(hosted.realLocation, false);
            assert.deepEqual(hosted.cities, []);
            assert.equal(hosted.location, null);
            assert.equal(hosted.usableDatingLocation, false);
            assert.equal(
              (
                await call(
                  one,
                  'city',
                  'fixture-west',
                  7,
                  randomUUID(),
                  one.account_id,
                  'development',
                )
              ).outcome,
              'invalid',
            );
            await client.query(`
              RESET ROLE;
              INSERT INTO ibeseech.location_catalog VALUES ('fixture-v1',repeat('a',64),repeat('b',64),'Synthetic boundaries',true);
              INSERT INTO ibeseech.location_market_reference VALUES (
                'fixture-v1','US-FIXTURE',extensions.st_multi(extensions.st_makeenvelope(-2,-2,2,2,4326))
              );
              INSERT INTO ibeseech.location_city_reference VALUES
                ('fixture-v1',101,'US-FIXTURE','Fixture East',extensions.st_setsrid(extensions.st_makepoint(0.1,0.1),4326)),
                ('fixture-v1',102,'US-FIXTURE','Fixture West',extensions.st_setsrid(extensions.st_makepoint(-0.1,-0.1),4326));
              SET ROLE ibeseech_runtime;
            `);
            const location = (field, value, revision) =>
              call(
                one,
                field,
                value,
                revision,
                randomUUID(),
                one.account_id,
                'development',
              );
            assert.equal(
              (await location('manualCity', 102, 7)).outcome,
              'invalid',
            );
            assert.equal((await location('unit', 'mi', 7)).revision, 8);
            await client.query('RESET ROLE');
            const managedLocation = Boolean(
              (
                await client.query(
                  "SELECT to_regclass('ibeseech.location_challenges') AS relation",
                )
              ).rows[0].relation,
            );
            const accountRefresh = (
              await client.query(
                "SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('ibeseech.member_location_state') AND attname='last_manual_refresh_at') AS supported",
              )
            ).rows[0].supported;
            const coarseProjection = (
              await client.query(
                "SELECT EXISTS(SELECT 1 FROM pg_constraint WHERE conname IN ('device_dating_location_coarse_only','device_dating_location_scoped_precision')) AS supported",
              )
            ).rows[0].supported;
            const resetProofFixture = async () => {
              await client.query(
                managedLocation
                  ? 'DELETE FROM ibeseech.location_challenges; DELETE FROM ibeseech.location_request_budget'
                  : 'DELETE FROM ibeseech.device_location_challenge',
              );
              if (accountRefresh) {
                await client.query(
                  "UPDATE ibeseech.member_location_state SET last_automatic_refresh_at=now()-interval '2 hours',last_manual_refresh_at=now()-interval '2 hours' WHERE profile_id IN (SELECT id FROM ibeseech.member_profiles WHERE account_id=$1)",
                  [one.account_id],
                );
              }
            };
            await client.query('SET ROLE ibeseech_runtime');
            const request = await location('deviceChallenge', 'automatic', 8);
            assert.ok(request.challenge);
            const fix = {
              latitudeCell: 5,
              longitudeCell: 5,
              capturedAtMs: Date.now(),
              challenge: request.challenge,
            };
            const resolved = await location('deviceFix', fix, 8);
            assert.equal(resolved.deviceCity.code, '101');
            assert.equal(resolved.location.code, '101');
            assert.equal(resolved.discoveryEligible, false);
            assert.equal(
              JSON.stringify(resolved).includes('latitudeCell'),
              false,
            );
            assert.equal(
              (await location('deviceFix', fix, 8)).outcome,
              managedLocation ? 'conflict' : 'invalid',
            );
            const subsequentChallenge = await location(
              'deviceChallenge',
              'explicit',
              8,
            );
            if (accountRefresh) {
              assert.equal(subsequentChallenge.challenge, null);
              assert.ok(subsequentChallenge.automaticRefreshAfter > 0);
            } else if (managedLocation)
              assert.ok(subsequentChallenge.challenge);
            else assert.equal(subsequentChallenge.challenge, null);
            assert.equal(
              (await location('citySearch', 'Fixture West', 8)).outcome,
              'invalid',
            );
            assert.equal(
              (await location('clearDevice', true, 8)).deviceCity,
              null,
            );
            assert.equal(
              (await location('manualCity', null, 8)).outcome,
              'invalid',
            );
            await assert.rejects(
              client.query('SELECT * FROM ibeseech.device_dating_location'),
              { code: '42501' },
            );
            await client.query('RESET ROLE');
            assert.equal(
              (
                await client.query(
                  "SELECT to_regclass('ibeseech.manual_dating_location') AS retired",
                )
              ).rows[0].retired,
              null,
            );

            // Exercise coastal and rural fallbacks against a deliberately sparse reference.
            for (const [latitudeCell, longitudeCell] of [
              [99, 99],
              [100, 90],
              [101, 90],
            ]) {
              await resetProofFixture();
              await client.query('SET ROLE ibeseech_runtime');
              const ruralChallenge = await location(
                'deviceChallenge',
                'explicit',
                8,
              );
              const rural = await location(
                'deviceFix',
                {
                  latitudeCell,
                  longitudeCell,
                  capturedAtMs: Date.now(),
                  challenge: ruralChallenge.challenge,
                },
                8,
              );
              assert.equal(rural.deviceCity.regionCode, 'US-FIXTURE');
              assert.equal(rural.usableDatingLocation, true);
              assert.doesNotMatch(
                JSON.stringify(rural),
                /latitudeCell|longitudeCell|coarse_point/,
              );
              await client.query('RESET ROLE');
            }
            await client.query(`INSERT INTO ibeseech.location_market_reference VALUES (
              'fixture-v1','CA-FIXTURE',extensions.st_multi(extensions.st_makeenvelope(2,-2,4,2,4326))
            )`);
            await resetProofFixture();
            await client.query('SET ROLE ibeseech_runtime');
            const borderChallenge = await location(
              'deviceChallenge',
              'explicit',
              8,
            );
            const ambiguous = await location(
              'deviceFix',
              {
                latitudeCell: 90,
                longitudeCell: 99,
                capturedAtMs: Date.now(),
                challenge: borderChallenge.challenge,
              },
              8,
            );
            if (managedLocation) {
              assert.equal(ambiguous.outcome, 'invalid');
              assert.equal(
                (
                  await call(
                    one,
                    null,
                    null,
                    null,
                    null,
                    one.account_id,
                    'development',
                  )
                ).usableDatingLocation,
                true,
              );
            } else assert.equal(ambiguous.usableDatingLocation, false);
            await client.query('RESET ROLE');
            const dump = docker(
              'pg_dump',
              '-U',
              'postgres',
              '-d',
              'p5_upgrade_restore',
              '--data-only',
              '--no-unlogged-table-data',
              '-t',
              'ibeseech.device_dating_location',
              '-t',
              'ibeseech.device_location_challenge',
            );
            assert.doesNotMatch(
              dump,
              /COPY ibeseech\.device_(dating_location|location_challenge)/,
            );
            await client.query('SET ROLE ibeseech_runtime');
            assert.equal((await location('radius', 25, 8)).revision, 9);
            const world = new URL(
              '../../../database/reference-data/p6-world/',
              import.meta.url,
            );
            const files = [
              'manifest.json',
              'cities.tsv.gz',
              'boundaries.geojson.gz',
            ].map((name) => fileURLToPath(new URL(name, world)));
            const worldManifest = JSON.parse(readFileSync(files[0], 'utf8'));
            const loader = fileURLToPath(
              new URL(
                '../../../database/scripts/prepare-location-catalog.mjs',
                import.meta.url,
              ),
            );
            const sql = execFileSync(process.execPath, [loader, ...files], {
              encoding: 'utf8',
              maxBuffer: 40 * 1024 * 1024,
            });
            psql('p5_upgrade_restore', 'SET ROLE ibeseech_migrator;\n' + sql);
            await client.query('RESET ROLE');
            const {
              rows: [coverage],
            } = await client.query(
              `SELECT count(*)::integer AS places, count(DISTINCT market_code)::integer AS regions
               FROM ibeseech.location_city_reference WHERE version=$1`,
              [worldManifest.version],
            );
            assert.deepEqual(coverage, { places: 237572, regions: 246 });
            const worldLocation = (
              field,
              value,
              revision,
              environment = 'development',
            ) =>
              call(
                one,
                field,
                value,
                revision,
                field ? randomUUID() : null,
                one.account_id,
                environment,
                worldManifest.version,
              );
            await client.query('SET ROLE ibeseech_runtime');
            assert.equal(
              (await worldLocation(null, null, null)).realLocation,
              false,
            );
            await client.query('RESET ROLE');
            await client.query(
              'UPDATE ibeseech.location_catalog SET active=false WHERE active',
            );
            await client.query(
              'UPDATE ibeseech.location_catalog SET active=true WHERE version=$1',
              [worldManifest.version],
            );
            await client.query('SET ROLE ibeseech_runtime');
            assert.equal(
              (await worldLocation('citySearch', 'Tokyo', 9)).outcome,
              'invalid',
            );
            assert.equal(
              (await worldLocation('manualCity', 2193733, 9)).outcome,
              'invalid',
            );
            assert.equal((await worldLocation('radius', 30, 9)).revision, 10);
            await client.query('RESET ROLE');
            for (const [environment, latitude, longitude, geoname] of [
              ['development', 35.68, 139.69, '1850147'],
              ['local', -37.78, 175.28, '2190324'],
              ['development', 0, -145, undefined],
              ['development', -36.85, 174.76, 'coastal'],
              ['development', 35.68, 139.69, '1850147'],
            ]) {
              await client.query(
                'UPDATE ibeseech.account_sessions SET environment=$1 WHERE id=$2',
                [environment, one.id],
              );
              await client.query(
                'UPDATE ibeseech.admission_policy SET environment=$1',
                [environment],
              );
              await resetProofFixture();
              await client.query('SET ROLE ibeseech_runtime');
              const nonce = await worldLocation(
                'deviceChallenge',
                'explicit',
                10,
                environment,
              );
              assert.ok(nonce.challenge);
              const result = await worldLocation(
                'deviceFix',
                {
                  latitudeCell: Math.floor(latitude * 50),
                  longitudeCell: Math.floor(longitude * 50),
                  capturedAtMs: Date.now(),
                  challenge: nonce.challenge,
                },
                10,
                environment,
              );
              if (managedLocation && !geoname) {
                assert.equal(result.outcome, 'invalid');
                assert.equal(
                  (await worldLocation(null, null, null, environment))
                    .usableDatingLocation,
                  true,
                );
              } else {
                if (geoname !== 'coastal' && !coarseProjection)
                  assert.equal(result.deviceCity?.code, geoname);
                if (geoname && coarseProjection)
                  assert.equal(result.deviceCity?.precision, 'approximate');
                assert.equal(
                  result.location?.source,
                  geoname ? 'foreground' : undefined,
                );
                assert.equal(result.usableDatingLocation, Boolean(geoname));
                assert.equal(result.discoveryEligible, false);
                assert.equal(result.syntheticLocation, false);
              }
              await client.query('RESET ROLE');
            }
            await client.query('BEGIN');
            try {
              await resetProofFixture();
              await client.query('SET LOCAL ROLE ibeseech_runtime');
              const preciseChallenge = await worldLocation(
                'deviceChallenge',
                'explicit',
                10,
              );
              assert.equal(preciseChallenge.preciseLocation, !coarseProjection);
              const preciseFix = {
                latitudeE5: 3568000,
                longitudeE5: 13969000,
                capturedAtMs: Date.now(),
                challenge: preciseChallenge.challenge,
              };
              const precise = await worldLocation('deviceFix', preciseFix, 10);
              if (coarseProjection) {
                assert.equal(precise.deviceCity.precision, 'approximate');
                assert.equal(precise.location.code, precise.deviceCity.code);
              } else {
                assert.equal(precise.deviceCity.code, '10866689');
                assert.equal(precise.deviceCity.precision, 'precise');
                assert.equal(precise.location.code, '10866689');
              }
              assert.equal(precise.discoveryEligible, false);
              await client.query('SAVEPOINT permission_downgrade');
              const cleared = await worldLocation('clearDevice', true, 10);
              assert.equal(cleared.deviceCity, null);
              assert.equal(cleared.location, null);
              assert.equal(cleared.usableDatingLocation, false);
              await client.query('RESET ROLE');
              const {
                rows: [removed],
              } = await client.query(
                `SELECT NOT EXISTS (
                    SELECT 1 FROM ibeseech.device_dating_location AS device
                    JOIN ibeseech.member_profiles AS profile ON profile.id=device.profile_id
                    WHERE profile.account_id=$1
                  ) AS cleared`,
                [one.account_id],
              );
              assert.equal(removed.cleared, true);
              await client.query('ROLLBACK TO SAVEPOINT permission_downgrade');
              assert.doesNotMatch(
                JSON.stringify(precise),
                /latitudeE5|longitudeE5|precise_point|13969000/,
              );
              assert.equal(
                (await worldLocation('deviceFix', preciseFix, 10)).outcome,
                managedLocation ? 'conflict' : 'invalid',
              );
              await assert.rejects(
                async () => {
                  await client.query('SAVEPOINT protected_location');
                  try {
                    await client.query(
                      'SELECT ibeseech.dating_radius_contains(NULL,NULL,NULL)',
                    );
                  } finally {
                    await client.query(
                      'ROLLBACK TO SAVEPOINT protected_location',
                    );
                  }
                },
                { code: '42501' },
              );
              assert.equal(
                (await worldLocation('manualCity', null, 10)).outcome,
                'invalid',
              );
              assert.equal(
                (await worldLocation('unit', 'km', 10)).revision,
                11,
              );
              await worldLocation('radius', 5, 11);
              await client.query('RESET ROLE');
              await client.query(
                'INSERT INTO ibeseech.member_profiles(account_id) VALUES($1) ON CONFLICT (account_id) DO NOTHING',
                [two.account_id],
              );
              const { rows: profiles } = await client.query(
                'SELECT id,account_id FROM ibeseech.member_profiles WHERE account_id IN ($1,$2)',
                [one.account_id, two.account_id],
              );
              const viewer = profiles.find(
                (profile) => profile.account_id === one.account_id,
              ).id;
              const subject = profiles.find(
                (profile) => profile.account_id === two.account_id,
              ).id;
              const subjectPoint = coarseProjection
                ? 'coarse_point'
                : 'precise_point';
              await client.query(
                `INSERT INTO ibeseech.device_dating_location(profile_id,version,city_id,region_code,observed_at,expires_at,${subjectPoint})
                   VALUES($1,$2,CASE WHEN $3::boolean THEN NULL ELSE 1850147 END,
                     CASE WHEN $3::boolean THEN (SELECT market_code FROM ibeseech.location_city_reference
                       WHERE version=$2 AND geoname_id=1850147) END,statement_timestamp(),statement_timestamp()+interval '1 hour',
                     extensions.st_geogfromtext('POINT(139.82 35.68)'))
                   ON CONFLICT(profile_id) DO UPDATE SET version=excluded.version,city_id=excluded.city_id,region_code=excluded.region_code,
                     observed_at=excluded.observed_at,expires_at=excluded.expires_at,${subjectPoint}=excluded.${subjectPoint}`,
                [subject, worldManifest.version, coarseProjection],
              );
              const radiusContains = async () =>
                (
                  await client.query(
                    'SELECT ibeseech.dating_radius_contains($1,$2,$3) AS within_radius',
                    [viewer, subject, worldManifest.version],
                  )
                ).rows[0].within_radius;
              assert.equal(await radiusContains(), false);
              await client.query('SET LOCAL ROLE ibeseech_runtime');
              await worldLocation('radius', 25, 12);
              await client.query('RESET ROLE');
              assert.equal(await radiusContains(), true);
              await resetProofFixture();
              await client.query('SET LOCAL ROLE ibeseech_runtime');
              const coarse = await worldLocation(
                'deviceChallenge',
                'explicit',
                13,
              );
              const replaced = await worldLocation(
                'deviceFix',
                {
                  latitudeCell: 1784,
                  longitudeCell: 6984,
                  capturedAtMs: Date.now(),
                  challenge: coarse.challenge,
                },
                13,
              );
              assert.equal(replaced.deviceCity.precision, 'approximate');
              await client.query('RESET ROLE');
              const {
                rows: [latest],
              } = await client.query(
                'SELECT precise_point IS NULL AS cleared FROM ibeseech.device_dating_location WHERE profile_id=$1',
                [viewer],
              );
              assert.equal(latest.cleared, true);
              await client.query(
                "UPDATE ibeseech.device_dating_location SET observed_at=statement_timestamp()-interval '2 hours',expires_at=statement_timestamp()-interval '1 minute' WHERE profile_id=$1",
                [viewer],
              );
              assert.equal(await radiusContains(), false);
            } finally {
              await client.query('ROLLBACK');
            }
            await client.query('SET ROLE ibeseech_runtime');
          } finally {
            await client.end();
          }
        },
      );
      await t.test(
        'profile media custody, quotas, leases and eligible photo count stay owner scoped',
        async (mediaTest) => {
          const client = new pg.Client({
            host: '127.0.0.1',
            port,
            user: 'postgres',
            password: administratorPassword,
            database: 'p5_upgrade_restore',
          });
          await client.connect();
          try {
            await client.query(`
            UPDATE ibeseech.onboarding_drafts SET answers=answers||'{"firstName":"Fixture","sex":"woman","birthDate":"1995-01-01","datingPreference":"both","relationshipIntentions":"long_term"}';
          `);
            const sessions = (
              await client.query(
                'SELECT id,account_id,access_digest FROM ibeseech.account_sessions ORDER BY id',
              )
            ).rows;
            assert.equal(sessions.length, 2);
            await client.query('SET ROLE ibeseech_runtime');
            const command = async (
              owner,
              action = 'list',
              id = null,
              parameters = {},
              catalog = 'world-geonames-ne512-r1',
              scoped = true,
            ) => {
              const {
                rows: [row],
              } = await client.query(
                "SELECT ibeseech.profile_media_member_command($1,$2,$3,'development',$4,$5,$6,$7,$8) AS result",
                [
                  owner.account_id,
                  owner.id,
                  owner.access_digest,
                  action,
                  id,
                  parameters,
                  catalog,
                  scoped,
                ],
              );
              return row.result;
            };
            const owner = sessions[0];
            const other = sessions[1];
            const eligibility = await Promise.all(
              sessions.map((session) => command(session)),
            );
            assert.equal(
              eligibility.filter(
                (result) => result.eligibility.usableDatingLocation,
              ).length,
              1,
            );
            assert.ok(
              eligibility.every((result) => result.discoveryEligible === false),
            );
            const privacy = async (
              identity,
              change = null,
              account = identity.account_id,
            ) => {
              const {
                rows: [row],
              } = await client.query(
                "SELECT ibeseech.profile_privacy_command($1,$2,$3,'development',$4) AS result",
                [account, identity.id, identity.access_digest, change],
              );
              return row.result;
            };
            const initialPrivacy = await privacy(owner);
            assert.equal(initialPrivacy.mode, 'standard');
            const defaultPreview = { firstName: 'Fixture' };
            const seedsSharingDefaults = migrations.length >= 43;
            assert.equal(initialPrivacy.revision, seedsSharingDefaults ? 1 : 0);
            if (seedsSharingDefaults) {
              Object.assign(defaultPreview, {
                educationLevel: 'ged',
                height: '175 cm',
                interests: 'music,travel',
                languages: 'lang_en,lang_ht',
                occupation: 'Synthetic occupation',
              });
            }
            assert.deepEqual(initialPrivacy.preview, defaultPreview);
            assert.equal(initialPrivacy.publicationAvailable, false);
            const privacyChange = {
              version: 1,
              revision: initialPrivacy.revision,
              operationId: randomUUID(),
              mode: 'matches',
              verifiedOnly: true,
              paused: true,
              shown: ['biography'],
            };
            assert.equal(
              (
                await privacy(owner, {
                  ...privacyChange,
                  shown: ['sex', 'birthDate'],
                })
              ).outcome,
              'invalid',
            );
            const guardedVerification = migrations.length >= 47;
            if (guardedVerification) {
              assert.equal(
                (await privacy(owner, privacyChange)).outcome,
                'verification_required',
              );
              assert.equal(
                (await privacy(owner)).revision,
                initialPrivacy.revision,
              );
              privacyChange.verifiedOnly = false;
            }
            const savedPrivacy = await privacy(owner, privacyChange);
            assert.equal(savedPrivacy.revision, initialPrivacy.revision + 1);
            assert.equal(savedPrivacy.paused, true);
            assert.equal(savedPrivacy.verifiedOnly, !guardedVerification);
            assert.deepEqual(await privacy(owner, privacyChange), savedPrivacy);
            assert.equal(
              (await privacy(owner, { ...privacyChange, paused: false }))
                .outcome,
              'conflict',
            );
            assert.equal((await privacy(other)).mode, 'standard');
            assert.equal(
              (await privacy(other, null, owner.account_id)).outcome,
              'denied',
            );
            await assert.rejects(
              client.query('SELECT * FROM ibeseech.member_profile_privacy'),
              { code: '42501' },
            );
            await client.query('RESET ROLE');
            const visibility = async (
              mode,
              verified,
              paused,
              blocked,
              eligible,
            ) => {
              const {
                rows: [row],
              } = await client.query(
                'SELECT ibeseech.profile_visibility_allowed($5,true,$4,false,$1,true,$3,$2,false,true,false) AS allowed',
                [mode, verified, paused, blocked, eligible],
              );
              return row.allowed;
            };
            assert.equal(
              await visibility('matches', true, false, false, true),
              true,
            );
            assert.equal(
              await visibility('matches', false, false, false, true),
              false,
            );
            assert.equal(
              await visibility('matches', true, true, false, true),
              false,
            );
            assert.equal(
              await visibility('matches', true, false, true, true),
              false,
            );
            assert.equal(
              await visibility('matches', true, false, false, false),
              false,
            );
            assert.equal(
              await visibility('incognito', true, false, false, true),
              false,
            );
            assert.equal(
              await visibility('event', true, false, false, true),
              false,
            );
            const {
              rows: [projected],
            } = await client.query(`
              WITH point AS (SELECT extensions.st_setsrid(extensions.st_makepoint(0,0),4326)::extensions.geography AS city)
              SELECT ibeseech.profile_member_projection(
                '{"firstName":"Fixture","occupation":"Fixture role","birthDate":"1995-01-01","sex":"private","datingPreference":"both"}',
                ARRAY['occupation','birthDate','sex','city','approximateDistance'],true,true,false,false,
                'standard',false,false,true,false,false,false,city,city,true,true
              ) AS allowed,
              ibeseech.profile_member_projection('{"firstName":"Fixture"}',ARRAY['city','approximateDistance'],
                true,true,false,false,'standard',false,false,true,false,false,false,city,city,true,false) AS sparse,
              ibeseech.profile_member_projection('{"firstName":"Fixture"}',ARRAY['city','approximateDistance'],
                true,false,false,false,'standard',false,false,true,false,false,false,city,city,true,true) AS ineligible
              FROM point
            `);
            assert.deepEqual(projected.allowed, {
              firstName: 'Fixture',
              occupation: 'Fixture role',
              distanceBandMiles: '0-5',
            });
            assert.deepEqual(projected.sparse, { firstName: 'Fixture' });
            assert.equal(projected.ineligible, null);
            await client.query('SET ROLE ibeseech_runtime');
            const photo = { kind: 'photo', mime: 'image/jpeg', bytes: 40000 };
            const video = { kind: 'video', mime: 'video/mp4', bytes: 70000 };
            const first = randomUUID();
            const second = randomUUID();
            assert.equal((await command(owner)).mediaComplete, false);
            await assert.rejects(
              client.query('SELECT * FROM ibeseech.profile_media'),
              { code: '42501' },
            );
            assert.equal(
              (
                await command(owner, 'init', first, {
                  ...photo,
                  bytes: 15_000_001,
                })
              ).outcome,
              'invalid',
            );
            assert.equal(
              (
                await command(owner, 'init', first, {
                  ...photo,
                  mime: 'image/gif',
                })
              ).outcome,
              'invalid',
            );
            const legacy = await command(
              owner,
              'init',
              first,
              photo,
              undefined,
              false,
            );
            assert.equal(legacy.selected.state, 'pending');
            assert.equal(legacy.selected.member_storage, false);
            const resumedLegacy = await command(owner, 'init', first, photo);
            assert.equal(resumedLegacy.selected.id, first);
            assert.equal(resumedLegacy.selected.member_storage, false);
            assert.equal(
              (await command(owner, 'init', first, { ...photo, bytes: 40001 }))
                .outcome,
              'conflict',
            );
            assert.equal(
              (await command(other, 'preview', first)).outcome,
              'denied',
            );
            assert.equal(
              (await command(other, 'grant', first)).outcome,
              'denied',
            );
            assert.equal(
              (await command(owner, 'preview', first)).outcome,
              'denied',
            );
            assert.equal(
              (await command(other, 'delete', first)).outcome,
              'denied',
            );
            const finishPhoto = async (id) => {
              const claim = await command(owner, 'claim', id);
              assert.equal(claim.selected.state, 'processing');
              assert.equal(
                (await command(owner, 'claim', id)).outcome,
                'conflict',
              );
              const attemptId = claim.selected.attempt_id;
              assert.equal(
                (
                  await command(owner, 'complete', id, {
                    attemptId: randomUUID(),
                    width: 100,
                    height: 100,
                    bytes: 1000,
                  })
                ).outcome,
                'conflict',
              );
              assert.equal(
                (
                  await command(owner, 'complete', id, {
                    attemptId,
                    width: 2500,
                    height: 100,
                    bytes: 1000,
                  })
                ).outcome,
                'invalid',
              );
              return command(owner, 'complete', id, {
                attemptId,
                width: 100,
                height: 100,
                bytes: 1000,
                durationMs: null,
              });
            };
            const oneReady = await finishPhoto(first);
            assert.equal(oneReady.photoCount, 1);
            assert.equal(oneReady.mediaComplete, false);
            assert.equal((await command(owner)).items[0].state, 'review');
            const scopedPhoto = await command(owner, 'init', second, photo);
            assert.equal(scopedPhoto.selected.member_storage, true);
            assert.equal(
              (await command(owner, 'grant', second, {}, undefined, false))
                .outcome,
              'denied',
            );
            const twoReady = await finishPhoto(second);
            assert.equal(twoReady.photoCount, 2);
            assert.equal(twoReady.mediaComplete, true);
            assert.equal(twoReady.discoveryEligible, false);
            await mediaTest.test(
              'profile completion validates the reviewed snapshot and only opens the private dashboard',
              async () => {
                const review = async (
                  identity,
                  token = null,
                  account = identity.account_id,
                ) =>
                  (
                    await client.query(
                      "SELECT ibeseech.profile_completion($1,$2,$3,'development','world-geonames-ne512-r1',$4) AS result",
                      [account, identity.id, identity.access_digest, token],
                    )
                  ).rows[0].result;
                const updateBirthday = async (birthday) => {
                  await client.query('RESET ROLE');
                  await client.query(
                    "UPDATE ibeseech.onboarding_drafts d SET answers=jsonb_set(d.answers,'{birthDate}',to_jsonb($2::text)) FROM ibeseech.member_profiles p WHERE p.id=d.profile_id AND p.account_id=$1",
                    [owner.account_id, birthday],
                  );
                  await client.query('SET ROLE ibeseech_runtime');
                };
                const otherReview = await review(other);
                assert.equal(otherReview.ready, false);
                assert.equal(
                  (await review(other, otherReview.reviewToken)).outcome,
                  'conflict',
                );
                assert.equal(
                  (await review(other, null, owner.account_id)).outcome,
                  'denied',
                );
                assert.equal(
                  (await review(owner, 'invalid')).outcome,
                  'invalid',
                );
                await updateBirthday('2099-01-01');
                const underage = await review(owner);
                assert.equal(underage.ready, false);
                assert.deepEqual(underage.missingRequired, ['birthDate']);
                assert.equal(
                  (await review(owner, underage.reviewToken)).outcome,
                  'conflict',
                );
                await updateBirthday('1995-01-01');

                const shiftExpiry = async (expired) => {
                  await client.query('RESET ROLE');
                  await client.query(
                    `UPDATE ibeseech.device_dating_location l SET observed_at=statement_timestamp()-interval '1 hour',
                     expires_at=statement_timestamp() + CASE WHEN $2 THEN interval '-1 minute' ELSE interval '23 hours' END
                     FROM ibeseech.member_profiles p WHERE p.id=l.profile_id AND p.account_id=$1`,
                    [owner.account_id, expired],
                  );
                  await client.query('SET ROLE ibeseech_runtime');
                };
                assert.equal(otherReview.locationReady, false);
                assert.equal(otherReview.photoCount, 0);
                await client.query('BEGIN');
                try {
                  await shiftExpiry(true);
                  const expired = await review(owner);
                  assert.equal(expired.photoCount, 2);
                  assert.equal(expired.locationReady, false);
                  assert.equal(expired.ready, false);
                  assert.equal(
                    (await review(owner, expired.reviewToken)).outcome,
                    'conflict',
                  );
                } finally {
                  await client.query('ROLLBACK');
                }
                const before = await review(owner);
                assert.equal(before.ready, true);
                assert.equal(before.completed, false);
                assert.equal(before.photoCount, 2);
                await client.query('BEGIN');
                try {
                  await client.query('RESET ROLE');
                  await client.query(
                    "UPDATE ibeseech.profile_media m SET state='deleted' FROM ibeseech.member_profiles p WHERE p.id=m.profile_id AND p.account_id=$1 AND m.kind='photo'",
                    [owner.account_id],
                  );
                  await client.query('SET ROLE ibeseech_runtime');
                  const withoutPhotos = await review(owner);
                  assert.equal(withoutPhotos.locationReady, true);
                  assert.equal(withoutPhotos.photoCount, 0);
                  assert.equal(withoutPhotos.ready, false);
                  assert.equal(
                    (await review(owner, withoutPhotos.reviewToken)).outcome,
                    'conflict',
                  );

                  await client.query('RESET ROLE');
                  await client.query(
                    'DELETE FROM ibeseech.legal_receipts WHERE account_id=$1',
                    [owner.account_id],
                  );
                  await client.query('SET ROLE ibeseech_runtime');
                  assert.equal(
                    (await review(owner, before.reviewToken)).outcome,
                    'denied',
                  );
                } finally {
                  await client.query('ROLLBACK');
                }
                const edit = async (revision, name) =>
                  (
                    await client.query(
                      "SELECT ibeseech.onboarding_draft($1,$2,$3,'development',1,$4,$5,$6) AS result",
                      [
                        owner.account_id,
                        owner.id,
                        owner.access_digest,
                        randomUUID(),
                        revision,
                        { firstName: name },
                      ],
                    )
                  ).rows[0].result;
                const changed = await edit(before.revision, 'Updated fixture');
                assert.equal(changed.outcome, 'ok');
                assert.equal(
                  (await review(owner, before.reviewToken)).outcome,
                  'conflict',
                );

                // Start with the same eligibility state as a newly admitted member.
                await client.query('RESET ROLE');
                await client.query(
                  'UPDATE ibeseech.accounts SET eligible=false WHERE id=$1',
                  [owner.account_id],
                );
                const identity = (
                  await client.query(
                    'SELECT issuer,subject FROM ibeseech.provider_identities WHERE account_id=$1',
                    [owner.account_id],
                  )
                ).rows[0];
                await client.query('SET ROLE ibeseech_runtime');
                const current = await review(owner);
                const completed = await review(owner, current.reviewToken);
                assert.equal(completed.completed, true);
                assert.equal(
                  (await review(owner, current.reviewToken)).completed,
                  true,
                );
                assert.equal((await review(other)).completed, false);
                const route = (
                  await client.query(
                    "SELECT routing FROM ibeseech.password_account_routing('development',$1,$2)",
                    [identity.issuer, identity.subject],
                  )
                ).rows[0];
                assert.equal(route.routing, 'dashboard_ready');
                assert.equal(
                  (
                    await client.query(
                      "SELECT ibeseech.find_password_account('development',$1,$2) AS id",
                      [identity.issuer, identity.subject],
                    )
                  ).rows[0].id,
                  null,
                );
                assert.equal(
                  (await edit(completed.revision, 'Fixture')).outcome,
                  'ok',
                );
                assert.equal((await privacy(owner)).paused, true);
                assert.equal((await command(owner)).discoveryEligible, false);
                await shiftExpiry(true);
                const completedWithStaleLocation = await review(owner);
                assert.equal(completedWithStaleLocation.locationReady, false);
                assert.equal(completedWithStaleLocation.completed, true);
                assert.equal(
                  (
                    await client.query(
                      "SELECT routing FROM ibeseech.password_account_routing('development',$1,$2)",
                      [identity.issuer, identity.subject],
                    )
                  ).rows[0].routing,
                  'dashboard_ready',
                );

                await client.query('RESET ROLE');
                const persisted = (
                  await client.query(
                    'SELECT onboarding_completed_at,eligible FROM ibeseech.accounts WHERE id=$1',
                    [owner.account_id],
                  )
                ).rows[0];
                assert.ok(persisted.onboarding_completed_at);
                assert.equal(persisted.eligible, false);
                await client.query('SET ROLE ibeseech_runtime');
              },
            );
            assert.deepEqual((await command(other)).items, []);
            assert.equal(
              (await command(owner, 'preview', first)).outcome,
              'ok',
            );
            assert.equal(
              (
                await command(owner, 'reorder', null, {
                  order: [second, first],
                  expectedOrder: [first, second],
                })
              ).items[0].id,
              second,
            );
            assert.equal(
              (
                await command(owner, 'reorder', null, {
                  order: [first, second],
                  expectedOrder: [],
                })
              ).outcome,
              'conflict',
            );
            const replacement = randomUUID();
            await command(owner, 'init', replacement, {
              ...photo,
              replaceId: second,
            });
            const final = await finishPhoto(replacement);
            assert.equal(final.photoCount, 2);
            assert.equal(final.items[0].id, replacement);
            assert.equal(
              (await command(owner, 'preview', second)).outcome,
              'denied',
            );
            const movie = randomUUID();
            assert.equal(
              (await command(owner, 'init', movie, video)).selected.state,
              'pending',
            );
            assert.equal(
              (await command(owner, 'init', randomUUID(), video)).outcome,
              'conflict',
            );
            const pendingMovie = await command(owner, 'claim', movie);
            assert.equal(
              (await command(owner)).items.find((item) => item.id === movie)
                ?.state,
              'processing',
            );
            assert.equal(
              (
                await command(owner, 'release', movie, {
                  attemptId: pendingMovie.selected.attempt_id,
                })
              ).selected.state,
              'pending',
            );
            assert.equal(
              (await command(owner)).items.find((item) => item.id === movie)
                ?.state,
              'pending',
            );
            const retriedMovie = await command(owner, 'claim', movie);
            assert.notEqual(
              retriedMovie.selected.attempt_id,
              pendingMovie.selected.attempt_id,
            );
            assert.equal(
              (
                await command(owner, 'complete', movie, {
                  attemptId: retriedMovie.selected.attempt_id,
                  width: 600,
                  height: 400,
                  bytes: 1000,
                  durationMs: 4999,
                })
              ).outcome,
              'invalid',
            );
            await command(owner, 'reject', movie, {
              attemptId: retriedMovie.selected.attempt_id,
            });
            assert.equal(
              (await command(owner)).items.find((item) => item.id === movie)
                ?.state,
              'rejected',
            );
            assert.equal(
              (await command(owner, 'delete', first)).mediaComplete,
              false,
            );
            await client.query(`
            RESET ROLE;
            UPDATE ibeseech.profile_media SET expires_at=statement_timestamp()-interval '5 minutes';
            UPDATE ibeseech.profile_media_attempts SET deadline=statement_timestamp()-interval '5 minutes';
            SET ROLE ibeseech_runtime;
          `);
            const gc = (
              await client.query(
                'SELECT ibeseech.profile_media_cleanup() AS jobs',
              )
            ).rows[0].jobs;
            assert.ok(gc.originals.includes(first));
            assert.ok(!gc.originals.includes(movie));
            const scopedJobs = (
              await client.query(
                'SELECT ibeseech.profile_media_storage_cleanup(NULL,NULL,true) AS jobs',
              )
            ).rows[0].jobs;
            assert.deepEqual(
              scopedJobs.originals.find((job) => job.id === movie),
              {
                id: movie,
                account_id: owner.account_id,
                kind: 'video',
                member_storage: true,
              },
            );
            assert.ok(
              scopedJobs.derivatives.some(
                (job) =>
                  job.id === pendingMovie.selected.attempt_id &&
                  job.member_storage,
              ),
            );
            assert.ok(!gc.derivatives.includes(final.selected.attempt_id));
            for (let count = 0; count < 9; count++) {
              assert.equal(
                (await command(owner, 'init', randomUUID(), photo)).outcome,
                'ok',
              );
            }
            assert.equal(
              (await command(owner, 'init', randomUUID(), photo)).outcome,
              'conflict',
            );
            const readyPhoto = (await command(owner)).items.find(
              (item) => item.kind === 'photo' && item.state === 'review',
            );
            assert.ok(readyPhoto);
            assert.equal(
              (
                await command(owner, 'init', randomUUID(), {
                  ...photo,
                  replaceId: readyPhoto.id,
                })
              ).outcome,
              'ok',
            );
            for (let count = 0; count < 9; count++) {
              assert.equal(
                (
                  await command(other, 'init', randomUUID(), {
                    ...photo,
                    bytes: 15_000_000,
                  })
                ).outcome,
                'ok',
              );
            }
            const tenth = randomUUID();
            const tenthVideo = { ...video, bytes: 25_000_000 };
            assert.equal(
              (await command(other, 'init', tenth, tenthVideo)).outcome,
              'ok',
            );
            assert.equal(
              (await command(other, 'init', tenth, tenthVideo)).outcome,
              'ok',
            );
            assert.equal(
              (await command(other, 'init', randomUUID(), photo)).outcome,
              'conflict',
            );
            assert.equal(
              (
                await command(
                  other,
                  'init',
                  randomUUID(),
                  photo,
                  undefined,
                  false,
                )
              ).outcome,
              'conflict',
            );
            assert.equal((await command(other)).policy.maxItems, 10);
            assert.equal((await command(other)).items.length, 10);
          } finally {
            await client.end();
          }
        },
      );
      gateway = new StaffGateway({
        ...config,
        databaseUrl: databaseUrl.href,
        registration: { maximum: 4, available: true },
        memberEmail: {
          issuer: 'https://fixture.supabase.co/auth/v1',
          lookup: async (subject) =>
            subject === '4d5e5fa1-4524-4f7f-8207-52bdc52992c6'
              ? 'member@example.invalid'
              : null,
        },
      });
      const founderEmail = 'founder@fixture.invalid';
      const memberEmail = 'staff@fixture.invalid';
      const browserKey = staffToken();
      const founderInvitation = staffToken();
      let founderSession;
      let founderKey;
      let staffSession;
      let recoveryCodes;
      let setupKey;
      let staffId;
      async function openStaff(email, invitation, browserValue) {
        const staged = await gateway.enroll(
          email,
          localPassword,
          invitation,
          browserValue,
        );
        assert.ok(staged.ok, 'synthetic invitation accepted');
        const complete = await gateway.verify(
          staged.token,
          browserValue,
          totp(staged.setupKey, -1),
        );
        assert.ok(complete.ok, 'synthetic mandatory TOTP accepted');
        assert.equal(
          (await gateway.redeem(complete.gateway, browserValue, true))
            .profileRequired,
          true,
        );
        const session = await gateway.completeProfile(
          complete.gateway,
          browserValue,
          'Fixture staff',
          email,
        );
        assert.ok(session.ok, 'single-use entry accepted');
        assert.equal(
          (await gateway.redeem(complete.gateway, browserValue)).ok,
          false,
        );
        return {
          token: session.session,
          codes: complete.codes,
          setupKey: staged.setupKey,
        };
      }

      await t.test(
        'operator bootstrap, invite denial, password, MFA and browser-bound replay protections',
        async () => {
          const created = await pool.query(
            "SELECT ibeseech.staff_bootstrap('local', $1, $2) AS ok",
            [
              gateway.crypto.digest('invitation', founderInvitation),
              gateway.crypto.digest('email', founderEmail),
            ],
          );
          assert.equal(created.rows[0].ok, true);
          assert.equal(
            (
              await gateway.enroll(
                founderEmail,
                localPassword,
                staffToken(),
                browserKey,
              )
            ).ok,
            false,
          );
          assert.equal(
            (
              await gateway.enroll(
                memberEmail,
                localPassword,
                founderInvitation,
                browserKey,
              )
            ).ok,
            false,
          );
          const founder = await openStaff(
            founderEmail,
            founderInvitation,
            browserKey,
          );
          founderSession = founder.token;
          founderKey = founder.setupKey;
          const active = await gateway.session(founderSession, true);
          assert.ok(active.ok);
          assert.equal(active.role, 'founder');
          assert.equal((await gateway.session(staffToken())).ok, false);
          assert.equal(
            (await gateway.password(founderEmail, staffToken(), browserKey)).ok,
            false,
          );
          const challenge = await gateway.password(
            founderEmail,
            localPassword,
            browserKey,
          );
          assert.ok(challenge.ok);
          assert.equal(
            (await gateway.redeem(challenge.token, browserKey)).ok,
            false,
          );
          assert.equal(
            (
              await gateway.verify(
                challenge.token,
                staffToken(),
                totp(founder.setupKey),
              )
            ).ok,
            false,
          );
          assert.equal(
            (
              await gateway.verify(
                challenge.token,
                browserKey,
                totp(founder.setupKey, -1),
              )
            ).ok,
            false,
          );
          assert.equal(
            (
              await gateway.recover(
                challenge.token,
                browserKey,
                founder.codes[0],
              )
            ).ok,
            false,
          );
          assert.equal(
            (
              await pool.query(
                "SELECT ibeseech.staff_bootstrap('local',$1,$2) AS ok",
                [
                  gateway.crypto.digest('invitation', staffToken()),
                  gateway.crypto.digest('email', memberEmail),
                ],
              )
            ).rows[0].ok,
            false,
          );
        },
      );
      await t.test(
        'T003 staff, permissions and package enforcement',
        async (administration) => {
          await verifyStaffAdministration(administration, {
            gateway,
            founderSession,
            openStaff,
            browserKey,
          });
          await pool.query('DELETE FROM ibeseech.staff_rate_windows');
        },
      );
      await t.test(
        'T004 member isolation and registration administration',
        async (administration) => {
          await verifyMemberAdministration(administration, {
            gateway,
            founderSession,
            openStaff,
            browserKey,
            pool,
          });
          await pool.query('DELETE FROM ibeseech.staff_rate_windows');
        },
      );
      await t.test(
        'invited staff, recent-auth denial and recovery require a replacement TOTP',
        async () => {
          assert.equal(
            (await gateway.invite(staffToken(), memberEmail, 'reviewer')).ok,
            false,
          );
          const cancelled = await gateway.invite(
            founderSession,
            'cancelled@fixture.invalid',
            'reviewer',
          );
          assert.ok(cancelled.ok);
          assert.equal(
            (
              await gateway.revokeInvitation(
                founderSession,
                cancelled.invitation,
              )
            ).ok,
            true,
          );
          assert.equal(
            (
              await gateway.enroll(
                'cancelled@fixture.invalid',
                localPassword,
                cancelled.invitation,
                browserKey,
              )
            ).ok,
            false,
          );
          const invitation = await gateway.invite(
            founderSession,
            memberEmail,
            'reviewer',
          );
          assert.ok(invitation.ok);
          const staff = await openStaff(
            memberEmail,
            invitation.invitation,
            browserKey,
          );
          staffSession = staff.token;
          recoveryCodes = staff.codes;
          setupKey = staff.setupKey;
          staffId = (await gateway.session(staffSession)).staff;
          assert.equal(
            (
              await gateway.invite(
                staffSession,
                'other@fixture.invalid',
                'administrator',
              )
            ).ok,
            false,
          );
          const status =
            await pool.query(`UPDATE ibeseech.authorization_contexts
        SET authenticated_at=clock_timestamp()-interval '6 minutes', expires_at=clock_timestamp()+interval '1 hour'
        WHERE staff_id=(SELECT id FROM ibeseech.authorization_staff WHERE primary_role='founder')`);
          assert.equal(status.rowCount, 1);
          assert.equal(
            (
              await gateway.invite(
                founderSession,
                'stale@fixture.invalid',
                'reviewer',
              )
            ).ok,
            false,
          );
          const challenge = await gateway.password(
            memberEmail,
            localPassword,
            browserKey,
          );
          assert.ok(challenge.ok);
          const recovery = await gateway.recover(
            challenge.token,
            browserKey,
            recoveryCodes[0],
          );
          assert.ok(recovery.ok);
          assert.equal(
            (
              await gateway.recover(
                challenge.token,
                browserKey,
                recoveryCodes[0],
              )
            ).ok,
            false,
          );
          assert.equal(
            (await gateway.redeem(recovery.token, browserKey)).ok,
            false,
          );
          const verified = await gateway.verify(
            recovery.token,
            browserKey,
            totp(recovery.setupKey, -1),
          );
          assert.ok(verified.ok);
          const replacement = await gateway.redeem(
            verified.gateway,
            browserKey,
          );
          assert.ok(replacement.ok);
          assert.equal((await gateway.session(staffSession)).ok, false);
          staffSession = replacement.session;
          setupKey = recovery.setupKey;
          const another = await gateway.password(
            memberEmail,
            localPassword,
            browserKey,
          );
          assert.ok(another.ok);
          assert.equal(
            (await gateway.recover(another.token, browserKey, recoveryCodes[0]))
              .ok,
            false,
          );
        },
      );
      await t.test(
        'gateway expiry, idle expiry, individual and account-wide revocation',
        async () => {
          const staged = await gateway.password(
            memberEmail,
            localPassword,
            browserKey,
          );
          assert.ok(staged.ok);
          const verified = await gateway.verify(
            staged.token,
            browserKey,
            totp(setupKey),
          );
          assert.ok(verified.ok);
          await pool.query(
            "UPDATE ibeseech.staff_challenges SET expires_at=clock_timestamp()-interval '1 second' WHERE digest=$1",
            [gateway.crypto.digest('challenge', verified.gateway)],
          );
          assert.equal(
            (await gateway.redeem(verified.gateway, browserKey)).ok,
            false,
          );
          assert.equal((await gateway.signOut(staffSession, false)).ok, true);
          assert.equal((await gateway.session(staffSession)).ok, false);
          const again = await gateway.password(
            memberEmail,
            localPassword,
            browserKey,
          );
          assert.ok(again.ok);
          const proof = await gateway.verify(
            again.token,
            browserKey,
            totp(setupKey, 1),
          );
          assert.ok(proof.ok);
          const session = await gateway.redeem(proof.gateway, browserKey);
          assert.ok(session.ok);
          await pool.query(
            "UPDATE ibeseech.staff_sessions SET last_activity=clock_timestamp()-interval '16 minutes' WHERE digest=$1",
            [gateway.crypto.digest('session', session.session)],
          );
          assert.equal(
            (await gateway.session(session.session, true)).ok,
            false,
          );
          const secondBrowser = staffToken();
          const secondChallenge = await gateway.password(
            founderEmail,
            localPassword,
            secondBrowser,
          );
          assert.ok(secondChallenge.ok);
          const secondFactor = await gateway.verify(
            secondChallenge.token,
            secondBrowser,
            totp(founderKey),
          );
          assert.ok(secondFactor.ok);
          const secondary = await gateway.redeem(
            secondFactor.gateway,
            secondBrowser,
          );
          assert.ok(secondary.ok);
          assert.ok((await gateway.signOut(founderSession, true)).ok);
          assert.equal((await gateway.session(founderSession)).ok, false);
          assert.equal((await gateway.session(secondary.session)).ok, false);
        },
      );

      await t.test(
        'Founder Center denies direct access and restores a real staff session in Chromium',
        async (browserTest) => {
          // Keep browser scenarios isolated from the replay and rate-window assertions.
          await pool.query(
            'UPDATE ibeseech.staff_credentials SET last_step=-1 WHERE staff_id=$1',
            [staffId],
          );
          await pool.query('DELETE FROM ibeseech.staff_rate_windows');
          const script = fileURLToPath(
            new URL('./founder-web-fixture.mjs', import.meta.url),
          );
          const fixtureEnv = { ...process.env };
          delete fixtureEnv.STAFF_API_BACKEND_URL;
          web = spawn(process.execPath, [script], {
            cwd: fileURLToPath(new URL('../', import.meta.url)),
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'ignore'],
            env: {
              ...fixtureEnv,
              NEXT_TELEMETRY_DISABLED: '1',
              APP_ENV: 'local',
              STAFF_REGISTRATION_MODE: 'invite_only',
              LIMIT_USER: '4',
              PUBLIC_REGISTRATION_ALLOWED: 'true',
              ADMIN_GATEWAY_ENABLED: 'true',
              ADMIN_GATEWAY_PATH: privateEntry,
              ADMIN_STAFF_DATABASE_URL: databaseUrl.href,
              ADMIN_STAFF_CRYPTO_KEY: config.key,
            },
          });
          web.stdout.setEncoding('utf8');
          let startup = '';
          web.stdout.on('data', (chunk) => {
            if (origin) return;
            startup = (startup + chunk).slice(-4096);
            origin = /^Fixture origin (http:\/\/127\.0\.0\.1:\d+)$/m.exec(
              startup,
            )?.[1];
          });
          await ready(
            async () =>
              web.exitCode === null &&
              origin &&
              (await globalThis.fetch(origin)).ok,
          );
          browser = await chromium.launch({
            channel: 'chrome',
            headless: true,
            args: ['--disable-background-networking'],
          });
          await browserTest.test(
            'new enrollment resumes at recovery codes and then requires the profile',
            async () => {
              const name = 'browser-onboarding@fixture.invalid';
              await pool.query(`UPDATE ibeseech.staff_credentials c SET last_step=-1
                FROM ibeseech.authorization_staff s WHERE s.id=c.staff_id AND s.primary_role='founder'`);
              const actorBrowser = staffToken();
              const actorLogin = await gateway.password(
                founderEmail,
                localPassword,
                actorBrowser,
              );
              const actorProof = await gateway.verify(
                actorLogin.token,
                actorBrowser,
                totp(founderKey, -1),
              );
              const actorSession = await gateway.redeem(
                actorProof.gateway,
                actorBrowser,
              );
              assert.equal(actorSession.ok, true);
              const invitation = await gateway.invite(
                actorSession.session,
                name,
                'reviewer',
                undefined,
                2,
              );
              assert.equal(invitation.ok, true);
              const enrolling = await browser.newContext();
              try {
                const screen = await enrolling.newPage();
                await screen.goto(origin + privateEntry);
                await screen
                  .getByRole('button', { name: 'I have an invitation' })
                  .click();
                assert.equal(await screen.getByLabel('Full name').count(), 0);
                await screen.getByLabel('Email').fill(name);
                await screen
                  .getByLabel('Password', { exact: true })
                  .fill(localPassword);
                await screen
                  .getByLabel('Authorization or invitation code')
                  .fill(invitation.invitation);
                await screen
                  .getByRole('button', { name: 'Create staff account' })
                  .click();
                const setup = await screen.locator('form code').textContent();
                await screen
                  .getByLabel('Authenticator code')
                  .fill(totp(setup, -1));
                await screen
                  .getByRole('button', { name: 'Verify authenticator' })
                  .click();
                await screen
                  .getByText('Save these single-use recovery codes', {
                    exact: false,
                  })
                  .waitFor();
                assert.equal(
                  (await enrolling.cookies()).some(
                    ({ name }) => name === '__Host-ib-staff-session',
                  ),
                  false,
                );
                await screen.reload();
                await screen.getByLabel('Email').fill(name);
                await screen
                  .getByLabel('Password', { exact: true })
                  .fill(localPassword);
                await screen
                  .getByRole('button', { name: 'Sign in', exact: true })
                  .click();
                await screen.getByLabel('Authenticator code').fill(totp(setup));
                await screen
                  .getByRole('button', { name: 'Verify authenticator' })
                  .click();
                await screen
                  .getByText('Save these single-use recovery codes', {
                    exact: false,
                  })
                  .waitFor();
                await screen
                  .getByRole('button', { name: 'Continue', exact: true })
                  .click();
                await screen.getByLabel('Full name').fill('Browser fixture');
                assert.equal(
                  (await enrolling.cookies()).some(
                    ({ name }) => name === '__Host-ib-staff-session',
                  ),
                  false,
                );
                await screen
                  .getByRole('button', { name: 'Complete staff profile' })
                  .click();
                await screen
                  .getByRole('heading', { name: 'Overview', exact: true })
                  .waitFor();
              } finally {
                await enrolling.close();
              }
            },
          );
          const visitor = await browser.newContext();
          const page = await visitor.newPage();
          await page.goto(origin);
          await page
            .getByRole('heading', { name: 'Staff sign-in required' })
            .waitFor();
          const denied = await visitor.request.post(origin + '/api/staff', {
            data: { action: 'invite' },
            headers: { origin: 'http://different.invalid' },
          });
          assert.equal(denied.status(), 403);
          const unauthenticated = await visitor.request.post(
            origin + '/api/staff',
            {
              data: {
                action: 'admin',
                operation: 'registration.publish',
                input: {},
              },
              headers: { origin },
            },
          );
          assert.equal(unauthenticated.status(), 403);
          await page.goto(origin + privateEntry);
          await page.setViewportSize({ width: 320, height: 700 });
          await page
            .getByRole('heading', { name: 'Sign in', exact: true })
            .waitFor();
          const formPanel = page.getByRole('region', { name: 'Sign in' });
          assert.equal(
            await formPanel.evaluate(
              (panel) => globalThis.getComputedStyle(panel).borderTopWidth,
            ),
            '1px',
          );
          await page.getByRole('switch', { name: 'Dark theme' }).waitFor();
          for (const name of ['Email', 'Password']) {
            const field = page.getByLabel(name, { exact: true });
            assert.ok(
              await field.evaluate((input) => {
                const inputBox = input.getBoundingClientRect();
                const labelBox = input.labels?.[0]?.getBoundingClientRect();
                return (
                  labelBox &&
                  labelBox.top >= inputBox.top &&
                  labelBox.bottom <= inputBox.bottom
                );
              }),
            );
          }
          const password = page.getByLabel('Password', { exact: true });
          await page.getByRole('button', { name: 'Show password' }).click();
          assert.equal(await password.getAttribute('type'), 'text');
          await page.getByRole('button', { name: 'Hide password' }).click();
          assert.equal(await password.getAttribute('type'), 'password');
          assert.ok(
            await page.evaluate(
              () =>
                globalThis.document.documentElement.scrollWidth <=
                globalThis.window.innerWidth,
            ),
          );
          await page.setViewportSize({ width: 1280, height: 800 });
          const entryTheme = page.getByRole('switch', { name: 'Dark theme' });
          if ((await entryTheme.getAttribute('aria-checked')) !== 'true') {
            await entryTheme.click();
          }
          await page.getByLabel('Email').fill(memberEmail);
          await page
            .getByLabel('Password', { exact: true })
            .fill(localPassword);
          await page
            .getByRole('button', { name: 'Sign in', exact: true })
            .click();
          await page.getByLabel('Authenticator code').fill(totp(setupKey));
          await page
            .getByRole('button', { name: 'Verify authenticator' })
            .click();
          await page
            .getByRole('heading', { name: 'Overview', exact: true })
            .waitFor();
          assert.ok(
            (await visitor.cookies()).some(
              (cookie) =>
                cookie.name === '__Host-ib-staff-session' &&
                cookie.secure &&
                cookie.httpOnly &&
                cookie.sameSite === 'Strict',
            ),
          );
          await page.reload();
          await page
            .getByRole('heading', { name: 'Overview', exact: true })
            .waitFor();
          await page
            .getByRole('navigation', {
              name: 'Administration Center navigation',
            })
            .getByRole('link', { name: 'System status', exact: true })
            .click();
          await page
            .getByRole('heading', { name: 'System status', exact: true })
            .waitFor();
          const shellCookies = (await visitor.cookies()).filter(
            (cookie) => cookie.name === '__Host-ib-staff-session',
          );
          await verifyFounderShell(browserTest, browser, origin, shellCookies);
          await page.goto(origin);
          await page
            .getByRole('banner')
            .getByRole('link', {
              name: 'Account and security for Fixture staff',
            })
            .click();
          await page
            .getByRole('tab', { name: 'Sessions', exact: true })
            .click();
          await page
            .getByRole('button', { name: 'Sign out on all devices' })
            .click();
          await page
            .getByRole('heading', { name: 'Staff sign-in required' })
            .waitFor();
          await visitor.close();
        },
      );

      await t.test(
        'hard session expiry, account disablement and bounded rate denial',
        async () => {
          await pool.query('DELETE FROM ibeseech.staff_rate_windows');
          await pool.query(
            'UPDATE ibeseech.staff_credentials SET last_step=-1 WHERE staff_id=$1',
            [staffId],
          );
          const step = await gateway.password(
            memberEmail,
            localPassword,
            browserKey,
          );
          assert.ok(step.ok);
          const proof = await gateway.verify(
            step.token,
            browserKey,
            totp(setupKey, -1),
          );
          assert.ok(proof.ok);
          const expired = await gateway.redeem(proof.gateway, browserKey);
          assert.ok(expired.ok);
          await pool.query(
            `UPDATE ibeseech.authorization_contexts
        SET authenticated_at=statement_timestamp()-interval '8 hours 1 minute',
        expires_at=statement_timestamp()-interval '1 minute'
        WHERE id=(SELECT context_id FROM ibeseech.staff_sessions WHERE digest=$1)`,
            [gateway.crypto.digest('session', expired.session)],
          );
          assert.equal((await gateway.session(expired.session)).ok, false);
          const again = await gateway.password(
            memberEmail,
            localPassword,
            browserKey,
          );
          assert.ok(again.ok);
          const againProof = await gateway.verify(
            again.token,
            browserKey,
            totp(setupKey),
          );
          assert.ok(againProof.ok);
          const current = await gateway.redeem(againProof.gateway, browserKey);
          assert.ok(current.ok);
          const founder = await gateway.password(
            founderEmail,
            localPassword,
            browserKey,
          );
          assert.ok(founder.ok);
          const founderProof = await gateway.verify(
            founder.token,
            browserKey,
            totp(founderKey, 1),
          );
          assert.ok(founderProof.ok);
          const admin = await gateway.redeem(founderProof.gateway, browserKey);
          assert.ok(admin.ok);
          assert.equal(
            (await gateway.disable(current.session, staffId)).ok,
            false,
          );
          assert.equal(
            (await gateway.disable(admin.session, staffId)).ok,
            true,
          );
          assert.equal((await gateway.session(current.session)).ok, false);
          assert.equal(
            (await gateway.password(memberEmail, localPassword, browserKey)).ok,
            false,
          );
          for (let attempt = 0; attempt < 7; attempt++)
            assert.equal(
              (
                await gateway.password(
                  'unknown@fixture.invalid',
                  localPassword,
                  browserKey,
                )
              ).ok,
              false,
            );
          const bucket =
            'login:' +
            gateway.crypto.digest('email', 'unknown@fixture.invalid');
          const { rows } = await pool.query(
            'SELECT attempts FROM ibeseech.staff_rate_windows WHERE bucket=$1',
            [bucket],
          );
          assert.equal(rows[0].attempts, 7);
        },
      );

      await t.test('Protected administration screens', async (screens) => {
        const admin = await browser.newContext();
        try {
          await pool.query(`UPDATE ibeseech.staff_credentials c SET last_step=-1
            FROM ibeseech.authorization_staff s WHERE s.id=c.staff_id AND s.primary_role='founder'`);
          await pool.query('DELETE FROM ibeseech.staff_rate_windows');
          const page = await admin.newPage();
          page.setDefaultTimeout(10_000);
          await page.goto(origin + privateEntry);
          await page.getByLabel('Email').fill(founderEmail);
          await page
            .getByLabel('Password', { exact: true })
            .fill(localPassword);
          await page
            .getByRole('button', { name: 'Sign in', exact: true })
            .click();
          await page.getByLabel('Authenticator code').fill(totp(founderKey));
          await page
            .getByRole('button', { name: 'Verify authenticator' })
            .click();
          await page
            .getByRole('heading', { name: 'Overview', exact: true })
            .waitFor();
          await screens.test(
            'Founder Overview shows server counts and no shortcut links',
            async () => {
              const main = page.getByRole('main');
              const {
                rows: [counts],
              } = await pool.query(`
                SELECT (SELECT count(*)::int FROM ibeseech.accounts) AS members,
                       (SELECT count(*)::int FROM ibeseech.authorization_staff WHERE environment='local') AS staff
              `);
              for (const [label, value] of [
                ['Member accounts', counts.members],
                ['Staff accounts', counts.staff],
                ['Onboarding revision', 2],
              ]) {
                const metric = main.locator('.overview-statistic').filter({
                  has: page.getByText(label, { exact: true }),
                });
                assert.equal(
                  await metric.locator('strong').innerText(),
                  String(value),
                );
              }
              await main
                .getByRole('heading', { name: 'Registration capacity' })
                .waitFor();
              assert.equal(await main.getByRole('link').count(), 0);
            },
          );
          await screens.test(
            'Founder saves operational capacity through the browser',
            async () => {
              await page.goto(origin + '/invitations');
              await page.getByRole('tab', { name: 'Capacity' }).click();
              await page
                .getByRole('heading', {
                  name: 'Staff registration and capacity',
                })
                .waitFor();
              await page
                .getByRole('button', { name: 'Change registration settings' })
                .click();
              const dialog = page.getByRole('dialog');
              await dialog.getByLabel('Reviewers limit').fill('15');
              await dialog
                .getByRole('button', { name: 'Confirm', exact: true })
                .click();
              await dialog.waitFor({ state: 'hidden' });
              const row = page.getByRole('row', { name: /^Reviewers/ });
              await row
                .getByRole('cell', { name: '15', exact: true })
                .waitFor();
            },
          );
          await screens.test(
            'Founder edits, previews, publishes and restores onboarding from the browser',
            async () => {
              await page
                .getByRole('link', { name: 'Onboarding', exact: true })
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 2' })
                .waitFor();
              const show = (name) =>
                page.getByRole('tab', { name, exact: true }).click();
              const noDraft = page.getByText('No saved draft', { exact: true });
              await noDraft.waitFor();
              assert.equal(
                await page
                  .getByText('Review and save this draft', { exact: false })
                  .count(),
                0,
              );
              await show('Review and publish');
              await page
                .getByRole('button', { name: 'Preview changes' })
                .click();
              await page
                .getByText('No setting changes.', { exact: true })
                .waitFor();
              await show('History');
              await page
                .getByText('Verified P6 baseline', { exact: false })
                .waitFor();
              await show('Review and publish');
              assert.doesNotMatch(
                await page.getByRole('main').innerText(),
                /\b(?:null|undefined|NaN)\b/,
              );
              await page.getByLabel('Reason').fill('No saved draft');
              assert.equal(
                await page
                  .getByRole('button', { name: 'Publish draft' })
                  .isEnabled(),
                false,
              );
              await show('About');
              await page
                .getByRole('searchbox', { name: 'Search questions' })
                .fill('occupation');
              const question = page
                .getByRole('tabpanel', { name: 'About' })
                .locator('.onboarding-field')
                .filter({
                  has: page.getByRole('button', {
                    name: 'Occupation settings',
                    exact: true,
                  }),
                });
              assert.equal(await question.count(), 1);
              await question
                .getByRole('button', { name: 'Occupation settings' })
                .click();
              await question
                .getByRole('spinbutton', { name: 'Maximum characters' })
                .waitFor();
              await page
                .getByLabel('Occupation requirement')
                .selectOption('required');
              await show('Preferences');
              await page.getByLabel('Default (mi)').fill('32');
              await show('Review and publish');
              await page
                .getByRole('button', { name: 'Preview changes' })
                .click();
              await page
                .getByRole('status')
                .getByText('Dating', { exact: true })
                .waitFor();
              await show('Preferences');
              await page.getByLabel('Default (mi)').fill('35');
              await page.getByRole('button', { name: 'Save draft' }).click();
              await page.getByText('Draft saved.', { exact: true }).waitFor();
              await page
                .getByText('Draft 1 is based on revision 2.', { exact: true })
                .waitFor();
              await page.reload();
              await page
                .getByRole('heading', { name: 'Published revision 2' })
                .waitFor();
              await page
                .getByText('Draft 1 is based on revision 2.', { exact: true })
                .waitFor();
              await show('Preferences');
              assert.equal(
                await page.getByLabel('Default (mi)').inputValue(),
                '35',
              );
              await page.getByLabel('Default (mi)').fill('40');
              await page.getByRole('button', { name: 'Save draft' }).click();
              await page
                .getByText('Draft 2 is based on revision 2.', { exact: true })
                .waitFor();
              await show('Review and publish');
              await page
                .getByRole('button', { name: 'Preview changes' })
                .click();
              await page
                .getByRole('heading', {
                  name: 'Changes from the published revision',
                })
                .waitFor();
              await page
                .getByLabel('Reason')
                .fill('Browser publication fixture');
              await page.getByRole('button', { name: 'Publish draft' }).click();
              await page
                .getByRole('heading', { name: 'Published revision 3' })
                .waitFor();
              await noDraft.waitFor();
              await show('Preferences');
              assert.equal(
                await page.getByLabel('Default (mi)').inputValue(),
                '40',
              );
              await show('History');
              await page
                .getByRole('listitem')
                .filter({ has: page.getByText('Revision 2', { exact: true }) })
                .getByRole('button', { name: 'Preview rollback' })
                .click();
              await page
                .getByRole('heading', { name: 'Restore revision 2' })
                .waitFor();
              await page.getByLabel('Reason').fill('Browser rollback fixture');
              await page
                .getByRole('button', { name: 'Restore revision' })
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 4' })
                .waitFor();
              await noDraft.waitFor();
              await show('Preferences');
              assert.equal(
                await page.getByLabel('Default (mi)').inputValue(),
                '25',
              );
              await show('History');
              await page
                .getByText('Restored revision 2', { exact: true })
                .waitFor();
            },
          );
          await screens.test(
            'T003 protected staff administration screens',
            () => verifyAdminScreens(page, origin),
          );
          await screens.test(
            'T004 member and registration browser workflow',
            () => verifyMemberScreens(page, origin),
          );
          await screens.test(
            'Founder validates, publishes and restores presence timings',
            async () => {
              await page.goto(origin + '/discovery');
              await page.getByRole('tab', { name: 'Operations' }).click();
              const heartbeat = page.getByLabel(
                'Foreground heartbeat (seconds)',
              );
              const timeout = page.getByLabel('Online timeout (seconds)');
              const recent = page.getByLabel(
                'Recently active window (seconds)',
              );
              assert.equal(await heartbeat.inputValue(), '60');
              assert.equal(await timeout.inputValue(), '120');
              assert.equal(await recent.inputValue(), '1800');

              await timeout.fill('119');
              await page
                .getByRole('button', { name: 'Validate preview' })
                .click();
              await page
                .getByText('Review: presence', { exact: true })
                .waitFor();
              await heartbeat.fill('45');
              await timeout.fill('90');
              await recent.fill('900');
              await page
                .getByRole('button', { name: 'Validate preview' })
                .click();
              await page
                .getByRole('alert')
                .filter({ hasText: 'Review:' })
                .waitFor({ state: 'hidden' });
              await page.getByRole('button', { name: 'Save draft' }).click();
              await page
                .getByText('Saved draft (generation 1)', { exact: true })
                .waitFor();
              await page.getByRole('tab', { name: 'Operations' }).click();
              await page
                .getByLabel('Publication reason')
                .fill('Synthetic presence configuration');
              await page
                .getByRole('button', { name: 'Publish saved draft' })
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 2' })
                .waitFor();

              await page.getByRole('tab', { name: 'Operations' }).click();
              assert.equal(await heartbeat.inputValue(), '45');
              assert.equal(await timeout.inputValue(), '90');
              assert.equal(await recent.inputValue(), '900');

              await page.getByRole('tab', { name: 'History' }).click();
              await page
                .getByLabel('Rollback reason')
                .fill('Restore default presence policy');
              await page
                .getByRole('button', { name: 'Restore as new revision' })
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 3' })
                .waitFor();
              await page.getByRole('tab', { name: 'Operations' }).click();
              assert.equal(await heartbeat.inputValue(), '60');
              assert.equal(await timeout.inputValue(), '120');
              assert.equal(await recent.inputValue(), '1800');
            },
          );
          await screens.test(
            'signed Location Management previews, publishes and rolls back safely',
            async () => {
              const available = (
                await pool.query(
                  "SELECT to_regclass('ibeseech.location_policy_versions') AS relation",
                )
              ).rows[0].relation;
              if (!available) return;
              // This isolated staff fixture normally contains only nearby
              // places. Give policy validation a supported wider footprint.
              await pool.query(`
                UPDATE ibeseech.location_catalog SET active=false WHERE active;
                INSERT INTO ibeseech.location_catalog(version,city_sha256,boundary_sha256,boundary_source,active)
                  VALUES('policy-fixture',repeat('a',64),repeat('b',64),'synthetic policy fixture',true);
                INSERT INTO ibeseech.location_market_reference(version,market_code,boundary)
                  VALUES ('policy-fixture','US-POLICY',extensions.st_multi(extensions.st_makeenvelope(-99,29,-95,34,4326))),
                    ('policy-fixture','CA',extensions.st_multi(extensions.st_makeenvelope(-124,49,-112,55,4326)));
                INSERT INTO ibeseech.location_city_reference(version,geoname_id,market_code,label,center)
                  VALUES ('policy-fixture',1,'US-POLICY','Synthetic One',extensions.st_geogfromtext('POINT(-97 30)')),
                    ('policy-fixture',2,'US-POLICY','Synthetic Two',extensions.st_geogfromtext('POINT(-97 33)')),
                    ('policy-fixture',3,'CA','Synthetic Three',extensions.st_geogfromtext('POINT(-120 50)'));
              `);
              const signedStaffRequest = (payload) =>
                page.evaluate(async (command) => {
                  const prepare = await globalThis.fetch('/api/staff', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'prepare' }),
                  });
                  const { csrf } = await prepare.json();
                  const response = await globalThis.fetch('/api/staff', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'X-Staff-CSRF': csrf,
                    },
                    body: JSON.stringify(command),
                  });
                  return {
                    status: response.status,
                    body: await response.json(),
                  };
                }, payload);
              const locationPolicy = (operation, args = {}) =>
                signedStaffRequest({ action: 'admin', operation, input: args });
              const initial = await locationPolicy('location.state');
              assert.equal(initial.status, 200);
              assert.equal(initial.body.revision, 1);
              assert.equal(initial.body.settings.recentEvidenceMinutes, 30);
              assert.equal(initial.body.settings.acquisitionSeconds, 30);
              assert.deepEqual(initial.body.settings.membershipRefresh.free, {
                automatic: true,
                manual: true,
                unlimited: false,
                shared: true,
                automaticMinutes: 60,
                manualMinutes: 60,
              });
              assert.equal(
                initial.body.settings.membershipRefresh.gold.unlimited,
                true,
              );
              assert.equal(
                initial.body.settings.membershipRefresh.platinum.unlimited,
                true,
              );
              const settings = {
                ...initial.body.settings,
                recentEvidenceMinutes: 40,
              };
              const unsafe = await locationPolicy('location.preview', {
                settings: { ...settings, backgroundTracking: true },
              });
              assert.equal(unsafe.body.valid, false);
              const preview = await locationPolicy('location.preview', {
                settings,
              });
              assert.equal(preview.body.valid, true);
              const saved = await locationPolicy('location.save', {
                settings,
                baseRevision: 1,
              });
              assert.equal(saved.body.draftVersion, 1);
              const stale = await locationPolicy('location.publish', {
                baseRevision: 1,
                draftVersion: 0,
                reason: 'Synthetic stale draft',
              });
              assert.equal(stale.status, 409);
              await page
                .getByRole('link', { name: 'Location Management' })
                .first()
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 1' })
                .waitFor();
              await page
                .getByText('Background and closed-app tracking are off.')
                .waitFor();
              await page
                .getByRole('tab', { name: 'Draft and preview' })
                .click();
              assert.equal(
                await page
                  .getByLabel('Recent evidence window (minutes)')
                  .inputValue(),
                '40',
              );
              await page
                .getByLabel('Significant travel threshold (miles)')
                .fill('99999');
              await page
                .getByRole('button', { name: 'Validate and preview' })
                .click();
              await page.getByText(/Policy validation failed/).waitFor();
              await page
                .getByLabel('Significant travel threshold (miles)')
                .fill('60');
              const freeRefresh = page.getByRole('group', {
                name: 'Free refresh',
              });
              await freeRefresh
                .getByLabel('Minimum automatic refresh interval (minutes)')
                .fill('1');
              await freeRefresh
                .getByLabel('Minimum manual refresh interval (minutes)')
                .fill('1');
              await page.getByLabel('Acquisition timeout (seconds)').fill('22');
              await page.getByLabel('Recovery retries per request').fill('1');
              await page
                .getByLabel('Detect significant travel automatically')
                .uncheck();
              await page
                .getByLabel('Retry recoverable acquisition failures')
                .uncheck();
              await page.getByLabel('Default Dating mode').selectOption('home');
              await page
                .getByRole('button', { name: 'Validate and preview' })
                .click();
              await page
                .getByRole('heading', { name: 'Synthetic scenarios' })
                .waitFor();
              await page
                .getByText(
                  'Automatic trip prompts and inferred Dating origin changes are suspended.',
                )
                .waitFor();
              assert.equal(
                await page.getByText('Synthetic One', { exact: true }).count(),
                0,
              );
              await page
                .getByRole('button', { name: 'Save location draft' })
                .click();
              await page.getByText('Location draft saved.').waitFor();
              await page
                .getByRole('tab', { name: 'Draft and preview' })
                .click();
              await page
                .getByLabel('Publication reason')
                .fill('Synthetic location settings');
              await page
                .getByRole('button', { name: 'Publish location draft' })
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 2' })
                .waitFor();
              const updated = await locationPolicy('location.state');
              assert.equal(updated.body.settings.recentEvidenceMinutes, 40);
              assert.equal(updated.body.settings.travelMiles, 60);
              assert.equal(updated.body.settings.defaultMode, 'home');
              assert.deepEqual(updated.body.settings.membershipRefresh.free, {
                automatic: true,
                manual: true,
                unlimited: false,
                shared: true,
                automaticMinutes: 1,
                manualMinutes: 1,
              });
              assert.equal(
                updated.body.settings.membershipRefresh.gold.automatic,
                true,
              );
              assert.equal(updated.body.settings.acquisitionSeconds, 22);
              assert.equal(updated.body.settings.recoveryRetries, 1);
              assert.equal(updated.body.settings.travelDetection, false);
              assert.equal(updated.body.settings.recoverableRetry, false);
              await page
                .getByRole('link', { name: 'Onboarding', exact: true })
                .click();
              await page
                .getByText(
                  'The published default for members without a saved Dating mode is',
                  { exact: false },
                )
                .waitFor();
              await page
                .getByText('Use Home location', { exact: true })
                .waitFor();
              await page
                .getByRole('link', { name: 'Location Management' })
                .first()
                .click();
              await page.waitForURL(origin + '/location');
              await page
                .getByRole('heading', { name: 'Published revision 2' })
                .waitFor();
              await page.getByRole('tab', { name: 'History' }).click();
              await page
                .getByRole('button', { name: 'Preview rollback to revision 1' })
                .click();
              await page
                .getByRole('heading', { name: 'Restore revision 1' })
                .waitFor();
              await page
                .getByLabel('Rollback reason')
                .fill('Restore location defaults');
              await page
                .getByRole('button', { name: 'Restore location policy' })
                .click();
              await page
                .getByRole('heading', { name: 'Published revision 3' })
                .waitFor();
              const current = await locationPolicy('location.state');
              assert.deepEqual(current.body.settings, initial.body.settings);
              const history = await locationPolicy('location.history');
              assert.deepEqual(
                history.body.versions.map(({ action }) => action),
                ['rollback', 'publish', 'initial'],
              );
              const audit = await pool.query(`
                SELECT operation FROM ibeseech.authorization_audit
                WHERE environment='local' AND outcome='allowed'
                  AND operation IN ('location.publish','location.rollback')
                ORDER BY operation;
              `);
              assert.deepEqual(
                audit.rows.map(({ operation }) => operation),
                ['location.publish', 'location.rollback'],
              );
              const marketPolicy = (operation, args = {}) =>
                locationPolicy('market.' + operation, args);
              const initialMarketResponse = await marketPolicy('state');
              assert.equal(initialMarketResponse.status, 200);
              const initialMarket = initialMarketResponse.body;
              const memberTables = [
                'accounts',
                'account_sessions',
                'member_profiles',
                'profile_media',
                'dating_preferences',
                'member_profile_privacy',
                'member_location_state',
                'device_dating_location',
                'discovery_verification_evidence',
              ];
              const snapshot = async () =>
                Promise.all(
                  memberTables.map(
                    async (table) =>
                      (
                        await pool.query(
                          "SELECT count(*) AS count,md5(coalesce(string_agg(x::text,',' ORDER BY x::text),'')) AS digest FROM ibeseech." +
                            table +
                            ' x',
                        )
                      ).rows[0],
                  ),
                );
              const beforeMarkets = await snapshot();
              const marketArgs = {
                catalog: initialMarket.catalog,
                baseRevision: initialMarket.revision,
              };
              const unrelatedMarket = await marketPolicy('save', {
                ...marketArgs,
                active: ['ZZ'],
              });
              assert.equal(unrelatedMarket.status, 422);
              const justification = {
                reason: 'Exercise local market publication',
              };
              await page
                .getByRole('link', { name: 'Market Management' })
                .click();
              await page.waitForURL(origin + '/markets');
              await page
                .getByRole('columnheader', {
                  name: 'Active members with confirmed Home',
                })
                .waitFor();
              await page
                .getByText(/Members without a confirmed Home are excluded/)
                .waitFor();
              await page
                .getByText('Suppressed (fewer than 5)')
                .first()
                .waitFor();
              await page
                .getByText('United States (US)', { exact: true })
                .waitFor();
              await page
                .getByRole('textbox', {
                  name: 'Search countries and territories',
                })
                .fill('United States');
              await page
                .getByRole('button', { name: 'Select all shown' })
                .click();
              await page
                .getByRole('button', { name: 'Clear selection' })
                .click();
              await page
                .getByRole('checkbox', { name: 'Select United States' })
                .check();
              await page
                .getByRole('button', { name: 'Activate selected', exact: true })
                .click();
              await page
                .getByRole('button', { name: 'Preview changes' })
                .click();
              await page
                .getByRole('heading', { name: 'Publication preview' })
                .waitFor();
              await page.getByRole('button', { name: 'Save draft' }).click();
              await page
                .getByRole('button', { name: 'Preview changes' })
                .click();
              await page
                .getByRole('heading', { name: 'Publication preview' })
                .waitFor();
              const draft = (await marketPolicy('state')).body.draft;
              assert.deepEqual(draft.active, ['US']);
              const missingReason = await marketPolicy('publish', {
                ...marketArgs,
                token: draft.token,
                reason: '   ',
              });
              assert.equal(missingReason.status, 403);
              const invite = await signedStaffRequest({
                action: 'invite',
                email: 'country-reviewer@fixture.invalid',
                role: 'reviewer',
              });
              assert.equal(invite.status, 200);
              const reviewer = await openStaff(
                'country-reviewer@fixture.invalid',
                invite.body.invitation,
                staffToken(),
              );
              assert.equal((await gateway.session(reviewer.token)).ok, true);
              for (const operation of [
                'market.state',
                'market.save',
                'market.publish',
                'market.rollback',
              ]) {
                assert.equal(
                  (
                    await gateway.admin(reviewer.token, operation, {
                      ...marketArgs,
                      token: draft.token,
                      restore: 0,
                      active: ['US'],
                      ...justification,
                    })
                  ).ok,
                  false,
                );
              }
              const staleMarket = await marketPolicy('publish', {
                ...marketArgs,
                ...justification,
              });
              assert.equal(staleMarket.status, 409);
              await page
                .getByRole('textbox', { name: 'Reason' })
                .fill(justification.reason);
              await page
                .getByRole('button', { name: 'Publish market changes' })
                .click();
              await page
                .getByRole('heading', { name: 'local · revision 1' })
                .waitFor();
              assert.deepEqual((await marketPolicy('state')).body.countries, [
                {
                  code: 'CA',
                  active: false,
                  supported: true,
                  homeMembersFloor: null,
                },
                {
                  code: 'US',
                  active: true,
                  supported: true,
                  homeMembersFloor: null,
                },
              ]);
              assert.equal(
                (
                  await pool.query(
                    "SELECT ibeseech.discovery_market_active('local','US-TX') AS active",
                  )
                ).rows[0].active,
                true,
              );
              assert.equal(
                (
                  await pool.query(
                    "SELECT ibeseech.discovery_market_active('production','US-TX') AS active",
                  )
                ).rows[0].active,
                false,
              );
              await page
                .getByRole('button', { name: 'Show publication history' })
                .click();
              await page
                .getByRole('button', { name: 'Preview rollback to revision 0' })
                .click();
              await page
                .getByRole('heading', { name: 'Rollback preview' })
                .waitFor();
              await page
                .getByRole('textbox', { name: 'Reason' })
                .fill('Restore local market baseline');
              await page
                .getByRole('button', { name: 'Publish rollback' })
                .click();
              await page
                .getByRole('heading', { name: 'local · revision 2' })
                .waitFor();
              const marketAudit = await pool.query(`
                SELECT operation,after_state FROM ibeseech.authorization_audit
                WHERE environment='local' AND operation IN ('market.publish','market.rollback')
                ORDER BY id;`);
              assert.deepEqual(
                marketAudit.rows.map(({ operation }) => operation),
                ['market.publish', 'market.rollback'],
              );
              assert.deepEqual(
                marketAudit.rows.map(({ after_state }) => after_state.reason),
                [justification.reason, 'Restore local market baseline'],
              );
              assert.ok(
                marketAudit.rows.every(
                  ({ after_state }) =>
                    !Object.hasOwn(after_state, 'ownerApproval'),
                ),
              );
              const marketIsolation = await marketPolicy('state', {
                environment: 'production',
              });
              assert.equal(marketIsolation.body.environment, 'local');
              const raceArgs = {
                ...marketArgs,
                baseRevision: 2,
                active: ['US', 'CA'],
              };
              const race = await Promise.all([
                marketPolicy('save', raceArgs),
                marketPolicy('save', raceArgs),
              ]);
              assert.deepEqual(
                race.map(({ status }) => status).sort(),
                [200, 409],
              );
              const savedMarket = (await marketPolicy('state')).body.draft;
              assert.equal(
                await pool
                  .query(
                    "SELECT count(*)::integer AS count FROM ibeseech.discovery_active_markets WHERE environment='local'",
                  )
                  .then((result) => result.rows[0].count),
                0,
              );
              const scope =
                "FROM ibeseech.authorization_contexts c JOIN ibeseech.authorization_staff s ON c.staff_id=s.id WHERE s.environment='local' AND s.primary_role='founder' AND c.revoked_at IS NULL";
              const authTimes = (
                await pool.query(
                  'SELECT c.id,c.authenticated_at::text AS authenticated_at,c.expires_at::text AS expires_at ' +
                    scope,
                )
              ).rows;
              try {
                for (const context of authTimes) {
                  await pool.query(
                    "UPDATE ibeseech.authorization_contexts SET authenticated_at=clock_timestamp()-interval '6 minutes',expires_at=clock_timestamp()+interval '7 hours' WHERE id=$1",
                    [context.id],
                  );
                }
                const staleMfa = await marketPolicy('publish', {
                  ...raceArgs,
                  token: savedMarket.token,
                  ...justification,
                });
                assert.equal(staleMfa.status, 403);
                assert.equal(staleMfa.body.error, 'recent_mfa_required');
              } finally {
                for (const context of authTimes) {
                  await pool.query(
                    'UPDATE ibeseech.authorization_contexts SET authenticated_at=$2,expires_at=$3 WHERE id=$1',
                    [context.id, context.authenticated_at, context.expires_at],
                  );
                }
              }
              const bulk = await marketPolicy('publish', {
                ...raceArgs,
                token: savedMarket.token,
                ...justification,
              });
              assert.equal(bulk.status, 200);
              const activated = await pool.query(
                "SELECT country_code FROM ibeseech.discovery_active_markets WHERE environment='local' ORDER BY country_code",
              );
              assert.deepEqual(
                activated.rows.map((row) => row.country_code),
                ['CA', 'US'],
              );
              const deactivate = {
                ...marketArgs,
                baseRevision: 3,
                active: ['CA'],
              };
              const deactivationDraft = await marketPolicy('save', deactivate);
              assert.equal(deactivationDraft.status, 200);
              const deactivated = await marketPolicy('publish', {
                ...deactivate,
                token: deactivationDraft.body.token,
                reason: 'Deactivate fixture US market',
              });
              assert.equal(deactivated.status, 200);
              const eligibility = await pool.query(
                "SELECT ibeseech.discovery_market_active('local','US-TX') AS us, ibeseech.discovery_market_active('local','CA') AS ca",
              );
              assert.deepEqual(eligibility.rows[0], { us: false, ca: true });
              assert.deepEqual(await snapshot(), beforeMarkets);
            },
          );
          await screens.test(
            'active work survives stale MFA, renews in place, and locks after inactivity',
            async () => {
              const {
                rows: [founder],
              } = await pool.query(
                "SELECT id FROM ibeseech.authorization_staff WHERE environment='local' AND primary_role='founder'",
              );
              await pool.query(
                `UPDATE ibeseech.authorization_contexts
                 SET authenticated_at=clock_timestamp()-interval '6 minutes',
                     expires_at=clock_timestamp()+interval '7 hours'
                 WHERE staff_id=$1 AND revoked_at IS NULL`,
                [founder.id],
              );
              for (const [path, heading] of [
                ['', 'Overview'],
                ['/staff', 'Staff directory'],
                ['/invitations', 'Invitations'],
                ['/packages', 'Roles and permissions'],
                ['/audit-logs', 'Audit history'],
                ['/members', 'Members'],
                ['/configuration', 'Registration settings'],
              ]) {
                await page.goto(origin + (path || '/'));
                await page
                  .getByRole('heading', { name: heading, exact: true })
                  .first()
                  .waitFor();
                if (path === '/staff') {
                  await page.getByRole('table').waitFor();
                  assert.equal(
                    await page
                      .getByRole('table')
                      .getByText('founder@fixture.invalid')
                      .count(),
                    0,
                  );
                }
                if (path === '/members') {
                  await page
                    .getByRole('button', { name: /^View member / })
                    .first()
                    .click();
                  await page
                    .getByText('Renew MFA to view member identity.', {
                      exact: true,
                    })
                    .waitFor();
                }
              }
              await page.clock.install();
              await page.goto(origin + '/onboarding');
              await page
                .getByRole('heading', { name: 'Published revision 4' })
                .waitFor();
              await page.getByRole('tab', { name: 'Preferences' }).click();
              await page.getByLabel('Default (mi)').fill('40');
              await page.getByRole('button', { name: 'Save draft' }).click();
              await page.getByText('Draft saved.', { exact: true }).waitFor();
              await page.reload();
              await page
                .getByText('Draft 1 is based on revision 4.', { exact: true })
                .waitFor();
              await page
                .getByRole('tab', { name: 'Review and publish' })
                .click();
              await page
                .getByRole('button', { name: 'Preview changes' })
                .click();
              await page
                .getByLabel('Reason')
                .fill('Expired MFA must prevent publication');
              await page.getByRole('button', { name: 'Publish draft' }).click();
              await page
                .getByRole('status')
                .getByText(
                  'Renew MFA before publishing or restoring a revision.',
                )
                .waitFor();

              const {
                rows: [beforeRenewal],
              } = await pool.query(
                `SELECT c.id,c.authenticated_at,c.expires_at FROM ibeseech.authorization_contexts c
                 JOIN ibeseech.staff_sessions s ON s.context_id=c.id
                 WHERE c.staff_id=$1 AND c.revoked_at IS NULL ORDER BY s.last_activity DESC LIMIT 1`,
                [founder.id],
              );
              await page.getByRole('tab', { name: 'Preferences' }).click();
              await page.getByLabel('Default (mi)').fill('45');
              const renewal = page.getByRole('dialog', { name: 'Renew MFA' });
              await page
                .getByRole('button', { name: 'Renew MFA', exact: true })
                .click();
              const code = totp(founderKey, 1);
              await renewal.getByLabel('Authenticator code').fill(code);
              await renewal
                .getByRole('button', { name: 'Verify code' })
                .click();
              await renewal.waitFor({ state: 'hidden' });
              await page
                .getByRole('button', { name: 'Renew MFA', exact: true })
                .waitFor({ state: 'hidden' });
              assert.equal(
                await page.getByLabel('Default (mi)').inputValue(),
                '45',
              );
              const {
                rows: [afterRenewal],
              } = await pool.query(
                `SELECT authenticated_at,expires_at,mfa_renewed_at
                 FROM ibeseech.authorization_contexts WHERE id=$1`,
                [beforeRenewal.id],
              );
              assert.deepEqual(
                afterRenewal.authenticated_at,
                beforeRenewal.authenticated_at,
              );
              assert.deepEqual(
                afterRenewal.expires_at,
                beforeRenewal.expires_at,
              );
              assert.ok(
                afterRenewal.mfa_renewed_at > afterRenewal.authenticated_at,
              );
              await page.getByRole('button', { name: 'Save draft' }).click();
              await page
                .getByText('Draft 2 is based on revision 4.', { exact: true })
                .waitFor();
              await pool.query(
                'UPDATE ibeseech.authorization_contexts SET mfa_renewed_at=NULL WHERE id=$1',
                [beforeRenewal.id],
              );
              await page.reload();
              await page
                .getByRole('button', { name: 'Renew MFA', exact: true })
                .click();
              await renewal.getByLabel('Authenticator code').fill(code);
              await renewal
                .getByRole('button', { name: 'Verify code' })
                .click();
              await renewal.getByRole('alert').waitFor();
              await renewal.getByRole('button', { name: 'Close' }).click();

              await pool.query(
                `UPDATE ibeseech.staff_sessions
                 SET last_activity=clock_timestamp()-interval '5 minutes 1 second'
                 WHERE staff_id=$1`,
                [founder.id],
              );
              await page.clock.fastForward(301_000);
              await page
                .getByRole('heading', { name: 'Workspace locked' })
                .waitFor();
              await page.reload();
              await page
                .getByRole('heading', { name: 'Workspace locked' })
                .waitFor();
              assert.equal(
                await page
                  .getByRole('heading', { name: 'Published revision 4' })
                  .count(),
                0,
              );
              const result = await pool.query(
                `SELECT count(*)::int AS live FROM ibeseech.staff_sessions s
                 JOIN ibeseech.authorization_contexts c ON c.id=s.context_id
                 WHERE s.staff_id=$1 AND c.revoked_at IS NULL
                   AND s.last_activity + make_interval(secs=>s.idle_seconds)>clock_timestamp()`,
                [founder.id],
              );
              assert.ok(result.rows[0].live > 0);
              await pool.query(
                'UPDATE ibeseech.staff_credentials SET last_step=-1 WHERE staff_id=$1',
                [founder.id],
              );
              await page.goto(origin + privateEntry);
              await page.getByLabel('Email').fill(founderEmail);
              await page
                .getByLabel('Password', { exact: true })
                .fill(localPassword);
              await page
                .getByRole('button', { name: 'Sign in', exact: true })
                .click();
              await page
                .getByLabel('Authenticator code')
                .fill(totp(founderKey));
              await page
                .getByRole('button', { name: 'Verify authenticator' })
                .click();
              await page
                .getByRole('heading', { name: 'Overview', exact: true })
                .waitFor();
              await page.goto(origin + '/onboarding');
              await page
                .getByText('Draft 2 is based on revision 4.', { exact: true })
                .waitFor();
            },
          );
        } finally {
          await admin.close();
        }
      });
      await t.test(
        'audit checkpoint survives backup and restore without runtime audit access',
        () => {
          assert.equal(
            psql(
              database,
              "SELECT ibeseech.authorization_verify_audit('local');",
            ),
            't',
          );
          docker(
            'pg_dump',
            '-U',
            'postgres',
            '-d',
            database,
            '--schema=ibeseech',
            '--no-unlogged-table-data',
            '-Fc',
            '-f',
            '/tmp/staff.dump',
          );
          docker(
            'pg_restore',
            '-U',
            'postgres',
            '--exit-on-error',
            '--single-transaction',
            '-d',
            'staff_restore',
            '/tmp/staff.dump',
          );
          const checkpoint =
            "SELECT event_id,encode(event_hash,'hex') FROM ibeseech.authorization_audit_checkpoint('local');";
          assert.equal(
            psql('staff_restore', checkpoint),
            psql(database, checkpoint),
          );
          assert.equal(
            psql(
              'staff_restore',
              'SELECT ibeseech.onboarding_configuration_current(), count(*) FROM ibeseech.onboarding_configuration_versions',
            ),
            psql(
              database,
              'SELECT ibeseech.onboarding_configuration_current(), count(*) FROM ibeseech.onboarding_configuration_versions',
            ),
          );
        },
      );
    } finally {
      await browser?.close();
      web?.kill();
      await gateway?.close();
      await pool?.end();
      tools(['stop', container]);
    }
  },
);
