import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { rootCertificates } from 'node:tls';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { createApiApplication, startApi } from '../dist/bootstrap.js';
import {
  loadApiEnvironment,
  readApiConfiguration,
} from '../dist/config/api-configuration.js';

const hosted = {
  APP_NAME: 'iBeseech',
  APP_ENV: 'development',
  LOG_LEVEL: 'info',
  PORT: '4187',
  HOSTED_LISTENER_ENABLED: 'true',
  RENDER: 'true',
};

const fixture = async () => ({
  client: {
    async $queryRaw() {
      return [{ ready: 1 }];
    },
  },
  async close() {},
});

test('hosted listener requires explicit Render Development inputs and a permitted port', () => {
  assert.equal(readApiConfiguration(hosted).listenerHost, '0.0.0.0');
  assert.equal(
    readApiConfiguration({ ...hosted, HOSTED_LISTENER_ENABLED: undefined })
      .listenerHost,
    '127.0.0.1',
  );
  assert.equal(
    readApiConfiguration({ ...hosted, HOSTED_LISTENER_ENABLED: 'false' })
      .listenerHost,
    '127.0.0.1',
  );
  for (const invalid of [
    { APP_ENV: 'local' },
    { APP_ENV: 'staging' },
    { APP_ENV: 'production' },
    { RENDER: 'false' },
    { RENDER: undefined },
    { HOSTED_LISTENER_ENABLED: '0.0.0.0' },
    { PORT: undefined },
    { PORT: '18012' },
    { PORT: '18013' },
    { PORT: '19099' },
  ]) {
    assert.throws(
      () => readApiConfiguration({ ...hosted, ...invalid }),
      /configuration is invalid/,
    );
  }
});

test('dotenv cannot enable public binding or supply authentication inputs to the process', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ibeseech-hosted-fixture-'));
  const file = join(directory, '.env');
  t.after(() => {
    rmSync(file);
    rmdirSync(directory);
  });
  writeFileSync(
    file,
    'APP_NAME=iBeseech\nAPP_ENV=development\nPORT=3100\nHOSTED_LISTENER_ENABLED=true\nRENDER=true\nDATABASE_URL=private-local-fixture\nAUTH_EMAIL_AVAILABLE=true\nAUTH_SESSION_KEY_VERSION=fixture-only\nADMIN_GATEWAY_ENABLED=true\nSTAFF_API_SIGNING_KEY=fixture-only\nDEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS=4500',
  );
  const localUrl = pathToFileURL(file);
  assert.equal(
    loadApiEnvironment({}, localUrl).DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS,
    undefined,
  );
  assert.equal(
    loadApiEnvironment({}, localUrl).AUTH_EMAIL_AVAILABLE,
    undefined,
  );
  assert.equal(
    loadApiEnvironment({}, localUrl).AUTH_SESSION_KEY_VERSION,
    undefined,
  );
  assert.equal(
    loadApiEnvironment({}, localUrl).ADMIN_GATEWAY_ENABLED,
    undefined,
  );
  assert.equal(
    loadApiEnvironment({}, localUrl).STAFF_API_SIGNING_KEY,
    undefined,
  );
  assert.equal(
    readApiConfiguration(loadApiEnvironment({}, localUrl)).listenerHost,
    '127.0.0.1',
  );
  assert.equal(
    loadApiEnvironment(
      { RENDER: 'true', HOSTED_LISTENER_ENABLED: 'true' },
      localUrl,
    ).APP_ENV,
    undefined,
  );
  const projected = loadApiEnvironment(
    {
      ...hosted,
      PORT: '4222',
      DATABASE_URL: 'runtime-fixture',
      DIRECT_DATABASE_URL: 'migration-fixture',
      SUPABASE_SECRET_KEY: 'provider-fixture',
      PUBLIC_REGISTRATION_ALLOWED: 'true',
      AUTH_EMAIL_AVAILABLE: 'true',
      DATING_LOCATION_CATALOG_VERSION: 'world-geonames-ne512-r1',
      ADMIN_GATEWAY_ENABLED: 'true',
      STAFF_API_SIGNING_KEY: 'process-fixture',
      DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS: '4000',
      REAL_USER_OPERATIONS_ALLOWED: 'true',
    },
    localUrl,
  );
  assert.deepEqual(projected, {
    ...hosted,
    PORT: '4222',
    DATABASE_URL: 'runtime-fixture',
    SUPABASE_SECRET_KEY: 'provider-fixture',
    PUBLIC_REGISTRATION_ALLOWED: 'true',
    AUTH_EMAIL_AVAILABLE: 'true',
    DATING_LOCATION_CATALOG_VERSION: 'world-geonames-ne512-r1',
    ADMIN_GATEWAY_ENABLED: 'true',
    STAFF_API_SIGNING_KEY: 'process-fixture',
    DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS: '4000',
  });
  assert.equal(readApiConfiguration(projected).port, 4222);
});

test('approved listener passes the configured host and port to Fastify', async (t) => {
  const original = Server.prototype.listen;
  const capture = t.mock.method(
    Server.prototype,
    'listen',
    function (options, ...args) {
      // Capture the intended binding. Keep the test socket on loopback and use an ephemeral port.
      return original.call(
        this,
        { ...options, port: 0, host: '127.0.0.1' },
        ...args,
      );
    },
  );
  const app = await startApi(readApiConfiguration(hosted), fixture);
  t.after(() => app.close());
  assert.equal(capture.mock.calls[0].arguments[0].host, '0.0.0.0');
  assert.equal(capture.mock.calls[0].arguments[0].port, 4187);
});

test('hosted transport preserves health, disabled availability and standardized unknown routes without CORS', async (t) => {
  const app = await createApiApplication(readApiConfiguration(hosted), fixture);
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  for (const [url, expected] of [
    ['/health', 'alive'],
    ['/health/live', 'alive'],
    ['/health/ready', 'ready'],
  ]) {
    const result = await http.inject({
      url,
      headers: { origin: 'https://example.invalid' },
    });
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), { status: expected });
    assert.equal(result.headers['cache-control'], 'no-store');
    assert.equal(result.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(result.headers['access-control-allow-origin'], undefined);
  }
  for (const url of [
    '/',
    '/api/v1/auth/session',
    '/api/v1/register',
    '/api/v1/admin',
  ]) {
    const result = await http.inject({ url, method: 'GET' });
    assert.equal(result.statusCode, 404);
    assert.equal(result.json().code, 'RESOURCE_NOT_FOUND');
    assert.equal(result.json().requestId, result.headers['x-request-id']);
    assert.equal(result.headers['x-robots-tag'], 'noindex, nofollow');
  }
});

test('compiled hosted startup requires extra CA trust and then requires the runtime database URL', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ibeseech-hosted-ca-'));
  const certificate = join(directory, 'public-root.pem');
  t.after(() => {
    rmSync(certificate);
    rmdirSync(directory);
  });
  writeFileSync(certificate, rootCertificates[0]);
  const entry = fileURLToPath(new URL('../dist/main.js', import.meta.url));
  for (const [extra, expected] of [
    [undefined, 'database.certificate_trust.missing'],
    [certificate, 'database.connection.failed'],
  ]) {
    const result = spawnSync(process.execPath, [entry], {
      cwd: directory,
      env: {
        SystemRoot: process.env.SystemRoot,
        ...hosted,
        NODE_EXTRA_CA_CERTS: extra,
      },
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr.trim()).event, expected);
    assert.ok(!result.stdout.includes('http.listener.started'));
  }
});
