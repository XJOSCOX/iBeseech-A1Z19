import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';
import pg from 'pg';
import {
  openDatabaseClient,
  StaffAuthorizationStore,
} from '../dist/src/index.js';

const migrationsDir = new URL('../migrations/', import.meta.url);
const migrations = readdirSync(migrationsDir)
  .filter(
    (name) =>
      /^\d{14}_/.test(name) &&
      name <= '20261130000200_authorization_foundation',
  )
  .sort()
  .map((name) =>
    readFileSync(new URL(`${name}/migration.sql`, migrationsDir), 'utf8'),
  );
const sqlRole = 'fixture_staff';
const staffPassword = randomBytes(24).toString('hex');
const adminPassword = randomBytes(24).toString('hex');
const containers = (...args) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
const db = 'authorization_upgrade';
const clean = 'authorization_clean';
const restored = 'authorization_restore';
const env = 'local';
const global = { kind: 'global' };
const simple = 'overview.view';
const support = 'support.case.manage';
const suspension = 'moderation.suspension.apply';
const ban = 'moderation.permanent-ban.issue';
const contexts = {};
const actors = Object.fromEntries(
  [
    'founder',
    'administrator',
    'moderator',
    'reviewer',
    'reviewed',
    'pending',
    'revocationTarget',
  ].map((key) => [key, randomUUID()]),
);
const owner = randomUUID();
const member = randomUUID();
const region = { kind: 'region', id: randomUUID() };
const other = { kind: 'region', id: randomUUID() };
const department = { kind: 'department', id: randomUUID() };
const resource = randomUUID();
const outsider = randomUUID();
const conflict = randomUUID();
const unreviewed = randomUUID();

test('P5 authorization on disposable PostgreSQL', async (t) => {
  const container = execFileSync(
    'docker',
    [
      'run',
      '--pull',
      'never',
      '--rm',
      '--label',
      'ibeseech.task=P5-T001',
      '-p',
      '127.0.0.1::5432',
      '-e',
      'POSTGRES_PASSWORD',
      '-d',
      'postgres:17-alpine',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, POSTGRES_PASSWORD: adminPassword },
    },
  ).trim();
  const docker = (...args) => containers('exec', container, ...args);
  const psql = (database, sql) =>
    execFileSync(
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
        database,
        '-v',
        'ON_ERROR_STOP=1',
      ],
      { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] },
    ).trim();
  try {
    const deadline = Date.now() + 45_000;
    for (;;) {
      try {
        docker('pg_isready', '-h', '127.0.0.1', '-U', 'postgres');
        break;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        await delay(500);
      }
    }
    t.diagnostic(docker('postgres', '--version'));
    const mapping = containers('port', container, '5432/tcp').match(
      /^127\.0\.0\.1:(\d+)$/,
    );
    assert.ok(mapping, 'fixture must bind loopback only');
    const port = Number(mapping[1]);
    const pool = new pg.Pool({
      host: '127.0.0.1',
      port,
      database: db,
      user: 'postgres',
      password: adminPassword,
      max: 3,
    });
    let connection;
    try {
      psql(
        'postgres',
        `
        CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT NOBYPASSRLS;
        CREATE ROLE ibeseech_runtime NOLOGIN NOINHERIT NOBYPASSRLS;
        CREATE ROLE fixture_public NOLOGIN NOINHERIT NOBYPASSRLS;
        CREATE ROLE ${sqlRole} LOGIN NOINHERIT NOBYPASSRLS PASSWORD '${staffPassword}';
        CREATE DATABASE ${db};
        CREATE DATABASE ${clean};
        CREATE DATABASE ${restored};
      `,
      );
      const setup = `
        CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
        REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
        GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime, ${sqlRole};
        SET ROLE ibeseech_migrator;
      `;
      assert.equal(
        migrations.length,
        4,
        'fixture baseline must be reviewed when migrations change',
      );
      await t.test(
        'clean application has no staff or grants and only approved catalog entries enabled',
        () => {
          psql(clean, setup + migrations.slice(0, 3).join('\n'));
          assert.throws(
            () => psql(clean, migrations[3]),
            /Authorization objects require the dedicated migration role/,
          );
          assert.equal(
            psql(
              clean,
              "SELECT to_regclass('ibeseech.authorization_staff') IS NULL;",
            ),
            't',
          );
          psql(clean, 'SET ROLE ibeseech_migrator;\n' + migrations[3]);
          const seeded = psql(
            clean,
            `SELECT
          (SELECT count(*) FROM ibeseech.authorization_staff) || '|' ||
          (SELECT count(*) FROM ibeseech.authorization_grants) || '|' ||
          (SELECT count(*) FROM ibeseech.authorization_package_versions) || '|' ||
          (SELECT count(*) FROM ibeseech.authorization_packages WHERE environment = 'local') || '|' ||
          (SELECT count(*) FROM ibeseech.authorization_capabilities) || '|' ||
          (SELECT count(*) FROM ibeseech.authorization_capabilities WHERE enabled);`,
          );
          assert.equal(seeded, '0|0|0|15|50|5');
        },
      );
      await t.test(
        'upgrade preserves member accounts, admission, identity, receipt and session records',
        () => {
          psql(db, setup + migrations.slice(0, 3).join('\n'));
          const operation = randomUUID();
          const provider = randomUUID();
          const policy = randomUUID();
          const session = randomUUID();
          psql(
            db,
            `
          INSERT INTO ibeseech.accounts (id) VALUES ('${owner}'), ('${member}');
          INSERT INTO ibeseech.provider_identities (id, account_id, issuer, subject, verified_method)
          VALUES ('${provider}', '${owner}', 'https://fixture.invalid', 'synthetic', 'PASSWORD');
          INSERT INTO ibeseech.admission_operations (id, account_id) VALUES ('${operation}', '${owner}');
          INSERT INTO ibeseech.legal_policy_references (id, policy_key, version, language, digest, kind)
          VALUES ('${policy}', 'terms-of-service', '1', 'en', repeat('0', 64), 'ACCEPTANCE');
          INSERT INTO ibeseech.legal_receipts (account_id, reference_id) VALUES ('${owner}', '${policy}');
          INSERT INTO ibeseech.account_sessions (id, account_id, identity_id, provider_session_id, original_method, environment, state, revoked_at)
          VALUES ('${session}', '${owner}', '${provider}', 'synthetic', 'PASSWORD', 'local', 'REVOKED', now());
        `,
          );
          const snapshotSql = `
          SELECT jsonb_build_array(
            (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM ibeseech.accounts a),
            (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM ibeseech.provider_identities a),
            (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM ibeseech.admission_operations a),
            (SELECT jsonb_agg(to_jsonb(a)) FROM ibeseech.legal_receipts a),
            (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM ibeseech.account_sessions a)
          );`;
          const before = psql(db, snapshotSql);
          psql(db, 'SET ROLE ibeseech_migrator;\n' + migrations[3]);
          assert.equal(psql(db, snapshotSql), before);
        },
      );

      for (const [name, id] of Object.entries(actors)) {
        const role = ['founder', 'administrator', 'moderator'].includes(name)
          ? name
          : 'reviewer';
        await pool.query(
          'INSERT INTO ibeseech.authorization_staff (id, environment, primary_role, active, department_id) VALUES ($1,$2,$3,$4,$5)',
          [
            id,
            env,
            role,
            name !== 'pending',
            name === 'pending' || name === 'reviewed' ? department.id : null,
          ],
        );
        const {
          rows: [context],
        } = await pool.query(
          `
          INSERT INTO ibeseech.authorization_contexts (environment, staff_id, authority_version, authenticated_at, expires_at)
          VALUES ($1,$2,0,clock_timestamp(),clock_timestamp()+interval '1 hour') RETURNING id
        `,
          [env, id],
        );
        contexts[name] = { environment: env, contextId: context.id };
      }
      await pool.query(
        `
        UPDATE ibeseech.authorization_capabilities SET enabled = true WHERE id = ANY($1::text[])
      `,
        [[simple, support, suspension, ban]],
      );
      for (const [id, scope, reviewer, assignee] of [
        [resource, region, actors.reviewed, null],
        [outsider, other, actors.reviewed, null],
        [conflict, region, actors.reviewed, actors.reviewer],
        [unreviewed, region, actors.founder, null],
      ]) {
        await pool.query(
          `
          INSERT INTO ibeseech.authorization_resources
            (id, environment, scope_kind, scope_id, owner_account_id, independent_reviewer_id, assigned_staff_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7)
        `,
          [id, env, scope.kind, scope.id, owner, reviewer, assignee],
        );
      }
      await pool.query(
        'INSERT INTO ibeseech.authorization_conflicts VALUES ($1,$2,$3)',
        [env, conflict, actors.reviewer],
      );
      psql(
        db,
        `
        GRANT EXECUTE ON FUNCTION
          ibeseech.authorization_assign_role(text,uuid,uuid,text,boolean,timestamptz),
          ibeseech.authorization_issue_grant(text,uuid,uuid,text,uuid,text,uuid,timestamptz,boolean),
          ibeseech.authorization_revoke_grant(text,uuid,uuid),
          ibeseech.authorization_draft_package(text,uuid,text,text,uuid,text[]),
          ibeseech.authorization_publish_package(text,uuid,uuid),
          ibeseech.authorization_check(text,uuid,text,uuid,uuid,timestamptz)
        TO ${sqlRole};
      `,
      );
      connection = await openDatabaseClient({
        APP_NAME: 'iBeseech',
        APP_ENV: 'local',
        PORT: '3000',
        DATABASE_URL: `postgresql://${sqlRole}:${staffPassword}@127.0.0.1:${port}/${db}`,
      });
      const store = new StaffAuthorizationStore(connection.client);
      const expires = (seconds) => new Date(Date.now() + seconds * 1000);
      const grant = (target, capabilityId, scope = region, opts = {}) =>
        store.issueGrant(contexts[opts.by ?? 'founder'], {
          targetStaffId: actors[target],
          capabilityId,
          scope,
          expiresAt: opts.expiry,
          mayDelegate: opts.delegate ?? false,
        });
      const authorize = async (
        name,
        capabilityId = simple,
        resourceId = resource,
        ownerAccountId = owner,
        effectUntil,
      ) =>
        (
          await store.withResource(
            contexts[name] ?? { environment: env, contextId: member },
            { capabilityId, resourceId, ownerAccountId, effectUntil },
            async (tx) => {
              const [row] =
                await tx.$queryRaw`SELECT current_setting('ibeseech.authorization_actor', true) AS actor`;
              assert.equal(row.actor, actors[name]);
            },
          )
        ).outcome;

      await t.test(
        'role assignment observes governance, target scope, recent proof and self denial',
        async () => {
          assert.equal(await authorize('member'), 'denied');
          assert.equal(await authorize('founder'), 'denied');
          assert.equal(
            await store.assignRole(
              contexts.founder,
              actors.founder,
              'administrator',
              true,
            ),
            false,
          );
          assert.equal(
            await store.assignRole(
              contexts.founder,
              member,
              'administrator',
              true,
            ),
            false,
          );
          assert.equal(
            await store.assignRole(
              contexts.administrator,
              actors.pending,
              'moderator',
              true,
            ),
            false,
          );
          assert.ok(
            await grant('administrator', 'staff.role.assign', department, {
              expiry: expires(300),
            }),
          );
          assert.equal(
            await store.assignRole(
              contexts.administrator,
              actors.pending,
              'administrator',
              true,
              expires(120),
            ),
            false,
          );
          assert.equal(
            await store.assignRole(
              contexts.administrator,
              actors.moderator,
              'reviewer',
              true,
              expires(120),
            ),
            false,
          );
          assert.equal(
            await store.assignRole(
              contexts.administrator,
              actors.pending,
              'moderator',
              true,
            ),
            false,
          );
          assert.equal(
            await store.assignRole(
              contexts.administrator,
              actors.pending,
              'moderator',
              true,
              expires(120),
            ),
            true,
          );
          assert.equal(
            await authorize('pending'),
            'denied',
            'old context became stale on role change',
          );
          assert.equal(
            await store.assignRole(
              contexts.moderator,
              actors.pending,
              'reviewer',
              true,
            ),
            false,
          );
          assert.equal(
            await store.assignRole(
              contexts.reviewer,
              actors.pending,
              'reviewer',
              true,
            ),
            false,
          );
        },
      );

      await t.test(
        'staff context cannot cross environments or reuse stale recent authentication',
        async () => {
          const wrongEnvironment = {
            ...contexts.founder,
            environment: 'development',
          };
          assert.equal(
            await store.assignRole(
              wrongEnvironment,
              actors.pending,
              'moderator',
              true,
            ),
            false,
          );
          await pool.query(
            "UPDATE ibeseech.authorization_contexts SET authenticated_at = clock_timestamp() - interval '6 minutes' WHERE id = $1",
            [contexts.founder.contextId],
          );
          try {
            assert.equal(
              await store.assignRole(
                contexts.founder,
                actors.pending,
                'moderator',
                false,
              ),
              false,
            );
          } finally {
            await pool.query(
              'UPDATE ibeseech.authorization_contexts SET authenticated_at = clock_timestamp() WHERE id = $1',
              [contexts.founder.contextId],
            );
          }
          assert.equal(
            await store.assignRole(
              contexts.founder,
              actors.pending,
              'moderator',
              false,
            ),
            true,
          );
          assert.equal(await grant('pending', simple), null);
        },
      );

      await t.test(
        'scoped direct grants, overlapping packages, and independent publication',
        async () => {
          assert.equal(await grant('founder', simple), null);
          assert.equal(
            await grant('reviewer', 'finance.refund.authorize'),
            null,
          );
          const direct = await grant('reviewer', simple);
          assert.ok(direct);
          assert.equal(await authorize('reviewer'), 'authorized');
          assert.equal(await authorize('reviewer', simple, outsider), 'denied');
          assert.equal(await authorize('reviewer', simple, conflict), 'denied');
          assert.equal(
            await authorize('reviewer', simple, resource, member),
            'denied',
          );
          assert.equal(
            await authorize('moderator', simple, conflict),
            'denied',
          );
          assert.equal(
            await store.draftPackage(
              contexts.administrator,
              'fixture-package',
              region,
              [simple],
            ),
            null,
          );
          assert.ok(await grant('administrator', 'staff.package.draft'));
          assert.equal(
            await store.draftPackage(
              contexts.administrator,
              'fixture-package',
              global,
              [simple],
            ),
            null,
          );
          assert.equal(
            await store.draftPackage(
              contexts.founder,
              'fixture-protected',
              region,
              ['staff.role.assign'],
            ),
            null,
          );
          const first = await store.draftPackage(
            contexts.administrator,
            'fixture-package',
            region,
            [simple, support],
          );
          const second = await store.draftPackage(
            contexts.founder,
            'fixture-other',
            region,
            [simple],
          );
          assert.ok(first && second);
          async function approve(version, approver) {
            const {
              rows: [{ id }],
            } = await pool.query(
              `
            INSERT INTO ibeseech.authorization_publication_approvals
              (environment,package_version_id,approved_by,policy_reference,expires_at)
            VALUES ($1,$2,$3,gen_random_uuid(),clock_timestamp()+interval '1 hour') RETURNING id
          `,
              [env, version, actors[approver]],
            );
            return id;
          }
          const approval = await approve(first, 'administrator');
          assert.equal(
            await store.publishPackage(contexts.founder, approval),
            false,
          );
          await pool.query(
            'UPDATE ibeseech.authorization_publication_approvals SET approved_by=$1 WHERE id=$2',
            [actors.reviewed, approval],
          );
          assert.equal(
            await store.publishPackage(contexts.administrator, approval),
            false,
          );
          assert.equal(
            await store.publishPackage(contexts.founder, approval),
            true,
          );
          assert.equal(
            await store.publishPackage(contexts.founder, approval),
            false,
          );
          assert.equal(
            await store.publishPackage(
              contexts.founder,
              await approve(second, 'reviewed'),
            ),
            true,
          );
          const grants = [];
          for (const packageVersionId of [first, second]) {
            grants.push(
              await store.issueGrant(contexts.founder, {
                targetStaffId: actors.reviewer,
                packageVersionId,
                scope: region,
                mayDelegate: false,
              }),
            );
          }
          assert.ok(grants.every(Boolean));
          assert.equal(await store.revokeGrant(contexts.founder, direct), true);
          assert.equal(await authorize('reviewer'), 'authorized');
          assert.equal(await authorize('reviewer', support), 'authorized');
          assert.equal(
            await store.revokeGrant(contexts.founder, grants[0]),
            true,
          );
          assert.equal(await authorize('reviewer'), 'authorized');
          assert.equal(await authorize('reviewer', support), 'denied');
          assert.equal(
            await store.revokeGrant(contexts.founder, grants[1]),
            true,
          );
          assert.equal(await authorize('reviewer'), 'denied');
        },
      );

      await t.test(
        'delegation cannot expand scope, lifetime or redelegation and revokes immediately',
        async () => {
          const management = await grant(
            'administrator',
            'staff.grant.manage',
            region,
            { expiry: expires(600) },
          );
          const parent = await grant('administrator', simple, region, {
            expiry: expires(300),
            delegate: true,
          });
          assert.ok(management && parent);
          assert.equal(
            await grant('reviewer', simple, global, {
              by: 'administrator',
              expiry: expires(100),
            }),
            null,
          );
          assert.equal(
            await grant('reviewer', simple, region, {
              by: 'administrator',
              expiry: expires(500),
            }),
            null,
          );
          assert.equal(
            await grant('reviewer', simple, region, {
              by: 'administrator',
              expiry: expires(100),
              delegate: true,
            }),
            null,
          );
          assert.ok(
            await grant('reviewer', simple, region, {
              by: 'administrator',
              expiry: expires(100),
            }),
          );
          assert.equal(await authorize('reviewer'), 'authorized');
          assert.equal(
            await store.revokeGrant(contexts.founder, management),
            true,
          );
          assert.equal(await authorize('reviewer'), 'denied');
          assert.equal(
            await grant('reviewer', simple, region, { expiry: expires(-10) }),
            null,
          );
          assert.ok(
            await grant('reviewer', simple, region, { expiry: expires(2) }),
          );
          await delay(2100);
          assert.equal(await authorize('reviewer'), 'denied');
        },
      );

      await t.test(
        'Founder-only ban, independent review and temporary enforcement ceilings',
        async () => {
          assert.equal(await grant('reviewer', suspension), null);
          assert.ok(await grant('moderator', suspension));
          assert.ok(await grant('administrator', suspension));
          const inDays = (days) => expires(days * 86_400);
          assert.equal(
            await authorize(
              'moderator',
              suspension,
              resource,
              owner,
              inDays(6),
            ),
            'authorized',
          );
          assert.equal(
            await authorize(
              'moderator',
              suspension,
              resource,
              owner,
              inDays(8),
            ),
            'denied',
          );
          assert.equal(
            await authorize(
              'administrator',
              suspension,
              resource,
              owner,
              inDays(89),
            ),
            'authorized',
          );
          assert.equal(
            await authorize(
              'administrator',
              suspension,
              resource,
              owner,
              inDays(91),
            ),
            'denied',
          );
          assert.equal(await authorize('administrator', ban), 'denied');
          assert.equal(await authorize('founder', ban, unreviewed), 'denied');
          assert.equal(await authorize('founder', ban), 'authorized');
          await pool.query(
            `UPDATE ibeseech.authorization_resources
          SET enforcement_started_at = clock_timestamp() - interval '6 days' WHERE id = $1`,
            [resource],
          );
          assert.equal(
            await authorize(
              'moderator',
              suspension,
              resource,
              owner,
              inDays(2),
            ),
            'denied',
          );
        },
      );

      await t.test(
        'transaction lock serializes action and revocation; subsequent requests deny',
        async () => {
          const id = await grant('revocationTarget', simple);
          const session = await pool.connect();
          let revocation;
          try {
            await session.query('SET ROLE fixture_staff');
            await session.query('BEGIN');
            const parameters = [
              env,
              contexts.revocationTarget.contextId,
              simple,
              resource,
              owner,
            ];
            const sql =
              'SELECT ibeseech.authorization_check($1,$2,$3,$4,$5,NULL) AS allowed';
            assert.equal(
              (await session.query(sql, parameters)).rows[0].allowed,
              true,
            );
            let finished = false;
            revocation = store
              .revokeGrant(contexts.founder, id)
              .then((result) => {
                finished = true;
                return result;
              });
            await delay(100);
            assert.equal(finished, false);
            assert.equal(
              (await session.query(sql, parameters)).rows[0].allowed,
              true,
            );
            await session.query('COMMIT');
            assert.equal(await revocation, true);
            assert.equal(
              (await session.query(sql, parameters)).rows[0].allowed,
              false,
            );
            const {
              rows: [row],
            } = await session.query(`
            SELECT nullif(current_setting('ibeseech.authorization_actor',true),'') IS NULL AS clean
          `);
            assert.equal(row.clean, true);
            await session.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
            await assert.rejects(session.query(sql, parameters), {
              code: '22023',
            });
          } finally {
            await session.query('ROLLBACK');
            await session.query('RESET ROLE');
            session.release();
            await revocation;
          }
        },
      );

      await t.test(
        'forced RLS, denied direct writes and audit transaction integrity',
        async () => {
          assert.equal(
            psql(
              db,
              `SELECT count(*) FROM pg_class WHERE relnamespace='ibeseech'::regnamespace
          AND relname LIKE 'authorization_%' AND relkind='r' AND relrowsecurity AND relforcerowsecurity;`,
            ),
            '10',
          );
          const roleChecks = `SELECT
          has_table_privilege('fixture_staff','ibeseech.authorization_audit','INSERT'),
          has_table_privilege('fixture_staff','ibeseech.authorization_grants','UPDATE'),
          has_function_privilege('ibeseech_runtime','ibeseech.authorization_check(text,uuid,text,uuid,uuid,timestamptz)','EXECUTE'),
          has_function_privilege('fixture_public','ibeseech.authorization_check(text,uuid,text,uuid,uuid,timestamptz)','EXECUTE');`;
          assert.equal(psql(db, roleChecks), 'f|f|f|f');
          await assert.rejects(
            connection.client
              .$executeRaw`DELETE FROM ibeseech.authorization_audit`,
            /42501/,
          );
          assert.throws(
            () =>
              psql(
                db,
                'SET ROLE ibeseech_migrator; TRUNCATE ibeseech.authorization_audit;',
              ),
            /append-only/,
          );
          assert.throws(
            () =>
              psql(
                db,
                'SET ROLE ibeseech_migrator; UPDATE ibeseech.authorization_audit SET outcome = outcome;',
              ),
            /append-only/,
          );
          const count = 'SELECT count(*) FROM ibeseech.authorization_audit';
          const before = psql(db, count);
          await assert.rejects(
            store.withResource(
              contexts.founder,
              {
                capabilityId: ban,
                resourceId: resource,
                ownerAccountId: owner,
              },
              async () => {
                throw new Error('synthetic rollback');
              },
            ),
            /synthetic rollback/,
          );
          assert.equal(psql(db, count), before);
          assert.equal(
            psql(db, `SELECT ibeseech.authorization_verify_audit('local');`),
            't',
          );
        },
      );

      await t.test(
        'backup, restore and checkpoint detect audit mutation and tail deletion',
        () => {
          docker(
            'pg_dump',
            '-U',
            'postgres',
            '-d',
            db,
            '--schema=ibeseech',
            '-Fc',
            '-f',
            '/tmp/p5-t001.dump',
          );
          docker(
            'pg_restore',
            '-U',
            'postgres',
            '--exit-on-error',
            '--single-transaction',
            '-d',
            restored,
            '/tmp/p5-t001.dump',
          );
          const checkpoint = psql(
            db,
            `SELECT event_id || '|' || encode(event_hash,'hex')
          FROM ibeseech.authorization_audit_checkpoint('local');`,
          );
          assert.equal(
            psql(
              restored,
              `SELECT event_id || '|' || encode(event_hash,'hex')
          FROM ibeseech.authorization_audit_checkpoint('local');`,
            ),
            checkpoint,
          );
          const [eventId, hash] = checkpoint.split('|');
          const verify = `SELECT ibeseech.authorization_verify_audit('local', ${eventId}, decode('${hash}','hex'));`;
          assert.equal(psql(restored, verify), 't');
          psql(
            restored,
            'ALTER TABLE ibeseech.authorization_audit DISABLE TRIGGER authorization_audit_immutable;',
          );
          assert.equal(
            psql(
              restored,
              `BEGIN;
          DELETE FROM ibeseech.authorization_audit WHERE id >= ${eventId};
          SELECT ibeseech.authorization_verify_audit('local');
          ${verify}
          ROLLBACK;`,
            ),
            't\nf',
          );
          psql(
            restored,
            `UPDATE ibeseech.authorization_audit SET outcome='tampered'
          WHERE id=(SELECT min(id) FROM ibeseech.authorization_audit);`,
          );
          assert.equal(psql(restored, verify), 'f');
        },
      );
    } finally {
      await connection?.close();
      await pool.end();
    }
  } finally {
    containers('stop', container);
  }
});
