import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { chromium } from 'playwright-core';
import pg from 'pg';
import { StaffGateway, staffToken } from '@ibeseech/database/staff';
import { staffTotp } from '../../../database/dist/src/staff-crypto.js';
import { verifyFounderShell } from './founder.browser.mjs';
import {
  verifyAdminScreens,
  verifyStaffAdministration,
} from './staff-administration.browser.mjs';
import {
  verifyMemberAdministration,
  verifyMemberScreens,
} from './member-registration.browser.mjs';

const database = 'staff_fixture';
const origin = 'http://127.0.0.1:3200';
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
const migrations = readdirSync(databaseMigrations)
  .filter((name) => /^\d{14}_/.test(name))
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
  { timeout: 120_000 },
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
        'postgres:17-alpine',
      ],
      { env: { ...process.env, POSTGRES_PASSWORD: administratorPassword } },
    );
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
        { input: sql },
      );
    const docker = (...args) => tools(['exec', container, ...args]);
    let gateway;
    let pool;
    let web;
    let browser;
    try {
      await ready(
        () => !!docker('pg_isready', '-h', '127.0.0.1', '-U', 'postgres'),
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
      });
      psql(
        'postgres',
        `
      CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE ROLE ibeseech_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
      CREATE ROLE ${fixtureRole} LOGIN NOINHERIT NOBYPASSRLS PASSWORD '${runtimePassword}';
      CREATE DATABASE ${database};
      CREATE DATABASE staff_clean;
      CREATE DATABASE staff_restore;
    `,
      );
      const provision = `
      CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
      REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
      GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime;
      SET ROLE ibeseech_migrator;
    `;
      await t.test('clean apply and upgrade preserve P4 and T001 scope', () => {
        assert.equal(migrations.length, 7);
        psql('staff_clean', provision + migrations.join('\n'));
        psql(database, provision + migrations.slice(0, 4).join('\n'));
        psql(database, 'INSERT INTO ibeseech.accounts DEFAULT VALUES;');
        const before = psql(database, 'SELECT id FROM ibeseech.accounts');
        psql(
          database,
          'SET ROLE ibeseech_migrator;\n' + migrations.slice(4).join('\n'),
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
      });
      gateway = new StaffGateway({
        ...config,
        databaseUrl: databaseUrl.href,
        registration: { maximum: 4, available: true },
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
        const session = await gateway.redeem(complete.gateway, browserValue);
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
            new URL(
              '../../../node_modules/next/dist/bin/next',
              import.meta.url,
            ),
          );
          web = spawn(
            process.execPath,
            [script, 'start', '--hostname', '127.0.0.1', '--port', '3200'],
            {
              cwd: fileURLToPath(new URL('../', import.meta.url)),
              windowsHide: true,
              stdio: 'ignore',
              env: {
                ...process.env,
                NEXT_TELEMETRY_DISABLED: '1',
                APP_ENV: 'local',
                LIMIT_USER: '4',
                PUBLIC_REGISTRATION_ALLOWED: 'true',
                ADMIN_GATEWAY_ENABLED: 'true',
                ADMIN_GATEWAY_PATH: privateEntry,
                ADMIN_STAFF_DATABASE_URL: databaseUrl.href,
                ADMIN_STAFF_CRYPTO_KEY: config.key,
              },
            },
          );
          await ready(
            async () =>
              web.exitCode === null && (await globalThis.fetch(origin)).ok,
          );
          browser = await chromium.launch({
            channel: 'chrome',
            headless: true,
            args: ['--disable-background-networking'],
          });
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
            .getByRole('navigation', { name: 'Founder Center navigation' })
            .getByRole('link', { name: 'Legal', exact: true })
            .click();
          await page
            .getByRole('heading', { name: 'Legal', exact: true })
            .waitFor();
          const shellCookies = (await visitor.cookies()).filter(
            (cookie) => cookie.name === '__Host-ib-staff-session',
          );
          await verifyFounderShell(browserTest, browser, origin, shellCookies);
          await page.goto(origin);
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
            'T003 protected staff administration screens',
            () => verifyAdminScreens(page, origin),
          );
          await screens.test(
            'T004 member and registration browser workflow',
            () => verifyMemberScreens(page, origin),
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
