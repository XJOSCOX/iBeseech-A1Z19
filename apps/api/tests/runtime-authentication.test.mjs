import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import {
  parseServerConfiguration,
  runtimeAuthenticationVariables,
} from '@ibeseech/configuration/server';
import { createApiApplication } from '../dist/bootstrap.js';
import {
  loadApiEnvironment,
  readApiConfiguration,
} from '../dist/config/api-configuration.js';
import { HttpSupabaseTransport } from '../dist/auth/http-supabase-transport.js';
import { SupabasePasswordAdapter } from '../dist/auth/supabase-password-adapter.js';
import { createRuntimeAuthentication } from '../dist/auth/runtime-authentication.js';
import { SessionCredentials } from '../dist/auth/session-credentials.js';
import { AuthRequestLimits } from '../dist/auth/auth-request-limits.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import {
  fixtureClaims,
  keyPair,
  signedJwt,
} from './fixtures/password-fixture.mjs';

const origin = 'https://fixture.supabase.co';
const publishable = 'sb_publishable_fixture';
const secret = 'sb_secret_fixture';
const bytes = () => randomBytes(32).toString('base64url');
const local = {
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3100',
  AUTH_EMAIL_AVAILABLE: 'true',
  AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
  PUBLIC_REGISTRATION_ALLOWED: 'true',
  LIMIT_USER: '2',
  SUPABASE_URL: origin,
  SUPABASE_PUBLISHABLE_KEY: publishable,
  SUPABASE_SECRET_KEY: secret,
  AUTH_SUPABASE_ISSUER: origin + '/auth/v1',
  AUTH_SUPABASE_AUDIENCE: 'authenticated',
  AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256',
  AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'ibeseech_environment',
  AUTH_SESSION_KEY_VERSION: 'k2',
  AUTH_SESSION_DIGEST_KEY: bytes(),
  AUTH_SESSION_CUSTODY_KEY: bytes(),
  AUTH_REGISTRATION_BINDING_KEY: bytes(),
};
const disabled = {
  email: false,
  google: false,
  facebook: false,
  phone: false,
  publicRegistrationAvailable: false,
};
const noNetwork = () => assert.fail('No provider transport is permitted.');
const signal = new globalThis.AbortController().signal;
const response = (body, status = 200) =>
  globalThis.Response.json(body, { status });
const adapterSettings = {
  origin,
  publishableKey: publishable,
  secretKey: secret,
  allowLoopback: false,
};

test('staff member contact transport reads only the bound, confirmed provider email', async () => {
  const subject = randomUUID();
  const user = {
    id: subject,
    is_anonymous: false,
    email: 'member@example.invalid',
    email_confirmed_at: '2025-01-02T03:04:05.000Z',
    user_metadata: { private: 'must not escape' },
  };
  let userResponse = user;
  let calls = 0;
  const transport = new HttpSupabaseTransport(
    adapterSettings,
    async (url, init) => {
      calls++;
      assert.equal(url.href, origin + '/auth/v1/admin/users/' + subject);
      assert.equal(init.method, 'GET');
      assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.headers.get('apikey'), secret);
      assert.equal(init.headers.get('authorization'), null);
      return response(userResponse);
    },
  );
  assert.equal(
    await transport.readVerifiedEmail('invalid-subject', signal),
    null,
  );
  assert.equal(calls, 0);
  assert.equal(await transport.readVerifiedEmail(subject, signal), user.email);
  userResponse = { ...user, id: randomUUID() };
  assert.equal(await transport.readVerifiedEmail(subject, signal), null);
  userResponse = { ...user, email_confirmed_at: null };
  assert.equal(await transport.readVerifiedEmail(subject, signal), null);
});

test(
  'registration emits only safe failure stages without changing the neutral HTTP receipt',
  { timeout: 10_000 },
  async (t) => {
    const configuration = readApiConfiguration(local);
    const password = 'Synthetic-password!5';
    const providerDetail = 'private-provider-error-sentinel';
    const scenarios = [
      'connection',
      'provider-http',
      'provision-timeout',
      'grant-timeout',
      'duplicate',
    ];
    const operations = new Map();
    const calls = [];
    const dispositions = [];
    const reconciled = Promise.withResolvers();
    const records = [];
    const logger = new BackendLogger(configuration, (line) => {
      records.push(line);
    });
    const client = {
      async $queryRaw(sql, ...values) {
        if (sql[0].includes('auth_claim_credential_attempt'))
          return [{ retry: 0 }];
        if (sql[0].includes('reserve_registration'))
          return [{ outcome: 'reserved' }];
        assert.ok(sql[0].includes('finish_registration'));
        dispositions.push(values[6]);
        if (dispositions.length === scenarios.length) reconciled.resolve();
        return [{ outcome: 'received' }];
      },
    };
    t.mock.method(globalThis, 'fetch', async (url, init) => {
      const body = JSON.parse(init.body);
      const category = operations.get(body.email);
      assert.ok(category);
      calls.push([category, url.pathname]);
      if (url.pathname.endsWith('/admin/users')) {
        if (category === 'connection') throw new Error(providerDetail);
        if (category === 'provider-http')
          return response({ error_code: providerDetail }, 403);
        if (category === 'duplicate')
          return response({ error_code: 'email_exists' }, 422);
        if (category === 'provision-timeout') {
          await wait(10_000, undefined, { signal: init.signal });
          assert.fail('The provider provisioning call should time out.');
        }
        return response({
          id: randomUUID(),
          email: body.email,
          is_anonymous: false,
          app_metadata: body.app_metadata,
        });
      }
      assert.equal(url.pathname, '/auth/v1/token');
      assert.equal(category, 'grant-timeout');
      await wait(10_000, undefined, { signal: init.signal });
      assert.fail('The provider grant should time out.');
    });
    const privateValues = [
      password,
      providerDetail,
      origin,
      secret,
      publishable,
    ];
    const replies = await Promise.all(
      scenarios.map(async (category, index) => {
        const app = await createApiApplication(
          configuration,
          async () => ({ client, close: async () => {} }),
          logger,
          undefined,
          local,
        );
        t.after(() => app.close());
        const http = app.getHttpAdapter().getInstance();
        const email = `synthetic-${index}@example.invalid`;
        const operationId = randomUUID();
        operations.set(email, category);
        privateValues.push(email, operationId);
        return http.inject({
          url: '/auth/register',
          method: 'POST',
          payload: {
            operationId,
            email,
            password,
            confirmation: password,
            language: 'en',
            evidence: [
              {
                referenceId: randomUUID(),
                digest: 'a'.repeat(64),
                kind: 'ACCEPTANCE',
              },
            ],
          },
        });
      }),
    );
    for (const reply of replies) {
      assert.equal(reply.statusCode, 202);
      assert.deepEqual(reply.json(), {
        messageKey: 'auth.registration_received',
      });
    }
    // The receipt can return before a slow provider call finishes reconciling.
    await reconciled.promise;
    assert.deepEqual(
      calls.filter(([category]) => category === 'provision-timeout'),
      [['provision-timeout', '/auth/v1/admin/users']],
    );
    assert.deepEqual(dispositions.sort(), [
      'duplicate',
      'reconcile',
      'reconcile',
      'reconcile',
      'reconcile',
    ]);
    const failures = records
      .map((line) => JSON.parse(line))
      .filter(({ event }) => event === 'auth.registration.failed');
    assert.deepEqual(
      failures.map(({ stage, category }) => [stage, category]).sort(),
      [
        ['provider-password-grant', 'timeout'],
        ['provider-provisioning', 'connection'],
        ['provider-provisioning', 'provider-http'],
        ['provider-provisioning', 'timeout'],
      ],
    );
    for (const failure of failures) {
      assert.deepEqual(Object.keys(failure).sort(), [
        'application',
        'category',
        'elapsedMs',
        'environment',
        'event',
        'level',
        'module',
        'stage',
        'timestamp',
      ]);
      assert.equal(failure.level, 'warn');
      assert.ok(
        Number.isSafeInteger(failure.elapsedMs) && failure.elapsedMs >= 0,
      );
      if (failure.category === 'timeout') assert.ok(failure.elapsedMs >= 4990);
    }
    for (const value of privateValues)
      assert.ok(records.every((line) => !line.includes(value)));
  },
);

test('validated key inputs stay private, reject missing, malformed, overlapping and ambiguous material', () => {
  assert.ok(
    runtimeAuthenticationVariables.includes(
      'AUTH_DEVELOPMENT_SHARED_RATE_LIMIT',
    ),
  );
  const valid = parseServerConfiguration(local);
  assert.equal(valid.status, 'ready');
  assert.equal(valid.readAuthenticationKeyring().status, 'configured');
  assert.equal(valid.readSupabaseTokenPolicy().status, 'configured');
  assert.ok(!JSON.stringify(valid).includes(local.AUTH_SESSION_CUSTODY_KEY));
  const canonical = 'a'.repeat(42);
  for (const overrides of [
    { AUTH_SESSION_DIGEST_KEY: undefined },
    { AUTH_SESSION_DIGEST_KEY: canonical + 'F' },
    { AUTH_SESSION_DIGEST_KEY: 'A'.repeat(43) },
    { AUTH_SESSION_CUSTODY_KEY: local.AUTH_SESSION_DIGEST_KEY },
    { AUTH_SESSION_PREVIOUS_KEYS: '[invalid' },
    {
      AUTH_SESSION_PREVIOUS_KEYS: JSON.stringify([
        { version: 'k2', digestKey: bytes(), custodyKey: bytes() },
      ]),
    },
    { AUTH_REGISTRATION_BINDING_KEY: local.AUTH_SESSION_CUSTODY_KEY },
  ]) {
    const cfg = parseServerConfiguration({ ...local, ...overrides });
    assert.equal(cfg.status, 'ready');
    assert.equal(cfg.readAuthenticationKeyring().status, 'unavailable');
  }
  for (const overrides of [
    { AUTH_SUPABASE_AUDIENCE: undefined },
    { AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256,ES256' },
    { AUTH_SUPABASE_SIGNING_ALGORITHMS: 'HS256' },
    { AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'email' },
  ])
    assert.equal(
      parseServerConfiguration({
        ...local,
        ...overrides,
      }).readSupabaseTokenPolicy().status,
      'unavailable',
    );
});

test('explicit prior keys decrypt and verify old custody without making them active or crossing environments', () => {
  const previous = { version: 'k1', digestKey: bytes(), custodyKey: bytes() };
  const cfg = parseServerConfiguration({
    ...local,
    AUTH_SESSION_PREVIOUS_KEYS: JSON.stringify([previous]),
  }).readAuthenticationKeyring();
  assert.equal(cfg.status, 'configured');
  const key = (value) => Buffer.from(value, 'base64url');
  const active = cfg.value.active;
  const old = new SessionCredentials(
    key(previous.digestKey),
    key(previous.custodyKey),
    { version: 'k1' },
  );
  const previousBytes = {
    version: 'k1',
    digestKey: key(previous.digestKey),
    custodyKey: key(previous.custodyKey),
  };
  const fresh = new SessionCredentials(
    key(active.digestKey),
    key(active.custodyKey),
    { version: active.version, previous: [previousBytes] },
  );
  const other = new SessionCredentials(
    key(active.digestKey),
    key(active.custodyKey),
    {
      environment: 'development',
      version: active.version,
      previous: [previousBytes],
    },
  );
  const id = randomUUID();
  const issued = old.create(id, 'refresh');
  const custody = {
    accessToken: 'synthetic-access',
    refreshToken: 'synthetic-refresh',
  };
  const envelope = old.seal(id, custody);
  assert.equal(fresh.matches(issued.token, issued.digest, 'refresh'), true);
  assert.equal(other.matches(issued.token, issued.digest, 'refresh'), false);
  assert.deepEqual(fresh.open(id, envelope), custody);
  assert.throws(() => other.open(id, envelope));
  assert.match(fresh.create(id, 'refresh').digest, /^k2\./);
});

test('normal Render runtime is healthy and disabled without verified proxy configuration', async (t) => {
  const hosted = {
    ...local,
    APP_ENV: 'development',
    RENDER: 'true',
    HOSTED_LISTENER_ENABLED: 'true',
    PORT: '10000',
  };
  const network = t.mock.method(globalThis, 'fetch', noNetwork);
  let connections = 0;
  let databaseCalls = 0;
  const open = async () => {
    connections++;
    return {
      client: {
        $queryRaw: async () => {
          databaseCalls++;
          return [{ ready: 1 }];
        },
      },
      close: async () => {},
    };
  };
  const app = await createApiApplication(
    readApiConfiguration(hosted),
    open,
    undefined,
    undefined,
    hosted,
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  for (const path of ['/health', '/health/live', '/health/ready'])
    assert.equal((await http.inject(path)).statusCode, 200);
  const baseline = databaseCalls;
  const availability = await http.inject({
    url: '/auth/availability',
    headers: { 'x-forwarded-for': '198.51.100.7' },
  });
  assert.equal(availability.statusCode, 200);
  assert.equal(availability.headers['cache-control'], 'no-store');
  assert.deepEqual(availability.json(), disabled);
  for (const name of [
    'password',
    'register',
    'session/restore',
    'session/refresh',
    'session/sign-out',
    'session/sign-out-all',
  ]) {
    const rejected = await http.inject({
      method: 'POST',
      url: '/auth/' + name,
    });
    assert.equal(rejected.statusCode, 404);
    assert.equal(rejected.json().code, 'RESOURCE_NOT_FOUND');
  }
  for (const name of ['session', 'legal-requirements'])
    assert.equal((await http.inject('/auth/' + name)).statusCode, 404);
  for (let index = 1; index < 60; index++) {
    const visible = await http.inject({
      url: '/auth/availability',
      headers: { 'x-forwarded-for': '198.51.100.' + index },
    });
    assert.equal(visible.statusCode, 200);
  }
  const limited = await http.inject({
    url: '/auth/availability',
    headers: { 'x-forwarded-for': '203.0.113.8' },
  });
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.json().code, 'RATE_LIMIT_EXCEEDED');
  assert.equal((await http.inject('/health/ready')).statusCode, 200);
  assert.equal(connections, 1);
  assert.equal(databaseCalls, baseline);
  assert.equal(network.mock.callCount(), 0);
  assert.equal(
    createRuntimeAuthentication(
      readApiConfiguration(hosted),
      hosted,
      noNetwork,
      noNetwork,
    ).policy.password,
    false,
  );
  for (const input of [
    { ...local, APP_ENV: 'production' },
    { ...local, AUTH_SESSION_KEY_VERSION: undefined },
    { ...local, AUTH_SUPABASE_ISSUER: 'https://wrong.supabase.co/auth/v1' },
    { ...local, AUTH_SUPABASE_AUDIENCE: undefined },
    { ...hosted, AUTH_TRUSTED_PROXY_CIDRS: '0.0.0.0/0' },
    {
      ...hosted,
      AUTH_TRUSTED_PROXY_CIDRS: '192.0.2.5/32',
      AUTH_EMAIL_AVAILABLE: 'false',
    },
    {
      ...hosted,
      AUTH_TRUSTED_PROXY_CIDRS: '192.0.2.5/32',
      AUTH_SUPABASE_SIGNING_ALGORITHMS: 'RS256',
    },
  ])
    assert.equal(
      createRuntimeAuthentication(
        readApiConfiguration(input),
        input,
        noNetwork,
        noNetwork,
      ).policy.password,
      false,
    );
  const isolated = createRuntimeAuthentication(
    readApiConfiguration(local),
    local,
    noNetwork,
    noNetwork,
  );
  assert.equal(isolated.policy.password, true);
});

test('hosted auth requires a trusted peer and one valid edge address', async (t) => {
  const hosted = {
    ...local,
    APP_ENV: 'development',
    RENDER: 'true',
    HOSTED_LISTENER_ENABLED: 'true',
    AUTH_TRUSTED_PROXY_CIDRS: '192.0.2.5/32,2001:db8::5/128',
    PUBLIC_REGISTRATION_ALLOWED: 'false',
  };
  const network = t.mock.method(globalThis, 'fetch', noNetwork);
  const app = await createApiApplication(
    readApiConfiguration(hosted),
    async () => ({ client: {}, close: async () => {} }),
    undefined,
    undefined,
    hosted,
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  const edge = { 'cf-connecting-ip': '198.51.100.9' };
  for (const [remoteAddress, headers] of [
    ['192.0.2.6', edge],
    ['192.0.2.5', { 'x-forwarded-for': '198.51.100.9' }],
    ['192.0.2.5', { 'cf-connecting-ip': '198.51.100.9, 198.51.100.10' }],
    ['192.0.2.5', { 'cf-connecting-ip': ['198.51.100.9', '198.51.100.10'] }],
  ]) {
    assert.deepEqual(
      (
        await http.inject({
          url: '/auth/availability',
          remoteAddress,
          headers,
        })
      ).json(),
      disabled,
    );
    assert.equal(
      (
        await http.inject({
          url: '/auth/password',
          method: 'POST',
          remoteAddress,
          headers,
          payload: { email: 'fixture@example.invalid', password: 'fixture' },
        })
      ).statusCode,
      404,
    );
  }
  for (const remoteAddress of [
    '192.0.2.5',
    '::ffff:192.0.2.5',
    '2001:db8::5',
  ]) {
    assert.equal(
      (
        await http.inject({
          url: '/auth/availability',
          remoteAddress,
          headers: edge,
        })
      ).json().email,
      true,
    );
  }
  assert.equal(network.mock.callCount(), 0);
});

test('auth budgets isolate clients, verified identities and operations and renew after the window', () => {
  let now = 0;
  const limits = new AuthRequestLimits(randomBytes(32), () => now);
  for (let i = 0; i < 5; i++) {
    limits.consume('password', 'client', 'client-a');
    limits.consume('password', 'identity', 'identity-a');
  }
  for (const [dimension, value] of [
    ['client', 'client-a'],
    ['identity', 'identity-a'],
  ])
    assert.throws(() => limits.consume('password', dimension, value), {
      code: 'RATE_LIMIT_EXCEEDED',
    });
  limits.consume('password', 'client', 'client-b');
  limits.consume('password', 'identity', 'identity-b');
  limits.consume('signout', 'identity', 'identity-a');
  now = 60_000;
  limits.consume('password', 'client', 'client-a');
});

test('Render Free edge mode is explicit, scoped and fails closed on ambiguous input', async (t) => {
  const hosted = {
    ...local,
    APP_ENV: 'development',
    RENDER: 'true',
    RENDER_SERVICE_TYPE: 'web',
    RENDER_EXTERNAL_HOSTNAME: 'ibeseech-api-dev.onrender.com',
    HOSTED_LISTENER_ENABLED: 'true',
    AUTH_TRUSTED_INGRESS: 'render-free-edge',
    PUBLIC_REGISTRATION_ALLOWED: 'false',
  };
  const loaded = loadApiEnvironment(hosted);
  assert.equal(loaded.RENDER_SERVICE_TYPE, 'web');
  assert.equal(
    loaded.RENDER_EXTERNAL_HOSTNAME,
    'ibeseech-api-dev.onrender.com',
  );
  for (const patch of [
    { AUTH_TRUSTED_INGRESS: undefined },
    { AUTH_TRUSTED_INGRESS: 'arbitrary' },
    { AUTH_TRUSTED_PROXY_CIDRS: '192.0.2.5/32' },
    { AUTH_TRUSTED_PROXY_CIDRS: '0.0.0.0/0' },
    { RENDER_SERVICE_TYPE: 'pserv' },
    { RENDER_EXTERNAL_HOSTNAME: 'preview.onrender.com' },
  ]) {
    const input = { ...hosted, ...patch };
    assert.equal(
      createRuntimeAuthentication(
        readApiConfiguration(input),
        input,
        noNetwork,
        noNetwork,
      ).policy.password,
      false,
    );
  }
  const network = t.mock.method(globalThis, 'fetch', noNetwork);
  const app = await createApiApplication(
    readApiConfiguration(hosted),
    async () => ({ client: {}, close: async () => {} }),
    undefined,
    undefined,
    hosted,
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  for (const host of [
    'api-dev.ibeseech.com',
    'ibeseech-api-dev.onrender.com',
  ]) {
    const response = await http.inject({
      url: '/auth/availability',
      headers: {
        host,
        'cf-connecting-ip': '198.51.100.9',
        'x-forwarded-for': '203.0.113.8',
      },
    });
    assert.equal(response.json().email, true);
  }
  for (const headers of [
    { host: 'unknown.example.invalid', 'cf-connecting-ip': '198.51.100.9' },
    { host: 'api-dev.ibeseech.com', 'x-forwarded-for': '198.51.100.9' },
    {
      host: 'api-dev.ibeseech.com',
      'cf-connecting-ip': ['198.51.100.9', '198.51.100.10'],
    },
    {
      host: 'api-dev.ibeseech.com',
      'cf-connecting-ip': '198.51.100.9, 198.51.100.10',
    },
  ]) {
    assert.deepEqual(
      (await http.inject({ url: '/auth/availability', headers })).json(),
      disabled,
    );
  }
  assert.equal(network.mock.callCount(), 0);
});

test('restricted hosted Development shares endpoint budgets without any client attribution', async (t) => {
  const hosted = {
    ...local,
    APP_ENV: 'development',
    HOSTED_LISTENER_ENABLED: 'true',
    RENDER: 'true',
    RENDER_SERVICE_TYPE: 'web',
    RENDER_EXTERNAL_HOSTNAME: 'ibeseech-api-dev.onrender.com',
    AUTH_DEVELOPMENT_SHARED_RATE_LIMIT: 'true',
    PUBLIC_REGISTRATION_ALLOWED: 'false',
  };
  const runtime = (input) => {
    const loaded = loadApiEnvironment(input);
    return createRuntimeAuthentication(
      readApiConfiguration(loaded),
      loaded,
      noNetwork,
      noNetwork,
    );
  };
  const shared = runtime(hosted);
  assert.equal(shared.policy.password, true);
  assert.equal(shared.sharedDevelopmentBudget, true);
  assert.equal(shared.clientAddress, undefined);
  for (const patch of [
    { AUTH_DEVELOPMENT_SHARED_RATE_LIMIT: 'false' },
    { AUTH_DEVELOPMENT_SHARED_RATE_LIMIT: 'yes' },
    { AUTH_REGISTRATION_BINDING_KEY: undefined },
    { AUTH_TRUSTED_INGRESS: 'render-free-edge' },
    { AUTH_TRUSTED_PROXY_CIDRS: '192.0.2.5/32' },
    { RENDER_SERVICE_TYPE: 'worker' },
    { RENDER_EXTERNAL_HOSTNAME: 'preview.onrender.com' },
    { AUTH_SUPABASE_SIGNING_ALGORITHMS: 'RS256' },
    { AUTH_PHONE_AVAILABLE: 'true' },
    { EMERGENCY_WRITES_OFF: 'true' },
    {
      APP_ENV: 'production',
      HOSTED_LISTENER_ENABLED: 'false',
      RENDER: 'false',
    },
    { APP_ENV: 'local', HOSTED_LISTENER_ENABLED: 'false', RENDER: 'false' },
  ]) {
    assert.equal(runtime({ ...hosted, ...patch }).policy.password, false);
  }
  const fetchSpy = t.mock.method(globalThis, 'fetch', noNetwork);
  const app = await createApiApplication(
    readApiConfiguration(hosted),
    async () => ({ client: {}, close: async () => {} }),
    undefined,
    undefined,
    hosted,
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  const hosts = ['api-dev.ibeseech.com', 'ibeseech-api-dev.onrender.com'];
  for (const host of hosts) {
    const availability = await http.inject({
      url: '/auth/availability',
      headers: { host },
    });
    assert.deepEqual(availability.json(), { ...disabled, email: true });
  }
  assert.deepEqual(
    (
      await http.inject({
        url: '/auth/availability',
        headers: { host: 'unapproved.example' },
      })
    ).json(),
    disabled,
  );
  for (let index = 0; index < 13; index++) {
    const response = await http.inject({
      url: '/auth/email',
      method: 'POST',
      headers: {
        host: hosts[index % 2],
        ...(index === 0
          ? {}
          : {
              'cf-connecting-ip': [`192.0.2.${index + 1}`, '198.51.100.19'],
              'x-forwarded-for': '203.0.113.10',
              forwarded: 'for=203.0.113.11',
            }),
      },
      payload: {
        email:
          index < 7 ? 'same@example.invalid' : `other${index}@example.invalid`,
      },
    });
    if (index === 6 || index === 12) {
      assert.equal(response.statusCode, 429);
      assert.equal(response.json().code, 'RATE_LIMIT_EXCEEDED');
      assert.ok(Number(response.headers['retry-after']) > 0);
    } else {
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().signInAvailable, true);
    }
  }
  assert.equal(fetchSpy.mock.callCount(), 0);
});

test('registration separates provider credentials and tolerates slow provisioning and password calls', async () => {
  const pair = keyPair();
  const reference = randomUUID();
  const subject = randomUUID();
  const token = signedJwt(
    pair,
    fixtureClaims(Date.now(), {
      iss: origin + '/auth/v1',
      sub: subject,
      role: 'authenticated',
      ibeseech_environment: 'local',
    }),
  );
  const calls = [];
  let provisioningSignal;
  const transport = new HttpSupabaseTransport(
    adapterSettings,
    async (url, init) => {
      const headers = new globalThis.Headers(init.headers);
      assert.equal(url.origin, origin);
      assert.equal(init.redirect, 'error');
      assert.equal(init.cache, 'no-store');
      assert.ok(init.signal instanceof globalThis.AbortSignal);
      const body = init.body ? JSON.parse(init.body) : undefined;
      calls.push([url.pathname, url.search, init.method]);
      if (url.pathname.endsWith('/admin/users')) {
        provisioningSignal = init.signal;
        await wait(1350, undefined, { signal: init.signal });
        assert.equal(headers.get('apikey'), secret);
        assert.equal(headers.get('authorization'), null);
        assert.deepEqual(body, {
          email: 'user@example.invalid',
          password: 'synthetic-password',
          email_confirm: true,
          app_metadata: { ibeseech_registration_reference: reference },
        });
        return response(
          {
            id: subject,
            email: 'user@example.invalid',
            is_anonymous: false,
            app_metadata: { ibeseech_registration_reference: reference },
          },
          201,
        );
      }
      assert.equal(headers.get('apikey'), publishable);
      if (url.pathname.endsWith('/logout')) {
        assert.equal(headers.get('authorization'), 'Bearer ' + token);
        return new globalThis.Response(null, { status: 204 });
      }
      assert.equal(headers.get('authorization'), null);
      if (url.pathname.endsWith('/jwks.json'))
        return response({ keys: [pair.jwk] });
      if (calls.length === 2) {
        assert.notEqual(init.signal, provisioningSignal);
        await wait(1350, undefined, { signal: init.signal });
      }
      assert.ok(!Object.hasOwn(body, 'grant_type'));
      return response({
        access_token: token,
        refresh_token: 'synthetic-refresh',
      });
    },
  );
  const adapter = new SupabasePasswordAdapter(
    {
      issuer: origin + '/auth/v1',
      audience: 'authenticated',
      algorithms: ['ES256'],
      environment: 'local',
      environmentClaim: 'ibeseech_environment',
      requiredRole: 'authenticated',
      clockSkewSeconds: 5,
    },
    transport,
  );
  const proof = await adapter.register(
    'user@example.invalid',
    'synthetic-password',
    reference,
  );
  assert.equal(proof.identity.subject, subject);
  const grant = await adapter.password(
    'user@example.invalid',
    'synthetic-password',
    reference,
  );
  assert.equal(
    grant.identity.providerSessionId,
    proof.identity.providerSessionId,
  );
  await adapter.refresh('synthetic-refresh', reference);
  assert.deepEqual(calls, [
    ['/auth/v1/admin/users', '', 'POST'],
    ['/auth/v1/token', '?grant_type=password', 'POST'],
    ['/auth/v1/.well-known/jwks.json', '', 'GET'],
    ['/auth/v1/logout', '?scope=local', 'POST'],
    ['/auth/v1/token', '?grant_type=password', 'POST'],
    ['/auth/v1/token', '?grant_type=refresh_token', 'POST'],
  ]);
});

test('transport bounds failures and never retries uncertain writes', async () => {
  assert.throws(
    () =>
      new HttpSupabaseTransport(
        { ...adapterSettings, origin: 'https://malicious.example.invalid' },
        noNetwork,
      ),
  );
  assert.throws(
    () =>
      new HttpSupabaseTransport(
        { ...adapterSettings, origin: origin + '/extra' },
        noNetwork,
      ),
  );
  let calls = 0;
  const error = new HttpSupabaseTransport(adapterSettings, async () => {
    calls++;
    return response({ error_code: 'email_exists' }, 422);
  });
  assert.deepEqual(
    await error.provisionPassword(
      { email: 'user@example.invalid', password: 'fixture' },
      signal,
      randomUUID(),
    ),
    { outcome: 'duplicate' },
  );
  assert.equal(calls, 1);
  for (const reply of [
    () =>
      new globalThis.Response('oversized'.repeat(5000), {
        headers: { 'content-type': 'application/json' },
      }),
    () => response({ error_code: 'unexpected' }, 502),
    () =>
      new globalThis.Response('not-json', {
        headers: { 'content-type': 'application/json' },
      }),
  ]) {
    const broken = new HttpSupabaseTransport(adapterSettings, async () =>
      reply(),
    );
    await assert.rejects(
      broken.grant(
        { grant_type: 'refresh_token', refresh_token: 'fixture' },
        signal,
      ),
      { category: 'unavailable', grantMayExist: true },
    );
  }
  const aborted = new globalThis.AbortController();
  aborted.abort();
  const pending = new HttpSupabaseTransport(
    adapterSettings,
    async (_url, init) => init.signal.throwIfAborted(),
  );
  await assert.rejects(
    pending.grant(
      { grant_type: 'refresh_token', refresh_token: 'fixture' },
      aborted.signal,
    ),
    { category: 'timeout', grantMayExist: true },
  );
  const denied = new HttpSupabaseTransport(adapterSettings, async () =>
    response({ error_code: 'invalid_credentials' }, 400),
  );
  await assert.rejects(
    denied.grant(
      {
        grant_type: 'password',
        email: 'user@example.invalid',
        password: 'fixture',
      },
      signal,
    ),
    { category: 'denied', grantMayExist: false },
  );
});

test('enabled HTTP authentication requires a protected credential claim before invoking a provider', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', noNetwork);
  const claims = [];
  let deny = true;
  const client = {
    async $queryRaw(parts, environment, action, digest, commitment) {
      assert.match(parts.join(''), /ibeseech[.]auth_claim_credential_attempt/);
      assert.equal(environment, 'local');
      assert.match(action, /^(register|password)$/);
      assert.match(digest, /^[a-f0-9]{64}$/);
      assert.match(commitment, /^[a-f0-9]{64}$/);
      claims.push([action, digest, commitment]);
      if (!deny) throw new Error('synthetic private database failure');
      return [{ retry: 21 }];
    },
  };
  const app = await createApiApplication(
    readApiConfiguration(local),
    async () => ({ client, close: async () => {} }),
    undefined,
    undefined,
    local,
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  const credential = {
    email: 'fixture@example.invalid',
    password: 'Synthetic!123',
  };
  for (const [url, payload] of [
    ['/auth/password', credential],
    [
      '/auth/register',
      {
        ...credential,
        confirmation: credential.password,
        operationId: randomUUID(),
        language: 'en',
        evidence: [
          {
            digest: 'a'.repeat(64),
            referenceId: randomUUID(),
            kind: 'ACCEPTANCE',
          },
        ],
      },
    ],
  ]) {
    const result = await http.inject({ url, method: 'POST', payload });
    assert.equal(result.statusCode, 429);
    assert.equal(result.json().code, 'RATE_LIMIT_EXCEEDED');
    assert.equal(result.headers['retry-after'], '21');
  }
  const rotated = {
    ...local,
    AUTH_SESSION_KEY_VERSION: 'k3',
    AUTH_SESSION_DIGEST_KEY: bytes(),
    AUTH_SESSION_CUSTODY_KEY: bytes(),
    AUTH_SESSION_PREVIOUS_KEYS: JSON.stringify([
      {
        version: local.AUTH_SESSION_KEY_VERSION,
        digestKey: local.AUTH_SESSION_DIGEST_KEY,
        custodyKey: local.AUTH_SESSION_CUSTODY_KEY,
      },
    ]),
  };
  const updated = await createApiApplication(
    readApiConfiguration(rotated),
    async () => ({ client, close: async () => {} }),
    undefined,
    undefined,
    rotated,
  );
  t.after(() => updated.close());
  const rotation = await updated.getHttpAdapter().getInstance().inject({
    url: '/auth/password',
    method: 'POST',
    payload: credential,
  });
  assert.equal(rotation.statusCode, 429);
  assert.deepEqual(claims[2], claims[0]);
  assert.notEqual(claims[1][1], claims[0][1]);

  deny = false;
  const unavailable = await http.inject({
    url: '/auth/password',
    method: 'POST',
    payload: credential,
  });
  assert.equal(unavailable.statusCode, 503);
  assert.doesNotMatch(unavailable.body, /synthetic private/);
  assert.equal(claims.length, 4);
  assert.equal(network.mock.callCount(), 0);
});
