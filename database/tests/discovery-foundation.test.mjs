import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';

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
  'P7-T002 disposable PostgreSQL upgrade and role isolation',
  { timeout: 180_000 },
  async () => {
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
      }
    } finally {
      docker(['rm', '-f', container]);
    }
  },
);
