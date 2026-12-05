import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import {
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  X509Certificate,
} from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttp, request as httpRequest } from 'node:http';
import {
  createServer as createHttps,
  request as httpsRequest,
} from 'node:https';
import { connect } from 'node:net';
import { resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { openDatabaseClient } from '../../../database/dist/src/client.js';
import {
  closeApiApplication,
  createApiApplication,
} from '../../../apps/api/dist/bootstrap.js';
import { readApiConfiguration } from '../../../apps/api/dist/config/api-configuration.js';
import { signedJwt } from '../../../apps/api/tests/fixtures/password-fixture.mjs';
import { verifyIndependentGateways } from './gateway-failover.mjs';

const members = ['viewer', 'arrival', 'outside'].map(
  (name) => name + '@rt4.example.invalid',
);
const ready = (server, port = 0) => {
  server.listen(port, '127.0.0.1');
  return once(server, 'listening');
};
const random = () => randomBytes(32).toString('base64url');
function docker(args, env) {
  return execFileSync('docker', args, {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  }).trim();
}

function relay(getDestination, tls) {
  const create = tls ? (handler) => createHttps(tls, handler) : createHttp;
  const server = create((request, response) => {
    const destination = getDestination(request);
    if (!destination) return response.writeHead(404).end();
    const upstream = httpRequest(
      {
        hostname: '127.0.0.1',
        port: destination.port,
        method: request.method,
        path: destination.path,
        headers: request.headers,
      },
      (reply) => {
        response.writeHead(reply.statusCode, reply.headers);
        reply.pipe(response);
      },
    );
    upstream.on('error', () => response.destroy());
    request.on('aborted', () => upstream.destroy());
    request.pipe(upstream);
  });
  if (tls) {
    server.on('upgrade', (request, client, head) => {
      const destination = getDestination(request);
      if (destination?.path !== '/auth/realtime') return client.destroy();
      const upstream = connect(destination.port, '127.0.0.1');
      upstream.on('error', () => client.destroy());
      client.on('error', () => upstream.destroy());
      client.on('close', () => upstream.destroy());
      upstream.on('close', () => client.destroy());
      const headers = [];
      for (let n = 0; n < request.rawHeaders.length; n += 2) {
        headers.push(request.rawHeaders[n] + ': ' + request.rawHeaders[n + 1]);
      }
      upstream.write(
        [
          request.method + ' ' + destination.path + ' HTTP/1.1',
          ...headers,
          '',
          '',
        ].join('\r\n'),
      );
      upstream.write(head);
      client.pipe(upstream);
      upstream.pipe(client);
    });
  }
  const sockets = new Set();
  server.on('connection', (client) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
  });
  return {
    server,
    async close() {
      if (!server.listening) return;
      const closed = once(server, 'close');
      server.close();
      for (const client of sockets) client.destroy();
      await closed;
    },
  };
}

async function obtainPassword(checkOnly) {
  if (checkOnly) return 'Aa7!' + random();
  assert.notEqual(
    process.stdin.isTTY,
    true,
    'Use the documented private PowerShell prompt.',
  );
  const input = createInterface({ input: process.stdin, terminal: false });
  try {
    const line = await once(input, 'line', {
      signal: AbortSignal.timeout(5_000),
    });
    if (
      line[0].length < 16 ||
      line[0].length > 72 ||
      !/^[\x21-\x7e]+$/.test(line[0])
    ) {
      throw new Error(
        'Use 16–72 printable ASCII characters for the disposable fixture password.',
      );
    }
    return line[0];
  } finally {
    input.close();
  }
}

function publicTls(folder) {
  const key = resolve(folder, 'ephemeral-tls.key');
  const cert = resolve(folder, 'loopback-public.pem');
  const openssl =
    process.platform === 'win32'
      ? 'C:/Program Files/Git/usr/bin/openssl.exe'
      : 'openssl';
  try {
    execFileSync(
      openssl,
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        key,
        '-out',
        cert,
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    try {
      unlinkSync(key);
    } catch {
      /* no key was created */
    }
  }
}

function readMember(port, cert, path, payload, access) {
  return new Promise((resolve, reject) => {
    const body = payload === undefined ? undefined : JSON.stringify(payload);
    const request = httpsRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        ca: cert,
        method: body ? 'POST' : 'GET',
        headers: {
          ...(body
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(body),
              }
            : {}),
          ...(access ? { authorization: 'Bearer ' + access } : {}),
        },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          try {
            const text = Buffer.concat(chunks).toString();
            resolve({
              status: response.statusCode,
              body: text ? JSON.parse(text) : null,
            });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.on('error', reject);
    request.setTimeout(8000, () => request.destroy());
    request.end(body);
  });
}

export async function runOwnerAuthentication({
  owner,
  psql,
  folder,
  container,
  databaseBootstrap,
  port,
  providerPort,
  addMembers,
  checkOnly,
}) {
  assert.match(container, /^[a-f0-9]{64}$/);
  const password = await obtainPassword(checkOnly);
  const providerRelay = relay((request) =>
    request.url.startsWith('/auth/v1/')
      ? { port: providerPort, path: request.url.slice('/auth/v1'.length) }
      : null,
  );
  await ready(providerRelay.server);
  const providerOrigin =
    'http://127.0.0.1:' + providerRelay.server.address().port;
  const issuer = providerOrigin + '/auth/v1';
  const signingKey = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  }).privateKey;
  const kid = randomUUID();
  const signingJwk = {
    ...signingKey.export({ format: 'jwk' }),
    kid,
    alg: 'ES256',
    use: 'sig',
    key_ops: ['sign', 'verify'],
  };
  const admin = signedJwt(
    { privateKey: signingKey, jwk: signingJwk },
    {
      iss: issuer,
      role: 'service_role',
      exp: Math.floor(Date.now() / 1000) + 3600,
    },
  );
  const localJwtSecret = random();
  let identityContainer;
  let app;
  let gateway;
  let stage = 'disposable identity database';
  try {
    psql('CREATE DATABASE rt4_identity;');
    psql(
      `
      CREATE SCHEMA auth;
      DO \$roles\$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_auth_admin') THEN CREATE ROLE supabase_auth_admin; END IF;
      END
      \$roles\$;`,
      'postgres',
      'rt4_identity',
    );
    psql(
      readFileSync(
        'database/provider/supabase/development-access-token-hook.sql',
        'utf8',
      ).replace('\'"development"\'::jsonb', '\'"local"\'::jsonb'),
      'postgres',
      'rt4_identity',
    );
    psql(
      readFileSync(
        'database/provider/supabase/development-send-email-hook.sql',
        'utf8',
      ),
      'postgres',
      'rt4_identity',
    );
    const input = {
      GOTRUE_API_HOST: '0.0.0.0',
      GOTRUE_API_PORT: '9999',
      API_EXTERNAL_URL: issuer,
      GOTRUE_SITE_URL: providerOrigin,
      GOTRUE_DB_DRIVER: 'postgres',
      GOTRUE_DB_NAMESPACE: 'auth',
      GOTRUE_DB_DATABASE_URL:
        'postgres://postgres:' +
        databaseBootstrap +
        '@127.0.0.1:5432/rt4_identity?sslmode=disable&search_path=auth',
      GOTRUE_JWT_SECRET: localJwtSecret,
      GOTRUE_JWT_ISSUER: issuer,
      GOTRUE_JWT_KEYS: JSON.stringify([
        signingJwk,
        {
          kty: 'oct',
          k: Buffer.from(localJwtSecret).toString('base64url'),
          alg: 'HS256',
        },
      ]),
      GOTRUE_JWT_AUD: 'authenticated',
      GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
      GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
      GOTRUE_DISABLE_SIGNUP: 'true',
      GOTRUE_MAILER_AUTOCONFIRM: 'false',
      GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED: 'true',
      GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI:
        'pg-functions://postgres/ibeseech_dev_auth_hook/custom_access_token',
      GOTRUE_HOOK_SEND_EMAIL_ENABLED: 'true',
      GOTRUE_HOOK_SEND_EMAIL_URI:
        'pg-functions://postgres/ibeseech_dev_auth_hook/deny_authentication_email',
    };
    stage = 'GoTrue startup';
    identityContainer = docker(
      [
        'run',
        '--detach',
        '--rm',
        '--pull',
        'never',
        '--network',
        'container:' + container,
        '--label',
        'ibeseech.task=RT.4-owner-auth',
        ...Object.keys(input).flatMap((key) => ['--env', key]),
        'public.ecr.aws/supabase/gotrue:v2.198.0',
      ],
      { ...process.env, ...input },
    );
    let online = false;
    for (let n = 0; n < 40 && !online; n++) {
      try {
        online = (
          await fetch(issuer + '/health', { signal: AbortSignal.timeout(1000) })
        ).ok;
      } catch {
        /* startup */
      }
      if (!online) await delay(300);
    }
    assert(online, 'GoTrue did not become ready.');
    stage = 'GoTrue disposable account provisioning';
    const subjects = [];
    for (const email of members) {
      const provisioned = await fetch(issuer + '/admin/users', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          authorization: 'Bearer ' + admin,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email, password, email_confirm: true }),
      });
      assert.equal(provisioned.status, 200);
      subjects.push((await provisioned.json()).id);
    }
    stage = 'disposable account and identity seeding';
    owner(addMembers(1, 3, { issuer, subjects }));
    owner(`UPDATE ibeseech.accounts SET onboarding_completed_at=NULL WHERE id IN
        (SELECT account_id FROM ibeseech.account_sessions WHERE provider_session_id='audit-2');
      UPDATE ibeseech.member_profile_privacy v SET paused=true
        FROM ibeseech.member_profiles p JOIN ibeseech.account_sessions s USING(account_id)
        WHERE v.profile_id=p.id AND s.provider_session_id='audit-3';
      DELETE FROM ibeseech.account_sessions WHERE provider_session_id IN ('audit-1','audit-2','audit-3');`);
    const runtimePassword = randomBytes(24).toString('hex');
    psql(`ALTER ROLE ibeseech_runtime LOGIN PASSWORD '${runtimePassword}';`);
    const settings = {
      APP_NAME: 'iBeseech',
      APP_ENV: 'local',
      PORT: '3000',
      LIMIT_USER: '20',
      DATABASE_URL:
        'postgresql://ibeseech_runtime:' +
        runtimePassword +
        '@127.0.0.1:' +
        port +
        '/audit_schema',
      AUTH_EMAIL_AVAILABLE: 'true',
      AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
      AUTH_SUPABASE_ISSUER: issuer,
      AUTH_SUPABASE_AUDIENCE: 'authenticated',
      AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256',
      AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'ibeseech_environment',
      AUTH_SESSION_KEY_VERSION: 'v1',
      AUTH_SESSION_DIGEST_KEY: random(),
      AUTH_SESSION_CUSTODY_KEY: random(),
      AUTH_REGISTRATION_BINDING_KEY: random(),
      SUPABASE_URL: providerOrigin,
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_' + random(),
      DATING_LOCATION_CATALOG_VERSION: 'audit-fixture',
      REALTIME_ENABLED: 'true',
    };
    stage = 'local Build 18 startup';
    app = await createApiApplication(
      readApiConfiguration(settings),
      () => openDatabaseClient(settings),
      undefined,
      undefined,
      settings,
    );
    await app.listen(0, '127.0.0.1');
    const backendPort = app.getHttpServer().address().port;
    const tls = publicTls(folder);
    gateway = relay(
      (request) => ({ port: backendPort, path: request.url }),
      tls,
    );
    await ready(gateway.server, checkOnly ? 0 : 38443);
    const androidPort = gateway.server.address().port;
    assert.equal(
      (await readMember(androidPort, tls.cert, '/version')).body.build,
      18,
    );
    assert.equal(
      (await readMember(androidPort, tls.cert, '/health/ready')).status,
      200,
    );
    stage = 'local Build 18 password grant';
    if (checkOnly) {
      const signed = await readMember(androidPort, tls.cert, '/auth/password', {
        email: members[0],
        password,
      });
      assert.equal(signed.status, 200);
      stage = 'local Build 18 session check';
      const session = await readMember(
        androidPort,
        tls.cert,
        '/auth/session',
        undefined,
        signed.body.accessToken,
      );
      assert.equal(session.status, 200);
      stage = 'local Build 18 Discovery check';
      const discovery = await readMember(
        androidPort,
        tls.cert,
        '/auth/discovery/query',
        { pageSize: 10, filters: {} },
        signed.body.accessToken,
      );
      assert.equal(discovery.status, 200);
      stage = 'independent local gateways and deadline races';
      const second = fork(
        new URL('./gateway-worker.mjs', import.meta.url),
        [],
        {
          env: settings,
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        },
      );
      const exited = once(second, 'exit');
      const stopSecondary = async () => {
        if (second.exitCode === null && second.signalCode === null) {
          assert(second.kill('SIGKILL'));
        }
        await exited;
      };
      let secondRelay;
      let failover;
      try {
        const [started] = await Promise.race([
          once(second, 'message', { signal: AbortSignal.timeout(8000) }),
          exited.then(() => {
            throw new Error('Second gateway exited during startup');
          }),
        ]);
        assert(
          Number.isInteger(started.port) &&
            started.port > 1024 &&
            started.port < 65536,
        );
        secondRelay = relay(
          (request) => ({ port: started.port, path: request.url }),
          tls,
        );
        await ready(secondRelay.server);
        const other = await readMember(
          androidPort,
          tls.cert,
          '/auth/password',
          { email: members[2], password },
        );
        assert.equal(other.status, 200);
        const otherSession = await readMember(
          androidPort,
          tls.cert,
          '/auth/session',
          undefined,
          other.body.accessToken,
        );
        assert.equal(otherSession.status, 200);
        const arrival = owner(
          "SELECT account_id FROM ibeseech.provider_identities WHERE subject='" +
            subjects[1] +
            "';",
        );
        failover = await verifyIndependentGateways({
          owner,
          container,
          primary: androidPort,
          secondary: secondRelay.server.address().port,
          certificate: tls.cert,
          viewer: {
            access: signed.body.accessToken,
            account: session.body.accountId,
          },
          outside: {
            access: other.body.accessToken,
            account: otherSession.body.accountId,
          },
          arrival,
          read: readMember,
          stopSecondary,
        });
      } finally {
        await stopSecondary();
        await secondRelay?.close();
      }
      const proof = {
        build: 18,
        ready: true,
        normalGoTruePassword: true,
        authorizedSession: true,
        authorizedDiscovery: true,
        failover,
      };
      writeFileSync(
        resolve(folder, 'owner-auth-check.json'),
        JSON.stringify(proof, null, 2) + '\n',
      );
      console.log(JSON.stringify(proof));
      return;
    }
    const certificateDer = new X509Certificate(tls.cert).raw.toString('base64');
    writeFileSync(
      resolve(folder, 'owner-auth-ready.json'),
      JSON.stringify(
        {
          build: 18,
          localTlsPort: androidPort,
          certificateDer,
          members,
        },
        null,
        2,
      ) + '\n',
      { flag: 'wx' },
    );
    console.log(
      'Build 18 isolated fixture ready on https://127.0.0.1:' +
        androidPort +
        '. Use the documented Android Studio owner sign-in.',
    );
    await Promise.race([
      once(process, 'SIGINT'),
      once(process, 'SIGTERM'),
      delay(45 * 60_000, undefined, { ref: false }),
    ]);
  } catch (error) {
    const status =
      typeof error.actual === 'number' ? ' (status ' + error.actual + ')' : '';
    const constraint = String(error.stderr ?? '').match(
      /constraint "([a-z_][a-z0-9_]{0,62})"/,
    )?.[1];
    const detail = constraint ? ' (constraint ' + constraint + ')' : '';
    throw new Error(
      'Isolated fixture failed at ' + stage + status + detail + '.',
    );
  } finally {
    await gateway?.close();
    if (app) await closeApiApplication(app);
    if (identityContainer) docker(['stop', identityContainer]);
    await providerRelay.close();
  }
}
