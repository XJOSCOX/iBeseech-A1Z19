import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { createApiApplication } from '../dist/bootstrap.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import {
  localPasswordAvailable,
  passwordCreationIssues,
} from '../dist/auth/auth-policy.js';
import { LocalProviderTokenVerifier } from '../dist/auth/provider-token-verifier.js';
import { SessionCredentials } from '../dist/auth/session-credentials.js';
import {
  baseConfig,
  createPasswordFixture,
  existingPassword,
  fixtureClaims,
  fixtureConfig,
  keyPair,
  passwordFixturePort,
  secondEmail,
  signedJwt,
  testerEmail,
  tokenPolicy,
  unknownEmail,
} from './fixtures/password-fixture.mjs';

const DAY = 86_400_000;
const openTestDatabase = async () => ({ client: {}, async close() {} });
const code = (expected) => ({ code: expected });
const decision = (category) => ({ category });

async function client(
  t,
  sessions,
  input = fixtureConfig,
  settings = {},
  apiInput = baseConfig,
) {
  const logs = [];
  const config = readApiConfiguration(apiInput);
  const app = await createApiApplication(
    config,
    openTestDatabase,
    new BackendLogger(config, (line) => logs.push(line)),
    sessions
      ? { configuration: input, sessions, presentation: settings }
      : undefined,
  );
  t.after(() => app.close());
  return { http: app.getHttpAdapter().getInstance(), logs };
}

test('availability and account-concealing email entry are fail closed', async (t) => {
  assert.equal(localPasswordAvailable(fixtureConfig), true);
  for (const values of [
    baseConfig,
    { ...fixtureConfig, AUTH_EMAIL_AVAILABLE: 'false' },
    { ...fixtureConfig, AUTH_PASSWORD_SIGNIN_AVAILABLE: 'TRUE' },
    { ...fixtureConfig, APP_ENV: 'production' },
    { ...fixtureConfig, APP_ENV: 'unknown' },
    { ...fixtureConfig, AUTH_OTP_SIGNIN_AVAILABLE: 'true' },
    { ...fixtureConfig, AUTH_GOOGLE_AVAILABLE: 'true' },
    { ...fixtureConfig, AUTH_PHONE_AVAILABLE: 'true' },
    { ...fixtureConfig, PUBLIC_REGISTRATION_ALLOWED: 'true' },
    { ...fixtureConfig, EMERGENCY_WRITES_OFF: 'invalid' },
    { ...fixtureConfig, SUPABASE_URL: 'invalid' },
  ])
    assert.equal(localPasswordAvailable(values), false);

  const unbound = await client(t);
  assert.equal(
    (await unbound.http.inject('/auth/availability')).statusCode,
    404,
  );
  const production = await client(
    t,
    {},
    fixtureConfig,
    {},
    { ...baseConfig, APP_ENV: 'production' },
  );
  assert.equal(
    (await production.http.inject('/auth/availability')).statusCode,
    404,
  );
  const disabled = await client(t, {}, baseConfig, {
    email: 'enabled',
    google: 'hidden',
  });
  const availability = await disabled.http.inject('/auth/availability');
  assert.equal(availability.statusCode, 200);
  assert.equal(availability.headers['cache-control'], 'no-store');
  assert.deepEqual(availability.json(), {
    email: { available: false, presentation: 'disabled' },
    facebook: { available: false, presentation: 'disabled' },
    google: { available: false, presentation: 'hidden' },
    phone: { available: false, presentation: 'disabled' },
    publicRegistrationAvailable: false,
  });
  for (const email of [testerEmail, unknownEmail]) {
    const result = await disabled.http.inject({
      method: 'POST',
      url: '/auth/email',
      payload: { email },
    });
    assert.deepEqual(result.json(), {
      next: 'unavailable',
      messageKey: 'auth.registration_unavailable',
    });
  }
  assert.equal(
    (
      await disabled.http.inject({
        method: 'POST',
        url: '/auth/password',
        payload: { email: testerEmail, password: existingPassword },
      })
    ).statusCode,
    404,
  );
  const active = await client(t, {}, fixtureConfig, {
    email: 'hidden',
    facebook: 'enabled',
  });
  assert.deepEqual(
    (await active.http.inject('/auth/availability')).json().email,
    { available: true, presentation: 'hidden' },
  );
  assert.deepEqual(
    (await active.http.inject('/auth/availability')).json().facebook,
    { available: false, presentation: 'disabled' },
  );
  for (const email of [testerEmail, unknownEmail]) {
    assert.deepEqual(
      (
        await active.http.inject({
          method: 'POST',
          url: '/auth/email',
          payload: { email },
        })
      ).json(),
      { next: 'password', messageKey: 'auth.continue_with_password' },
    );
  }
  for (const path of ['register', 'otp', 'google', 'facebook', 'phone']) {
    assert.equal(
      (await active.http.inject({ method: 'POST', url: `/auth/${path}` }))
        .statusCode,
      404,
    );
  }
  const query = await active.http.inject(
    '/auth/availability?probe=credential-sentinel',
  );
  assert.equal(query.statusCode, 400);
  assert(!active.logs.join('\n').includes('credential-sentinel'));
  for (let index = 0; index < 18; index++) {
    assert.equal(
      (
        await active.http.inject({
          method: 'POST',
          url: '/auth/email',
          payload: { email: testerEmail },
          headers: { 'x-forwarded-for': `192.0.2.${index + 1}` },
        })
      ).statusCode,
      200,
    );
  }
  assert.equal(
    (
      await active.http.inject({
        method: 'POST',
        url: '/auth/email',
        payload: { email: testerEmail },
        headers: { 'x-forwarded-for': '198.51.100.1' },
      })
    ).statusCode,
    429,
  );
});

test('creation policy validates composition and UTF-8 bytes without changing existing passwords', () => {
  const long = 'Aa1!' + 'a'.repeat(60);
  assert.deepEqual(passwordCreationIssues(long, long), []);
  assert.deepEqual(passwordCreationIssues('Aa1!éééé', 'Aa1!éééé'), []);
  assert(
    passwordCreationIssues('Aa1!' + 'é'.repeat(35), 'different').includes(
      'provider_byte_limit',
    ),
  );
  assert.deepEqual(passwordCreationIssues('abcdefgh', 'abcdefgh'), [
    'uppercase_required',
    'number_required',
    'symbol_required',
  ]);
  assert(
    passwordCreationIssues('Aa1!xxxx', 'Aa1!xxx ').includes(
      'confirmation_mismatch',
    ),
  );
  assert.throws(
    () => new SessionCredentials(Buffer.alloc(32), randomBytes(32)),
  );
  const same = randomBytes(32);
  assert.throws(() => new SessionCredentials(same, same));
});

test('token verifier pins signing policy and validates claims before returning identity', async () => {
  let now = Date.now();
  const key = keyPair();
  let keys = [key.jwk];
  let fetches = 0;
  const verifier = new LocalProviderTokenVerifier(
    tokenPolicy,
    async () => {
      fetches++;
      return { keys };
    },
    () => now,
  );
  const claims = fixtureClaims(now);
  assert.equal(
    (await verifier.verify(signedJwt(key, claims))).subject,
    claims.sub,
  );
  for (const changed of [
    { iss: 'https://wrong.example.invalid' },
    { aud: 'other' },
    { exp: Math.floor(now / 1000) },
    { nbf: Math.floor(now / 1000) + 7 },
    { fixture_environment: 'production' },
    { is_anonymous: true },
    { sub: '' },
    { session_id: undefined },
    { session_id: 'unverified' },
    { amr: undefined },
    { amr: [{ method: 'oauth' }] },
  ])
    await assert.rejects(
      verifier.verify(signedJwt(key, { ...claims, ...changed })),
      decision('denied'),
    );
  for (const extra of [
    { alg: 'none' },
    { alg: 'HS256' },
    { alg: 'RS256' },
    { jku: 'https://wrong.example.invalid' },
  ]) {
    await assert.rejects(
      verifier.verify(signedJwt(key, claims, extra)),
      decision('denied'),
    );
  }
  await assert.rejects(
    verifier.verify(signedJwt(keyPair('key-a'), claims)),
    decision('denied'),
  );
  await assert.rejects(
    verifier.verify(
      signedJwt(key, claims).split('.').slice(0, 2).join('.') + '.',
    ),
    decision('denied'),
  );
  const rotated = keyPair('key-b', 'RS256');
  keys = [rotated.jwk];
  await assert.rejects(
    verifier.verify(signedJwt(rotated, claims)),
    decision('denied'),
  );
  assert.equal(fetches, 1);
  now += 3000;
  const results = await Promise.all([
    verifier.verify(signedJwt(rotated, claims)),
    verifier.verify(signedJwt(rotated, claims)),
  ]);
  assert.equal(results[0].providerSessionId, claims.session_id);
  assert.equal(fetches, 2);
  await assert.rejects(
    verifier.verify(signedJwt(key, claims)),
    decision('denied'),
  );
});

test(
  'restricted password backend on disposable PostgreSQL',
  { skip: !passwordFixturePort },
  async (t) => {
    const fixture = await createPasswordFixture(t);
    const { admin, accounts, provider, now } = fixture;
    const first = fixture.makeService();
    const second = fixture.makeService();
    const signIn = (email = testerEmail) =>
      first.signIn(email, existingPassword);
    const activeClient = await client(t, first);
    const { http } = activeClient;
    const send = (path, payload, token, method = 'POST') =>
      http.inject({
        method,
        url: `/auth/${path}`,
        ...(payload ? { payload } : {}),
        ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
      });

    await t.test(
      'authorized existing password HTTP sign-in, restore and opaque credential custody',
      async () => {
        const answer = await send('password', {
          email: testerEmail,
          password: existingPassword,
        });
        assert.equal(answer.statusCode, 200);
        const credentials = answer.json();
        assert.equal(Date.parse(credentials.accessExpiresAt) - now(), 900_000);
        assert.equal(
          Date.parse(credentials.sessionExpiresAt) - now(),
          30 * DAY,
        );
        const status = await send(
          'session',
          undefined,
          credentials.accessToken,
          'GET',
        );
        assert.equal(status.statusCode, 200);
        assert.equal(status.json().accountId, accounts[testerEmail]);
        assert.equal(
          (await send('session/restore', undefined, credentials.accessToken))
            .statusCode,
          200,
        );
        const {
          rows: [stored],
        } = await admin.query(
          'SELECT record FROM password_fixture.sessions WHERE id=$1',
          [credentials.sessionId],
        );
        assert(!JSON.stringify(stored).includes(credentials.accessToken));
        assert(!JSON.stringify(stored).includes(credentials.refreshToken));
        assert.equal(typeof stored.record.sealedProvider, 'string');
        assert(!activeClient.logs.join('\n').includes(existingPassword));
        assert(!activeClient.logs.join('\n').includes(credentials.accessToken));
        assert.equal(answer.headers['cache-control'], 'no-store');
      },
    );

    await t.test(
      'unknown, bad password and provider-authenticated third tester receive equivalent denial',
      async () => {
        const requests = [
          { email: 'absent@example.invalid', password: existingPassword },
          { email: testerEmail, password: 'invalid' },
          { email: unknownEmail, password: existingPassword },
        ];
        const results = [];
        for (const payload of requests) {
          const result = await send('password', payload);
          assert.equal(result.statusCode, 401);
          const { requestId, ...publicBody } = result.json();
          assert.equal(typeof requestId, 'string');
          results.push(publicBody);
        }
        assert.deepEqual(results[0], results[1]);
        assert.deepEqual(results[1], results[2]);
        const census = await admin.query(
          'SELECT count(*)::int AS total FROM ibeseech.accounts',
        );
        assert.equal(census.rows[0].total, 2);
        const notes = await admin.query(
          'SELECT reason FROM password_fixture.audit',
        );
        assert(
          notes.rows.some(
            ({ reason }) => reason === 'application-rejected-grant',
          ),
        );
      },
    );

    await t.test(
      'a current receipt and eligible unrestricted account are checked on every request',
      async () => {
        const session = await signIn();
        fixture.setRequired([randomUUID()]);
        await assert.rejects(
          first.status(session.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        await assert.rejects(signIn(), code('AUTHENTICATION_REQUIRED'));
        fixture.setRequired([fixture.validPolicy]);
        for (const lifecycle of ['SUSPENDED', 'BANNED']) {
          await admin.query(
            'UPDATE ibeseech.accounts SET lifecycle=$1 WHERE id=$2',
            [lifecycle, accounts[testerEmail]],
          );
          await assert.rejects(
            first.status(session.accessToken),
            code('AUTHENTICATION_REQUIRED'),
          );
        }
        await admin.query(
          "UPDATE ibeseech.accounts SET lifecycle='ACTIVE',eligible=false WHERE id=$1",
          [accounts[testerEmail]],
        );
        await assert.rejects(
          first.status(session.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        await admin.query(
          'UPDATE ibeseech.accounts SET eligible=true WHERE id=$1',
          [accounts[testerEmail]],
        );
        await admin.query(
          "INSERT INTO ibeseech.account_restrictions (account_id,scope,starts_at) VALUES ($1,'fixture',$2)",
          [accounts[testerEmail], new Date(now())],
        );
        await assert.rejects(
          first.status(session.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        await admin.query(
          'DELETE FROM ibeseech.account_restrictions WHERE account_id=$1',
          [accounts[testerEmail]],
        );
        assert.equal(
          (await first.status(session.accessToken)).accountId,
          accounts[testerEmail],
        );
      },
    );

    await t.test(
      'durable cross-instance refresh reservation rejects concurrency and stale credentials',
      async () => {
        const session = await signIn();
        const entered = Promise.withResolvers();
        const release = Promise.withResolvers();
        provider.controls.beforeRefresh = async () => {
          entered.resolve();
          await release.promise;
        };
        const originalCalls = provider.controls.refreshCalls;
        const running = first.refresh(session.refreshToken);
        await entered.promise;
        try {
          await assert.rejects(
            second.refresh(session.refreshToken),
            code('TRANSACTION_CONFLICT'),
          );
        } finally {
          release.resolve();
          delete provider.controls.beforeRefresh;
        }
        const rotated = await running;
        assert.equal(provider.controls.refreshCalls - originalCalls, 1);
        assert.equal(rotated.sessionId, session.sessionId);
        assert.notEqual(rotated.refreshToken, session.refreshToken);
        await assert.rejects(
          second.refresh(session.refreshToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        await assert.rejects(
          second.status(session.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        assert.equal(
          (await second.status(rotated.accessToken)).state,
          'active',
        );
      },
    );

    await t.test(
      'binding change, unrotated refresh and timeout revoke locally and never retry provider refresh',
      async () => {
        const unbound = await signIn();
        provider.controls.refreshClaims = { session_id: randomUUID() };
        await assert.rejects(
          first.refresh(unbound.refreshToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        delete provider.controls.refreshClaims;
        await assert.rejects(
          first.status(unbound.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        const reused = await signIn();
        provider.controls.nonRotating = true;
        await assert.rejects(
          first.refresh(reused.refreshToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        delete provider.controls.nonRotating;
        const timeout = await signIn();
        const gate = Promise.withResolvers();
        provider.controls.beforeRefresh = () => gate.promise;
        const calls = provider.controls.refreshCalls;
        try {
          await assert.rejects(
            fixture.makeService(40).refresh(timeout.refreshToken),
            decision('timeout'),
          );
          await assert.rejects(
            second.refresh(timeout.refreshToken),
            code('AUTHENTICATION_REQUIRED'),
          );
          assert.equal(provider.controls.refreshCalls - calls, 1);
        } finally {
          gate.resolve();
          delete provider.controls.beforeRefresh;
        }
      },
    );

    await t.test(
      'provider outage and database failure deny access and keep safe reconciliation references',
      async () => {
        provider.controls.beforePassword = () => {
          throw new Error('fixture-private-provider-error');
        };
        const outage = await send('password', {
          email: testerEmail,
          password: existingPassword,
        });
        delete provider.controls.beforePassword;
        assert.equal(outage.statusCode, 503);
        assert.equal(outage.json().code, 'DEPENDENCY_UNAVAILABLE');
        assert(!outage.body.includes('fixture-private-provider-error'));
        await admin.query(
          'REVOKE INSERT ON password_fixture.sessions FROM ibeseech_runtime',
        );
        try {
          const failure = await send('password', {
            email: testerEmail,
            password: existingPassword,
          });
          assert.equal(failure.statusCode, 503);
          assert(!failure.body.includes('permission denied'));
        } finally {
          await admin.query(
            'GRANT INSERT ON password_fixture.sessions TO ibeseech_runtime',
          );
        }
        const notes = await admin.query(
          'SELECT reference,reason FROM password_fixture.audit',
        );
        assert(
          notes.rows.some(({ reason }) => reason === 'provider-uncertain'),
        );
        assert(
          notes.rows.every(({ reference }) =>
            /^[0-9a-f-]{36}$/.test(reference),
          ),
        );
        assert(
          notes.rows.every(({ reference }) =>
            provider.controls.references.has(reference),
          ),
        );
        assert(!JSON.stringify(notes.rows).includes(testerEmail));
      },
    );

    await t.test(
      'local revocation wins during refresh and provider failures do not restore access',
      async () => {
        const session = await signIn();
        const entered = Promise.withResolvers();
        const release = Promise.withResolvers();
        provider.controls.beforeRefresh = async () => {
          entered.resolve();
          await release.promise;
        };
        provider.controls.revokeOutage = true;
        const pending = first.refresh(session.refreshToken);
        const result = assert.rejects(pending, code('AUTHENTICATION_REQUIRED'));
        await entered.promise;
        try {
          await second.signOut(session.accessToken, false);
          await assert.rejects(
            first.status(session.accessToken),
            code('AUTHENTICATION_REQUIRED'),
          );
        } finally {
          release.resolve();
          delete provider.controls.beforeRefresh;
          delete provider.controls.revokeOutage;
        }
        await result;
        await assert.rejects(
          second.refresh(session.refreshToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        const notes = await admin.query(
          "SELECT count(*)::int AS total FROM password_fixture.audit WHERE reason='provider-revoke-pending'",
        );
        assert(notes.rows[0].total > 0);
      },
    );

    await t.test(
      'multiple devices, current-session sign-out and account-wide sign-out preserve account scope',
      async () => {
        const one = await signIn();
        const two = await signIn();
        const other = await signIn(secondEmail);
        assert.notEqual(one.sessionId, two.sessionId);
        assert.equal(
          (await send('session/sign-out', undefined, one.accessToken))
            .statusCode,
          204,
        );
        await assert.rejects(
          first.status(one.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        assert.equal((await first.status(two.accessToken)).state, 'active');
        assert.equal(
          (await send('session/sign-out-all', undefined, two.accessToken))
            .statusCode,
          204,
        );
        await assert.rejects(
          second.status(two.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        assert.equal(
          (await second.status(other.accessToken)).accountId,
          accounts[secondEmail],
        );
      },
    );

    await t.test(
      '15-minute access, 30-day inactivity and 90-day absolute expiration are exclusive boundaries',
      async () => {
        const start = now();
        const session = await signIn();
        fixture.setTime(start + 900_000);
        await assert.rejects(
          first.status(session.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        fixture.setTime(start + 29 * DAY);
        const idle = await first.refresh(session.refreshToken);
        fixture.setTime(start + 30 * DAY);
        await assert.rejects(
          second.refresh(idle.refreshToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        const absoluteStart = now();
        let long = await signIn();
        for (const days of [29, 58, 87]) {
          fixture.setTime(absoluteStart + days * DAY);
          long = await first.refresh(long.refreshToken);
          await first.status(long.accessToken, true);
        }
        fixture.setTime(absoluteStart + 90 * DAY);
        await assert.rejects(
          first.refresh(long.refreshToken),
          code('AUTHENTICATION_REQUIRED'),
        );
      },
    );
  },
);
