import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApiApplication } from '../dist/bootstrap.js';
import {
  loadApiEnvironment,
  readApiConfiguration,
} from '../dist/config/api-configuration.js';
import { createIngressDiagnostics } from '../dist/auth/ingress-diagnostics.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';

const canonical = 'api-dev.ibeseech.com';
const fallback = 'ibeseech-api-dev.onrender.com';
const url = '/operations/ingress-diagnostics';
const first = '192.0.2.17';
const second = '198.51.100.19';
const credential = randomBytes(32).toString('base64url');
const render = {
  APP_NAME: 'iBeseech',
  APP_ENV: 'development',
  PORT: '10000',
  HOSTED_LISTENER_ENABLED: 'true',
  RENDER: 'true',
  RENDER_SERVICE_TYPE: 'web',
  RENDER_EXTERNAL_HOSTNAME: fallback,
};
const iso = (time) => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');
const enabled = (start = Date.now()) => ({
  ...render,
  INGRESS_DIAGNOSTICS_ENABLED: 'true',
  INGRESS_DIAGNOSTICS_EXPIRES_AT: iso(start + 60_000),
  INGRESS_DIAGNOSTICS_OPERATOR_KEY: credential,
});
const proof = (address) =>
  createHmac('sha256', Buffer.from(credential, 'base64url'))
    .update('ibeseech.ingress-diagnostics.v1\0' + address)
    .digest('base64url');

function request(
  firstAddress = first,
  host = canonical,
  operation = 'attribution',
) {
  return {
    url,
    method: 'POST',
    headers: {
      host,
      authorization: 'Bearer ' + credential,
      'cf-connecting-ip': firstAddress,
    },
    payload: { operation, expectedClientProof: proof(firstAddress) },
  };
}

test('configuration is process-only and restricted to the exact hosted Development service and a bounded expiry', (t) => {
  const now = Date.parse('2026-11-30T18:00:00Z');
  const base = enabled(now);
  const directory = mkdtempSync(join(tmpdir(), 'ibeseech-ingress-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const profile = join(directory, '.env');
  writeFileSync(
    profile,
    Object.entries(base)
      .map(([key, value]) => key + '=' + value)
      .join('\n'),
  );
  const loaded = loadApiEnvironment({}, profile);
  assert.equal(loaded.INGRESS_DIAGNOSTICS_ENABLED, undefined);
  assert.equal(loaded.INGRESS_DIAGNOSTICS_EXPIRES_AT, undefined);
  assert.equal(loaded.INGRESS_DIAGNOSTICS_OPERATOR_KEY, undefined);
  for (const changes of [
    { INGRESS_DIAGNOSTICS_ENABLED: undefined },
    { INGRESS_DIAGNOSTICS_ENABLED: 'false' },
    { INGRESS_DIAGNOSTICS_ENABLED: 'yes' },
    { INGRESS_DIAGNOSTICS_OPERATOR_KEY: 'short' },
    { INGRESS_DIAGNOSTICS_OPERATOR_KEY: undefined },
    { INGRESS_DIAGNOSTICS_EXPIRES_AT: undefined },
    { INGRESS_DIAGNOSTICS_EXPIRES_AT: iso(now) },
    { INGRESS_DIAGNOSTICS_EXPIRES_AT: iso(now + 16 * 60_000) },
    { INGRESS_DIAGNOSTICS_EXPIRES_AT: '2026-02-30T18:00:00Z' },
    { APP_ENV: 'production' },
    { HOSTED_LISTENER_ENABLED: 'false' },
    { RENDER: 'false' },
    { RENDER_SERVICE_TYPE: 'worker' },
    { RENDER_EXTERNAL_HOSTNAME: 'another.onrender.com' },
  ]) {
    assert.equal(
      createIngressDiagnostics({ ...base, ...changes }, () => now),
      undefined,
    );
  }
  assert.equal(typeof createIngressDiagnostics(base, () => now), 'function');
  assert.equal(
    createIngressDiagnostics(
      {
        ...base,
        AUTH_SESSION_KEY_VERSION: 'v1',
        AUTH_SESSION_DIGEST_KEY: randomBytes(32).toString('base64url'),
        AUTH_SESSION_CUSTODY_KEY: randomBytes(32).toString('base64url'),
        AUTH_REGISTRATION_BINDING_KEY: credential,
      },
      () => now,
    ),
    undefined,
  );
});

test('checks raw header cardinality, rejects duplicate credentials and expires by wall or monotonic time', () => {
  const start = Date.parse('2026-11-30T18:00:00Z');
  let now = start;
  let elapsed = 0;
  const probe = createIngressDiagnostics(
    enabled(start),
    () => now,
    () => elapsed,
  );
  const { headers, payload } = request();
  const rawHeaders = Object.entries(headers).flat();
  const reply = { header() {} };
  const probeWith = (extra) =>
    probe(
      {
        url,
        headers,
        body: payload,
        raw: { rawHeaders: [...rawHeaders, ...extra] },
      },
      reply,
    );
  for (const fields of [
    ['Authorization', headers.authorization],
    ['Host', canonical],
  ]) {
    assert.throws(() => probeWith(fields), { code: 'RESOURCE_NOT_FOUND' });
  }
  assert.deepEqual(probeWith(['CF-Connecting-IP', second]), {
    edgeFieldCount: 2,
    attributionAccepted: false,
    expectedAddressMatched: false,
  });
  elapsed = 60_000;
  now = start - 60_000;
  assert.throws(() => probeWith([]), { code: 'RESOURCE_NOT_FOUND' });
  elapsed = 0;
  now = start + 60_000;
  assert.throws(() => probeWith([]), { code: 'RESOURCE_NOT_FOUND' });
});

test('disabled route is absent and the authorized probe compares two networks and shares one client budget', async (t) => {
  const blockedProvider = t.mock.method(globalThis, 'fetch', () =>
    assert.fail('Unexpected provider call.'),
  );
  let databaseCalls = 0;
  const connect = async () => ({
    client: {
      $queryRaw: async () => {
        databaseCalls++;
        return [{ ready: 1 }];
      },
      $executeRaw: () => assert.fail('Unexpected database write.'),
    },
    close: async () => {},
  });
  const config = readApiConfiguration(render);
  const disabled = await createApiApplication(
    config,
    connect,
    undefined,
    undefined,
    render,
  );
  t.after(() => disabled.close());
  const absent = await disabled
    .getHttpAdapter()
    .getInstance()
    .inject(request());
  assert.equal(absent.statusCode, 404);
  assert.equal(absent.headers['x-ibeseech-diagnostic-process'], undefined);

  const logs = [];
  const logger = new BackendLogger(config, (line) => logs.push(line));
  const app = await createApiApplication(
    config,
    connect,
    logger,
    undefined,
    enabled(),
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  const initialDatabaseCalls = databaseCalls;
  const badCredential = request();
  badCredential.headers.authorization =
    'Bearer ' + randomBytes(32).toString('base64url');
  const missing = request();
  delete missing.headers.authorization;
  for (const wrong of [
    missing,
    badCredential,
    request(first, 'unexpected.test'),
  ]) {
    const result = await http.inject(wrong);
    assert.equal(result.statusCode, 404);
    assert.equal(result.headers['x-ibeseech-diagnostic-process'], undefined);
  }
  const samples = [];
  for (const host of [canonical, fallback]) {
    for (const caseName of [
      'baseline',
      'ignored',
      'conflict',
      'list',
      'other-network',
    ]) {
      const sample = request(
        caseName === 'other-network' ? second : first,
        host,
      );
      if (caseName === 'ignored') {
        Object.assign(sample.headers, {
          'x-forwarded-for': second,
          'x-real-ip': second,
          forwarded: 'for=' + second,
        });
      }
      if (caseName === 'conflict')
        sample.payload.expectedClientProof = proof(second);
      if (caseName === 'list')
        sample.headers['cf-connecting-ip'] = first + ', ' + second;
      const result = await http.inject(sample);
      assert.equal(result.statusCode, 200);
      assert.equal(result.headers['cache-control'], 'no-store');
      assert.deepEqual(result.json(), {
        edgeFieldCount: 1,
        attributionAccepted: caseName !== 'list',
        expectedAddressMatched: !['list', 'conflict'].includes(caseName),
      });
      samples.push(result);
    }
  }
  for (const [index, address] of [
    first,
    first,
    first,
    first,
    first,
    first,
    second,
    second,
  ].entries()) {
    const result = await http.inject(
      request(address, index % 2 ? fallback : canonical, 'rate'),
    );
    assert.equal(result.statusCode, index === 5 ? 429 : 200);
    if (index === 5) assert.ok(Number(result.headers['retry-after']) > 0);
    samples.push(result);
  }
  const exhausted = await http.inject(request());
  assert.equal(exhausted.statusCode, 404);
  assert.equal(exhausted.headers['x-ibeseech-diagnostic-process'], undefined);
  const markers = samples.map(
    ({ headers }) => headers['x-ibeseech-diagnostic-process'],
  );
  assert.match(markers[0], /^[a-f0-9]{32}$/);
  assert.equal(new Set(markers).size, 1);
  const allOutput =
    samples.map((sample) => sample.body).join(' ') + logs.join(' ');
  for (const privateValue of [
    credential,
    first,
    second,
    proof(first),
    'cf-connecting-ip',
  ]) {
    assert.ok(!allOutput.includes(privateValue));
  }
  const availability = await http.inject({
    url: '/auth/availability',
    headers: { host: canonical },
  });
  assert.deepEqual(availability.json(), {
    email: false,
    facebook: false,
    google: false,
    phone: false,
    publicRegistrationAvailable: false,
  });
  assert.equal(databaseCalls, initialDatabaseCalls);
  assert.equal(blockedProvider.mock.callCount(), 0);
});
