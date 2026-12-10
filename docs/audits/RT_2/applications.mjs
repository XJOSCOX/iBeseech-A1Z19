import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import process from 'node:process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { SessionCredentials } from '../../../apps/api/dist/auth/session-credentials.js';

async function load(root) {
  const read = (path) => import(pathToFileURL(resolve(root, path)).href);
  return {
    ...(await read('apps/api/dist/bootstrap.js')),
    ...(await read('apps/api/dist/config/api-configuration.js')),
    ...(await read('database/dist/src/client.js')),
  };
}

export async function verifyApplications({
  folder,
  psql,
  owner,
  port,
  expectedSavedLocation = false,
  liveDiscovery = false,
  candidateBuild = 18,
  container,
}) {
  const password = randomBytes(24).toString('hex');
  psql(`ALTER ROLE ibeseech_runtime LOGIN PASSWORD '${password}';`);
  const key = randomBytes(32);
  const custody = randomBytes(32);
  const sid = owner(
    "SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1';",
  );
  const credentials = new SessionCredentials(key, custody).create(
    sid,
    'access',
  );
  owner(
    `UPDATE ibeseech.account_sessions SET access_digest='${credentials.digest}' WHERE id='${sid}';`,
  );
  const input = {
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3000',
    DATABASE_URL: `postgresql://ibeseech_runtime:${password}@127.0.0.1:${port}/audit_schema`,
    LIMIT_USER: '20',
    AUTH_EMAIL_AVAILABLE: 'true',
    AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
    AUTH_SUPABASE_ISSUER: 'https://fixture.supabase.co/auth/v1',
    AUTH_SUPABASE_AUDIENCE: 'authenticated',
    AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256',
    AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'ibeseech_environment',
    AUTH_SESSION_KEY_VERSION: 'v1',
    AUTH_SESSION_DIGEST_KEY: key.toString('base64url'),
    AUTH_SESSION_CUSTODY_KEY: custody.toString('base64url'),
    AUTH_REGISTRATION_BINDING_KEY: randomBytes(32).toString('base64url'),
    SUPABASE_URL: 'https://fixture.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
    DATING_LOCATION_CATALOG_VERSION: 'audit-fixture',
  };
  const baseline = await load('.tmp/rt2-build17');
  const candidate = await load('.');
  const proof = {};
  for (const [build, variant] of [
    [baseline, 17],
    [candidate, candidateBuild],
  ]) {
    const settings = {
      ...input,
      REALTIME_ENABLED: variant === candidateBuild ? 'true' : 'false',
    };
    const app = await build.createApiApplication(
      build.readApiConfiguration(settings),
      () => build.openDatabaseClient(settings),
      undefined,
      undefined,
      settings,
    );
    try {
      const inject = (method, url, payload) =>
        app
          .getHttpAdapter()
          .getInstance()
          .inject({
            method,
            url,
            headers: { authorization: 'Bearer ' + credentials.token },
            payload,
          });
      assert.equal((await inject('GET', '/version')).json().build, variant);
      assert.equal((await inject('GET', '/health/ready')).statusCode, 200);
      assert.equal((await inject('GET', '/auth/session')).statusCode, 200);
      const location = await inject('GET', '/auth/member/location');
      assert.equal(location.statusCode, 200);
      if (expectedSavedLocation) {
        assert.equal(location.json().location.current.state, 'saved');
        assert.equal(location.json().location.current.acceptedLocation, true);
      }
      assert.equal(
        (await inject('GET', '/auth/discovery/capabilities')).statusCode,
        200,
      );
      const page = await inject('POST', '/auth/discovery/query', {
        pageSize: 10,
        filters: {},
      });
      assert.equal(page.statusCode, 200);
      assert.equal(page.json().items.length, 1);
      proof[variant] = {
        version: variant,
        readiness: 200,
        session: 200,
        location: 200,
        capabilities: 200,
        discoveryProfiles: 1,
        ...(expectedSavedLocation ? { acceptedCurrent: 'saved' } : {}),
      };
      if (variant === candidateBuild) {
        await app.listen(0, '127.0.0.1');
        if (process.env.IBESEECH_RT3_ANDROID_FIXTURE === 'true') {
          const { verifyAndroid } = await import('../RT_3/fixture.mjs');
          await verifyAndroid({
            app,
            folder,
            owner,
            sid,
            access: credentials.token,
          });
        }
        const socket = new WebSocket(
          `ws://127.0.0.1:${app.getHttpServer().address().port}/auth/realtime`,
          'ibeseech.rt.v1',
          { headers: { authorization: 'Bearer ' + credentials.token } },
        );
        socket.on('error', () => undefined);
        const welcome = once(socket, 'message', {
          signal: AbortSignal.timeout(4_000),
        });
        await once(socket, 'open', { signal: AbortSignal.timeout(4_000) });
        assert.equal(JSON.parse((await welcome)[0]).type, 'welcome');
        const subscribed = once(socket, 'message', {
          signal: AbortSignal.timeout(4_000),
        });
        socket.send(
          JSON.stringify({
            v: 1,
            kind: 'control',
            type: 'subscribe',
            scope: 'sync',
          }),
        );
        assert.equal(JSON.parse((await subscribed)[0]).type, 'subscribed');
        const subject =
          "(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-2')";
        const viewer =
          "(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-1')";
        if (liveDiscovery) {
          const registered = () =>
            owner(
              `SELECT count(*) FROM ibeseech.rt_connection WHERE session_id='${sid}' AND generation=discovery_generation;`,
            );
          for (let attempt = 0; attempt < 20 && registered() !== '1'; attempt++)
            await delay(100);
          assert.equal(registered(), '1');
        }
        const observed = once(socket, 'message', {
          signal: AbortSignal.timeout(5_000),
        });
        const started = performance.now();
        owner(
          liveDiscovery
            ? `INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id) VALUES (${viewer},${subject});`
            : `SELECT ibeseech.rt_mark_dirty('local',(SELECT account_id FROM ibeseech.account_sessions WHERE id='${sid}'),'sync');`,
        );
        const committed = performance.now();
        const raw = (await observed)[0];
        const signal = JSON.parse(raw);
        assert.equal(signal.type, 'resync.required');
        if (liveDiscovery) {
          assert.deepEqual(Object.keys(signal).sort(), [
            'epoch',
            'kind',
            'stream',
            'type',
            'v',
          ]);
          const received = performance.now();
          const result = await inject('POST', '/auth/discovery/query', {
            pageSize: 1,
            filters: {},
            detailId: owner(`SELECT ${subject};`),
            live: true,
          });
          assert.equal(result.statusCode, 200);
          assert.deepEqual(result.json().items, []);
          proof[variant].liveDiscovery = {
            postCommitToWebSocketMs: received - committed,
            mutationCallToWebSocketMs: received - started,
            postCommitThroughRestMs: performance.now() - committed,
            signalBytes: raw.length,
            authorizedRevalidationRequests: 1,
          };
          owner('DELETE FROM ibeseech.discovery_blocks;');
          const { profileSharedPool } =
            await import('../RT_4/pool-profile.mjs');
          const detailId = owner(`SELECT ${subject};`);
          proof[variant].sharedPool = await profileSharedPool(
            () =>
              inject('POST', '/auth/discovery/query', {
                pageSize: 1,
                filters: {},
                detailId,
                live: true,
              }),
            container,
          );
        } else {
          proof[variant].syntheticSignalRoundTripMs =
            performance.now() - started;
        }
        const closed = once(socket, 'close', {
          signal: AbortSignal.timeout(4_000),
        });
        owner(
          `UPDATE ibeseech.account_sessions SET access_digest='v1.'||repeat('e',64) WHERE id='${sid}';`,
        );
        assert.equal((await closed)[0], 4401);
        proof[variant].revokedSocketClosed = true;
      }
    } finally {
      await build.closeApiApplication(app);
    }
  }
  writeFileSync(
    resolve(folder, 'realtime-applications.json'),
    JSON.stringify(proof, null, 2) + '\n',
  );
}
