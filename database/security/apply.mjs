import { readFileSync } from 'node:fs';
import console from 'node:console';
import process from 'node:process';
import assert from 'node:assert/strict';
import { URL } from 'node:url';
import { catalog } from './catalog.mjs';
import { assertBoundary } from './boundary.mjs';
import {
  developmentProfile,
  safeError,
  sessionClient,
  withClient,
} from './target.mjs';

const ddl = readFileSync(new URL('./bootstrap.sql', import.meta.url), 'utf8');
let step = 'guard';
try {
  assert.equal(process.argv[2], '--apply-development-security');
  await withClient(
    sessionClient(developmentProfile(), 'migration', 'postgres'),
    async (client) => {
      await client.query('BEGIN');
      try {
        await client.query('SET LOCAL lock_timeout = 3000');
        await client.query('SET LOCAL statement_timeout = 10000');
        await client.query('SELECT pg_advisory_xact_lock(3005, 1)');
        const before = await catalog(client);
        assert(
          before.target.expected_database &&
            before.target.bootstrap &&
            before.target.database_create &&
            before.target.role_create &&
            !before.target.migration_history &&
            before.target.public_or_app_relations === 0,
        );
        const existing = before.roles.filter(({ role }) =>
          role.startsWith('ibeseech_'),
        );
        const fresh = !before.target.app_schema && existing.length === 0;
        assert(fresh || (before.target.app_schema && existing.length === 2));
        if (fresh) {
          step = 'scoped DDL';
          await client.query(ddl);
        }
        step = 'boundary and provider integrity';
        const boundaries = await assertBoundary(client);
        const after = await catalog(client);
        assert.equal(after.provider_fingerprint, before.provider_fingerprint);
        assert(
          after.target.app_schema &&
            after.target.public_or_app_relations === 0 &&
            !after.target.migration_history,
        );
        step = 'commit';
        await client.query('COMMIT');
        console.log(
          JSON.stringify({
            result: fresh ? 'applied' : 'already provisioned',
            providerCatalogUnchanged: true,
            schema: 'ibeseech',
            roles: boundaries,
          }),
        );
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    },
  );
} catch (error) {
  console.error(
    JSON.stringify({ securitySetup: 'failed', step, code: safeError(error) }),
  );
  process.exitCode = 1;
}
