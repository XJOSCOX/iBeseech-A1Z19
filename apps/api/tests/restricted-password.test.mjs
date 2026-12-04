import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { withAuthorizedAccountScope } from '@ibeseech/database';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { URL } from 'node:url';
import { createApiApplication } from '../dist/bootstrap.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import {
  authConfiguration,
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
  registration,
  apiInput = baseConfig,
) {
  const logs = [];
  const config = readApiConfiguration(apiInput);
  const app = await createApiApplication(
    config,
    openTestDatabase,
    new BackendLogger(config, (line) => logs.push(line)),
    sessions ? { configuration: input, sessions, registration } : undefined,
  );
  t.after(() => app.close());
  return { http: app.getHttpAdapter().getInstance(), logs };
}

test('availability and account-concealing email entry are fail closed', async (t) => {
  assert.equal(authConfiguration(fixtureConfig).password, true);
  for (const values of [
    baseConfig,
    { ...fixtureConfig, AUTH_EMAIL_AVAILABLE: 'false' },
    { ...fixtureConfig, AUTH_PASSWORD_SIGNIN_AVAILABLE: 'TRUE' },
    { ...fixtureConfig, APP_ENV: 'production' },
    { ...fixtureConfig, APP_ENV: 'unknown' },
    { ...fixtureConfig, AUTH_OTP_SIGNIN_AVAILABLE: 'true' },
    { ...fixtureConfig, AUTH_PHONE_AVAILABLE: 'true' },
    { ...fixtureConfig, EMERGENCY_WRITES_OFF: 'invalid' },
    { ...fixtureConfig, SUPABASE_URL: 'invalid' },
  ])
    assert.equal(authConfiguration(values).password, false);
  assert.equal(
    authConfiguration({ ...fixtureConfig, AUTH_GOOGLE_AVAILABLE: 'true' })
      .password,
    true,
  );

  const unbound = await client(t);
  assert.equal(
    (await unbound.http.inject('/auth/availability')).statusCode,
    200,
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
    200,
  );
  const disabled = await client(t, {}, baseConfig);
  const availability = await disabled.http.inject('/auth/availability');
  assert.equal(availability.statusCode, 200);
  assert.equal(availability.headers['cache-control'], 'no-store');
  assert.deepEqual(availability.json(), {
    email: false,
    facebook: false,
    google: false,
    phone: false,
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
  const active = await client(t, {}, fixtureConfig);
  assert.deepEqual((await active.http.inject('/auth/availability')).json(), {
    email: true,
    facebook: false,
    google: false,
    phone: false,
    publicRegistrationAvailable: false,
  });
  for (const email of [testerEmail, unknownEmail]) {
    assert.deepEqual(
      (
        await active.http.inject({
          method: 'POST',
          url: '/auth/email',
          payload: { email },
        })
      ).json(),
      {
        next: 'credentials',
        signInAvailable: true,
        registrationAvailable: false,
        messageKey: 'auth.continue_with_email',
      },
    );
  }
  for (const path of ['otp', 'google', 'facebook', 'phone']) {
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
  assert.deepEqual(passwordCreationIssues('Aa1!Ã©Ã©Ã©Ã©', 'Aa1!Ã©Ã©Ã©Ã©'), []);
  assert(
    passwordCreationIssues('Aa1!' + 'Ã©'.repeat(35), 'different').includes(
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
  const id = randomUUID();
  const v1Digest = randomBytes(32);
  const v1Custody = randomBytes(32);
  const old = new SessionCredentials(v1Digest, v1Custody);
  const keyring = new SessionCredentials(randomBytes(32), randomBytes(32), {
    version: 'v2',
    previous: [{ version: 'v1', digestKey: v1Digest, custodyKey: v1Custody }],
  });
  const cred = old.create(id, 'refresh');
  assert.equal(keyring.matches(cred.token, cred.digest, 'refresh'), true);
  assert.equal(keyring.matches(cred.token, cred.digest, 'access'), false);
  assert.match(keyring.create(id, 'access').digest, /^v2[.]/);
  const sealed = old.seal(id, {
    accessToken: 'synthetic-access',
    refreshToken: 'synthetic-refresh',
  });
  assert.equal(keyring.open(id, sealed).refreshToken, 'synthetic-refresh');
  assert.throws(() => keyring.open(randomUUID(), sealed));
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
          'SELECT to_jsonb(s) AS record FROM ibeseech.account_sessions s WHERE id=$1',
          [credentials.sessionId],
        );
        assert(!JSON.stringify(stored).includes(credentials.accessToken));
        assert(!JSON.stringify(stored).includes(credentials.refreshToken));
        assert.equal(typeof stored.record.sealed_provider, 'string');
        assert(!activeClient.logs.join('\n').includes(existingPassword));
        assert(!activeClient.logs.join('\n').includes(credentials.accessToken));
        assert.equal(answer.headers['cache-control'], 'no-store');
      },
    );

    await t.test(
      'read-only contract routines have explicit runtime-only execution grants',
      async () => {
        for (const signature of [
          'ibeseech.registration_legal_requirements(text,bigint,text)',
          'ibeseech.password_account_routing(text,text,text)',
        ]) {
          const {
            rows: [entry],
          } = await admin.query(
            "SELECT has_function_privilege('ibeseech_runtime',$1,'EXECUTE') AS runtime, has_function_privilege('fixture_public',$1,'EXECUTE') AS untrusted",
            [signature],
          );
          assert.deepEqual(entry, { runtime: true, untrusted: false });
        }
        const {
          rows: [permissions],
        } = await admin.query(
          "SELECT has_table_privilege('ibeseech_runtime','ibeseech.required_legal_policies','SELECT,INSERT,UPDATE,DELETE') AS pointers, has_table_privilege('ibeseech_runtime','ibeseech.legal_policy_references','INSERT,UPDATE,DELETE') AS writes",
        );
        assert.deepEqual(permissions, { pointers: false, writes: false });
      },
    );

    await t.test(
      'bound routing stays separate from member authorization',
      async () => {
        const other = await signIn(secondEmail);
        await admin.query(
          'UPDATE ibeseech.accounts SET onboarding_completed_at=NULL, eligible=false WHERE id=$1',
          [accounts[testerEmail]],
        );
        try {
          const restricted = await signIn();
          const restored = await send(
            'session/restore',
            undefined,
            restricted.accessToken,
          );
          assert.equal(restored.statusCode, 200);
          assert.equal(restored.json().routing, 'onboarding_required');
          await assert.rejects(
            first.status(restricted.accessToken),
            code('AUTHENTICATION_REQUIRED'),
          );
          const crossAccount = await http.inject({
            method: 'GET',
            url: '/auth/session?accountId=' + accounts[secondEmail],
            headers: { authorization: `Bearer ${restricted.accessToken}` },
          });
          assert.equal(crossAccount.statusCode, 400);
          assert.equal(
            (await send('session', undefined, undefined, 'GET')).statusCode,
            401,
          );
          assert.equal(
            (await send('session', undefined, other.accessToken, 'GET')).json()
              .accountId,
            accounts[secondEmail],
          );

          const rotated = await first.refresh(restricted.refreshToken);
          assert.equal(
            (await first.routingStatus(rotated.accessToken)).routing,
            'onboarding_required',
          );
          await first.signOut(rotated.accessToken, false);
          await assert.rejects(
            first.routingStatus(rotated.accessToken),
            code('AUTHENTICATION_REQUIRED'),
          );
        } finally {
          await admin.query(
            'UPDATE ibeseech.accounts SET onboarding_completed_at=admitted_at, eligible=true WHERE id=$1',
            [accounts[testerEmail]],
          );
        }
      },
    );

    await t.test(
      'discovery exposes only the current, complete locale and no unpublished references',
      async () => {
        const registration = fixture.makeRegistration(3);
        const { http: legalApi } = await client(
          t,
          first,
          {
            ...fixtureConfig,
            PUBLIC_REGISTRATION_ALLOWED: 'true',
            LIMIT_USER: '3',
          },
          registration,
        );
        const get = (language) =>
          legalApi.inject({
            method: 'GET',
            url: '/auth/legal-requirements',
            headers: { 'accept-language': language },
          });
        assert.equal((await get('en')).statusCode, 403);
        const unpublished = randomUUID();
        await admin.query(
          "INSERT INTO ibeseech.legal_policy_references (id,policy_key,version,language,digest,kind) VALUES ($1,'terms','unpublished','en',$2,'ACCEPTANCE')",
          [unpublished, 'a'.repeat(64)],
        );
        await admin.query('UPDATE ibeseech.admission_policy SET enabled=true');
        try {
          const answer = await get('en');
          assert.equal(answer.statusCode, 200);
          assert.equal(answer.headers['cache-control'], 'no-store');
          assert.deepEqual(Object.keys(answer.json()).sort(), [
            'language',
            'policies',
          ]);
          const [policy] = answer.json().policies;
          assert.equal(policy.referenceId, fixture.validPolicy);
          assert.equal(policy.required, true);
          assert.equal(policy.language, 'en');
          assert.equal(policy.kind, 'ACCEPTANCE');
          assert.match(policy.digest, /^[0-9a-f]{64}$/);
          assert.equal((await get('fr')).statusCode, 403);
          assert.equal((await get('en,fr')).statusCode, 400);
          await admin.query(
            "UPDATE ibeseech.admission_policy SET required_policy_keys=ARRAY['terms','privacy']",
          );
          assert.equal((await get('en')).statusCode, 403);
        } finally {
          await fixture.setRequired([fixture.validPolicy]);
          await admin.query(
            'UPDATE ibeseech.admission_policy SET enabled=false',
          );
          await admin.query(
            'DELETE FROM ibeseech.legal_policy_references WHERE id=$1',
            [unpublished],
          );
        }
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
          'SELECT reason FROM ibeseech.auth_security_events',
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
        await fixture.setRequired([randomUUID()]);
        await assert.rejects(
          first.status(session.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        await assert.rejects(signIn(), code('AUTHENTICATION_REQUIRED'));
        await fixture.setRequired([fixture.validPolicy]);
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
        const version = await admin.query(
          'SELECT refresh_version FROM ibeseech.account_sessions WHERE id=$1',
          [session.sessionId],
        );
        assert.equal(version.rows[0].refresh_version, 1);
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
          'REVOKE EXECUTE ON FUNCTION ibeseech.save_session(jsonb,boolean) FROM ibeseech_runtime',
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
            'GRANT EXECUTE ON FUNCTION ibeseech.save_session(jsonb,boolean) TO ibeseech_runtime',
          );
        }
        const notes = await admin.query(
          'SELECT reference,reason FROM ibeseech.auth_security_events',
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
          "SELECT count(*)::int AS total FROM ibeseech.auth_security_events WHERE reason='provider-revoke-pending'",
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

    const newPassword = 'Fixture-Password1';
    const registrationInput = (email, overrides = {}) => ({
      email,
      password: newPassword,
      language: 'en',
      evidence: [fixture.policy],
      operationId: randomUUID(),
      ...overrides,
    });
    const count = async () =>
      (
        await admin.query(
          'SELECT count(*)::int AS total FROM ibeseech.accounts',
        )
      ).rows[0].total;
    const attempt = async (operationId) =>
      (
        await admin.query(
          'SELECT state, binding FROM ibeseech.registration_attempts WHERE id=$1',
          [operationId],
        )
      ).rows[0];

    await t.test(
      'upgrade removes the fixed objects and keeps admitted accounts, forced RLS and narrow grants',
      async () => {
        assert.equal(await count(), 2);
        const {
          rows: [row],
        } = await admin.query(`SELECT
        to_regclass('ibeseech.tester_authorizations')::text AS tester_table,
        to_regprocedure('ibeseech.admit_local_tester(uuid,bigint,text,jsonb,uuid)')::text AS tester_function,
        (SELECT count(*)::int FROM pg_class WHERE relnamespace='ibeseech'::regnamespace
          AND relkind='r' AND relrowsecurity AND relforcerowsecurity) AS protected_tables,
        has_function_privilege('fixture_public','ibeseech.save_session(jsonb,boolean)','EXECUTE') AS public_write`);
        assert.deepEqual(row, {
          tester_table: null,
          tester_function: null,
          protected_tables: 11,
          public_write: false,
        });
        await assert.rejects(
          fixture.db.client.$queryRawUnsafe(
            'SELECT sealed_provider FROM ibeseech.account_sessions',
          ),
        );
        await assert.rejects(
          fixture.db.client.$queryRawUnsafe(
            'SELECT * FROM ibeseech.registration_attempts',
          ),
        );
        const visible = await withAuthorizedAccountScope(
          fixture.db.client,
          accounts[testerEmail],
          (tx) => tx.account.findMany({ select: { id: true } }),
        );
        assert.deepEqual(visible, [{ id: accounts[testerEmail] }]);
        const countBindings = await admin.query(
          'SELECT count(*)::int AS total FROM ibeseech.admission_operations',
        );
        assert.equal(countBindings.rows[0].total, 2);
      },
    );

    await t.test(
      'configurable ceilings, lower-of rule and closed registration leave existing sign-in available',
      async () => {
        await assert.rejects(
          fixture
            .makeRegistration(10)
            .register(registrationInput('closed@example.invalid')),
          code('REGISTRATION_UNAVAILABLE'),
        );
        assert.ok((await signIn()).accessToken);
        await admin.query(
          "UPDATE ibeseech.admission_policy SET enabled=true, environment='local'",
        );
        for (const [limit, room] of [
          [0, false],
          [2, false],
          [10, true],
          [100, true],
          [10_000, true],
        ]) {
          assert.equal(await fixture.makeRegistration(limit).available(), room);
        }
        await assert.rejects(
          fixture
            .makeRegistration(2)
            .register(registrationInput('full@example.invalid')),
          code('REGISTRATION_CAPACITY_REACHED'),
        );
        assert.ok((await signIn()).accessToken);
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=2',
        );
        assert.equal(await fixture.makeRegistration(100).available(), false);
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=NULL',
        );
        assert.equal(await fixture.makeRegistration(100).available(), false);
        await assert.rejects(
          fixture
            .makeRegistration(100)
            .register(registrationInput('unknown-cap@example.invalid')),
          code('REGISTRATION_UNAVAILABLE'),
        );
        assert.ok((await signIn()).accessToken);
        await admin.query(
          'UPDATE ibeseech.admission_policy SET operational_maximum=10000',
        );
        assert.equal(
          await fixture
            .makeRegistration(10, undefined, { environment: 'development' })
            .available(),
          false,
        );
      },
    );

    await t.test(
      'final-slot contention, durable retry and duplicate identities cannot create extra members',
      async () => {
        const registration = fixture.makeRegistration(3);
        const firstInput = registrationInput('third@example.invalid');
        const secondInput = registrationInput('fourth@example.invalid');
        const gate = Promise.withResolvers();
        const entered = Promise.withResolvers();
        provider.controls.beforeRegistration = async () => {
          entered.resolve();
          await gate.promise;
        };
        const calls = provider.controls.registrationCalls;
        const pending = registration.register(firstInput);
        await entered.promise;
        try {
          await assert.rejects(
            registration.register(secondInput),
            code('REGISTRATION_CAPACITY_REACHED'),
          );
          await registration.register(firstInput);
          assert.equal(provider.controls.registrationCalls, calls + 1);
        } finally {
          gate.resolve();
          delete provider.controls.beforeRegistration;
        }
        await pending;
        assert.equal(await count(), 3);
        assert.equal((await attempt(firstInput.operationId)).state, 'complete');
        await registration.register(firstInput);
        assert.equal(provider.controls.registrationCalls, calls + 1);
        await assert.rejects(
          registration.register({
            ...firstInput,
            email: 'changed@example.invalid',
          }),
          code('CONFLICT'),
        );
        await fixture
          .makeRegistration(10)
          .register(registrationInput(firstInput.email));
        assert.equal(await count(), 3);
        const newSession = await first.signIn(firstInput.email, newPassword);
        assert.equal(
          (await first.routingStatus(newSession.accessToken)).routing,
          'onboarding_required',
        );
        await assert.rejects(
          first.status(newSession.accessToken),
          code('AUTHENTICATION_REQUIRED'),
        );
        const data = await admin.query(
          'SELECT a.eligible, a.onboarding_completed_at, count(r.*)::int AS receipts FROM ibeseech.admission_operations o JOIN ibeseech.accounts a ON a.id=o.account_id JOIN ibeseech.legal_receipts r ON r.account_id=a.id WHERE o.id=$1 GROUP BY a.id',
          [firstInput.operationId],
        );
        assert.deepEqual(data.rows, [
          { eligible: false, onboarding_completed_at: null, receipts: 1 },
        ]);
      },
    );

    await t.test(
      'stale policy revision is rejected again at final admission',
      async () => {
        const pendingInput = registrationInput('stale-fixture@example.invalid');
        const gate = Promise.withResolvers();
        const entered = Promise.withResolvers();
        const replacement = randomUUID();
        const before = await count();
        const earlier = await signIn();
        await admin.query(
          "INSERT INTO ibeseech.legal_policy_references (id,policy_key,version,language,digest,kind) VALUES ($1,'terms','fixture-v2','en',$2,'ACCEPTANCE')",
          [replacement, 'b'.repeat(64)],
        );
        provider.controls.beforeRegistration = async () => {
          entered.resolve();
          await gate.promise;
        };
        const pending = fixture.makeRegistration(10).register(pendingInput);
        await entered.promise;
        try {
          await admin.query(
            "UPDATE ibeseech.required_legal_policies SET reference_id=$1 WHERE policy_key='terms' AND language='en'",
            [replacement],
          );
          assert.equal(
            (await first.routingStatus(earlier.accessToken)).routing,
            'legal_required',
          );
          await assert.rejects(
            first.status(earlier.accessToken),
            code('AUTHENTICATION_REQUIRED'),
          );
        } finally {
          gate.resolve();
          try {
            await pending;
          } finally {
            delete provider.controls.beforeRegistration;
            await admin.query(
              "UPDATE ibeseech.required_legal_policies SET reference_id=$1 WHERE policy_key='terms' AND language='en'",
              [fixture.validPolicy],
            );
            await admin.query(
              'DELETE FROM ibeseech.legal_policy_references WHERE id=$1',
              [replacement],
            );
          }
        }
        assert.equal(
          (await attempt(pendingInput.operationId)).state,
          'reconcile',
        );
        assert.equal(await count(), before);
        await assert.rejects(
          first.signIn(pendingInput.email, newPassword),
          code('AUTHENTICATION_REQUIRED'),
        );
      },
    );

    await t.test(
      'registration reconciles ambiguous, failed and expired provider outcomes without cleanup or oversubscription',
      async () => {
        const reg = fixture.makeRegistration(10);
        const ambiguous = registrationInput('ambiguous@example.invalid');
        provider.controls.afterRegistration = () => {
          throw new Error('fixture lost provider response');
        };
        try {
          await reg.register(ambiguous);
        } finally {
          delete provider.controls.afterRegistration;
        }
        assert.equal((await attempt(ambiguous.operationId)).state, 'reconcile');
        assert.equal(await count(), 3);
        const writeFailure = registrationInput('write-failure@example.invalid');
        await admin.query(
          `ALTER TABLE ibeseech.admission_operations ADD CONSTRAINT fixture_completion_failure CHECK (id <> '${writeFailure.operationId}')`,
        );
        try {
          await reg.register(writeFailure);
        } finally {
          await admin.query(
            'ALTER TABLE ibeseech.admission_operations DROP CONSTRAINT fixture_completion_failure',
          );
        }
        assert.equal(
          (await attempt(writeFailure.operationId)).state,
          'reconcile',
        );
        assert.equal(await count(), 3);
        const expired = registrationInput('abandoned@example.invalid');
        const entered = Promise.withResolvers();
        const gate = Promise.withResolvers();
        provider.controls.beforeRegistration = async () => {
          entered.resolve();
          await gate.promise;
        };
        const pending = reg.register(expired);
        await entered.promise;
        try {
          await admin.query(
            "UPDATE ibeseech.registration_attempts SET created_at=now()-interval '60 seconds',reserved_until=now()-interval '1 second' WHERE id=$1",
            [expired.operationId],
          );
          delete provider.controls.beforeRegistration;
          await fixture
            .makeRegistration(4)
            .register(registrationInput('replacement@example.invalid'));
          assert.equal(await count(), 4);
        } finally {
          gate.resolve();
          delete provider.controls.beforeRegistration;
        }
        await pending;
        assert.equal((await attempt(expired.operationId)).state, 'reconcile');
        assert.equal(await count(), 4);
        assert.equal(provider.controls.revokeCalls >= 1, true);
        const evidence = await admin.query(
          "SELECT count(*)::int AS total FROM ibeseech.auth_security_events WHERE reason='registration-reconcile'",
        );
        assert(evidence.rows[0].total >= 3);
      },
    );

    await t.test(
      'HTTP registration is neutral for membership and rejects malformed policy and passwords',
      async () => {
        const options = {
          ...fixtureConfig,
          PUBLIC_REGISTRATION_ALLOWED: 'true',
          LIMIT_USER: '10',
          AUTH_FACEBOOK_AVAILABLE: 'true',
        };
        const registration = fixture.makeRegistration(10);
        const web = await client(t, first, options, registration);
        const availability = await web.http.inject('/auth/availability');
        assert.deepEqual(availability.json(), {
          email: true,
          facebook: false,
          google: false,
          phone: false,
          publicRegistrationAvailable: true,
        });
        const browseEmail = (email) =>
          web.http.inject({
            method: 'POST',
            url: '/auth/email',
            payload: { email },
          });
        assert.deepEqual(
          (await browseEmail(testerEmail)).json(),
          (await browseEmail('no-record@example.invalid')).json(),
        );
        const post = (input) =>
          web.http.inject({
            method: 'POST',
            url: '/auth/register',
            payload: { ...input, confirmation: input.password },
          });
        const invalid = await post(
          registrationInput('too-many-bytes@example.invalid', {
            password: 'Aa1!' + 'Ã©'.repeat(35),
          }),
        );
        assert.equal(invalid.statusCode, 400);
        const invalidPolicy = await post(
          registrationInput('invalid-evidence@example.invalid', {
            evidence: [{ ...fixture.policy, digest: 'f'.repeat(64) }],
          }),
        );
        assert.equal(invalidPolicy.statusCode, 400);
        const [duplicate, fresh] = await Promise.all([
          post(registrationInput(testerEmail)),
          post(registrationInput('new-http@example.invalid')),
        ]);
        assert.equal(duplicate.statusCode, 202);
        assert.equal(fresh.statusCode, 202);
        assert.deepEqual(duplicate.json(), fresh.json());
        assert.deepEqual(fresh.json(), {
          messageKey: 'auth.registration_received',
        });
        assert.equal(await count(), 5);
      },
    );

    await t.test(
      'the same service honors an authorized Development environment and rejects stale cross-environment requests',
      async () => {
        await admin.query(
          "UPDATE ibeseech.admission_policy SET environment='development'",
        );
        provider.controls.registrationClaims = {
          fixture_environment: 'development',
        };
        try {
          assert.equal(await fixture.makeRegistration(10).available(), false);
          const development = fixture.makeRegistration(10, undefined, {
            environment: 'development',
          });
          assert.equal(await development.available(), true);
          const input = registrationInput('development-flow@example.invalid');
          await development.register(input);
          assert.equal((await attempt(input.operationId)).state, 'complete');
          assert.equal(await count(), 6);
        } finally {
          delete provider.controls.registrationClaims;
          await admin.query(
            "UPDATE ibeseech.admission_policy SET environment='local'",
          );
        }
      },
    );
    await t.test(
      'shared-budget hosted Development enforces admission and durable sessions with mocked Supabase',
      async (scope) => {
        await fixture.applyCredentialLimits();
        const subject = randomUUID();
        const providerSession = randomUUID();
        const newSubject = randomUUID();
        const newSession = randomUUID();
        const pair = keyPair();
        const providerRequests = [];
        const origin = 'https://fixture.supabase.co';
        const issuer = origin + '/auth/v1';
        const registrationEmail = 'hosted-registration@example.invalid';
        const providerToken = (registered = false) =>
          signedJwt(
            pair,
            fixtureClaims(Date.now(), {
              iss: issuer,
              sub: registered ? newSubject : subject,
              session_id: registered ? newSession : providerSession,
              role: 'authenticated',
              ibeseech_environment: 'development',
            }),
          );
        scope.mock.method(globalThis, 'fetch', async (url, options) => {
          const uri = new URL(url);
          assert.equal(uri.origin, origin);
          providerRequests.push(uri.pathname + uri.search);
          const body = options.body ? JSON.parse(options.body) : undefined;
          if (uri.pathname === '/auth/v1/admin/users') {
            assert.equal(options.headers.get('apikey'), 'sb_secret_fixture');
            assert.equal(body.email, registrationEmail);
            return globalThis.Response.json({
              id: newSubject,
              email: body.email,
              is_anonymous: false,
              app_metadata: body.app_metadata,
            });
          }
          assert.equal(options.headers.get('apikey'), 'sb_publishable_fixture');
          if (uri.pathname === '/auth/v1/logout') {
            assert.ok(
              options.headers.get('authorization')?.startsWith('Bearer '),
            );
            return new globalThis.Response(null, { status: 204 });
          }
          if (uri.pathname === '/auth/v1/.well-known/jwks.json')
            return globalThis.Response.json({ keys: [pair.jwk] });
          if (uri.pathname === '/auth/v1/token')
            return globalThis.Response.json({
              access_token: providerToken(body?.email === registrationEmail),
              refresh_token: randomUUID(),
            });
          return globalThis.Response.json({}, { status: 404 });
        });
        await admin.query(
          "UPDATE ibeseech.admission_policy SET environment='development'",
        );
        scope.after(() =>
          admin.query(
            "UPDATE ibeseech.admission_policy SET environment='local'",
          ),
        );
        const {
          rows: [newIdentity],
        } = await admin.query(
          "INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_method) VALUES ($1,$2,$3,'PASSWORD') RETURNING id",
          [accounts[testerEmail], issuer, subject],
        );
        scope.after(async () => {
          await admin.query(
            'DELETE FROM ibeseech.account_sessions WHERE identity_id=$1',
            [newIdentity.id],
          );
          await admin.query(
            'DELETE FROM ibeseech.provider_identities WHERE id=$1',
            [newIdentity.id],
          );
        });
        const input = {
          ...fixtureConfig,
          APP_ENV: 'development',
          HOSTED_LISTENER_ENABLED: 'true',
          RENDER: 'true',
          RENDER_SERVICE_TYPE: 'web',
          RENDER_EXTERNAL_HOSTNAME: 'ibeseech-api-dev.onrender.com',
          AUTH_DEVELOPMENT_SHARED_RATE_LIMIT: 'true',
          SUPABASE_URL: origin,
          AUTH_SUPABASE_ISSUER: issuer,
          AUTH_SUPABASE_AUDIENCE: 'authenticated',
          AUTH_SUPABASE_SIGNING_ALGORITHMS: 'ES256',
          AUTH_SUPABASE_ENVIRONMENT_CLAIM: 'ibeseech_environment',
          AUTH_SESSION_KEY_VERSION: 'runtime-fixture-v1',
          AUTH_SESSION_DIGEST_KEY: randomBytes(32).toString('base64url'),
          AUTH_SESSION_CUSTODY_KEY: randomBytes(32).toString('base64url'),
        };
        const app = await createApiApplication(
          readApiConfiguration(input),
          async () => ({ client: fixture.db.client, close: async () => {} }),
          undefined,
          undefined,
          input,
        );
        scope.after(() => app.close());
        const natural = app.getHttpAdapter().getInstance();
        const send = (
          http,
          url,
          method = 'GET',
          payload,
          token,
          clientIp = '198.51.100.9',
        ) =>
          http.inject({
            url,
            method,
            ...(payload ? { payload } : {}),
            headers: {
              host: 'api-dev.ibeseech.com',
              'x-forwarded-for': clientIp,
              ...(token ? { authorization: 'Bearer ' + token } : {}),
            },
          });
        const request = (...args) => send(natural, ...args);
        assert.equal((await request('/auth/availability')).json().email, true);
        assert.equal(
          (await request('/auth/availability')).json()
            .publicRegistrationAvailable,
          false,
        );
        assert.equal(
          (await request('/auth/register', 'POST', {})).statusCode,
          403,
        );
        for (const token of [providerToken(), providerToken(true)]) {
          for (const [route, method, payload] of [
            ['/auth/session', 'GET'],
            ['/auth/session/restore', 'POST'],
            ['/auth/session/refresh', 'POST', { refreshToken: token }],
            ['/auth/session/sign-out-all', 'POST'],
          ])
            assert.equal(
              (await request(route, method, payload, token)).statusCode,
              401,
            );
        }
        assert.deepEqual(providerRequests, []);
        const signed = await request('/auth/password', 'POST', {
          email: testerEmail,
          password: existingPassword,
        });
        assert.equal(signed.statusCode, 200);
        const credentials = signed.json();
        const restored = await request(
          '/auth/session/restore',
          'POST',
          undefined,
          credentials.accessToken,
        );
        assert.equal(restored.statusCode, 200);
        assert.equal(restored.json().routing, 'member_eligible');
        const rotated = await request('/auth/session/refresh', 'POST', {
          refreshToken: credentials.refreshToken,
        });
        assert.equal(rotated.statusCode, 200);
        assert.equal(
          (
            await request(
              '/auth/session',
              'GET',
              undefined,
              credentials.accessToken,
            )
          ).statusCode,
          401,
        );
        assert.equal(
          (
            await request(
              '/auth/session/sign-out-all',
              'POST',
              undefined,
              rotated.json().accessToken,
            )
          ).statusCode,
          204,
        );
        assert.equal(
          (
            await request(
              '/auth/session',
              'GET',
              undefined,
              rotated.json().accessToken,
            )
          ).statusCode,
          401,
        );
        assert.deepEqual(providerRequests, [
          '/auth/v1/token?grant_type=password',
          '/auth/v1/.well-known/jwks.json',
          '/auth/v1/token?grant_type=refresh_token',
          '/auth/v1/logout?scope=local',
        ]);

        const admittedBefore = await count();
        const registrationConfig = {
          ...input,
          LIMIT_USER: String(admittedBefore + 1),
          PUBLIC_REGISTRATION_ALLOWED: 'true',
          AUTH_REGISTRATION_BINDING_KEY: randomBytes(32).toString('base64url'),
          SUPABASE_SECRET_KEY: 'sb_secret_fixture',
        };
        const registrationApp = await createApiApplication(
          readApiConfiguration(registrationConfig),
          async () => ({ client: fixture.db.client, close: async () => {} }),
          undefined,
          undefined,
          registrationConfig,
        );
        scope.after(() => registrationApp.close());
        const registrationHttp = registrationApp.getHttpAdapter().getInstance();
        const discover = await registrationHttp.inject({
          url: '/auth/legal-requirements',
          headers: {
            host: 'ibeseech-api-dev.onrender.com',
            'accept-language': 'en',
          },
        });
        assert.equal(discover.statusCode, 200);
        assert.ok(
          discover
            .json()
            .policies.some((policy) => policy.digest === fixture.policy.digest),
        );
        const signup = registrationInput(registrationEmail);
        const post = (intent, ip) =>
          send(
            registrationHttp,
            '/auth/register',
            'POST',
            {
              ...intent,
              confirmation: intent.password,
            },
            undefined,
            ip,
          );
        const [first, second] = await Promise.all([
          post(signup, '198.51.100.10'),
          post(signup, '198.51.100.11'),
        ]);
        assert.equal(first.statusCode, 202);
        assert.equal(second.statusCode, 202);
        assert.deepEqual(first.json(), {
          messageKey: 'auth.registration_received',
        });
        assert.equal(await count(), admittedBefore + 1);
        const fullPreflight = await registrationHttp.inject({
          url: '/auth/legal-requirements',
          headers: {
            host: 'ibeseech-api-dev.onrender.com',
            'accept-language': 'en',
          },
        });
        assert.equal(fullPreflight.statusCode, 409);
        assert.equal(
          fullPreflight.json().code,
          'REGISTRATION_CAPACITY_REACHED',
        );
        assert.equal(
          providerRequests.filter((path) => path === '/auth/v1/admin/users')
            .length,
          1,
        );
        assert.equal(
          (
            await post(
              registrationInput('full@example.invalid'),
              '198.51.100.12',
            )
          ).statusCode,
          429,
        );
        // A fresh process isolates the persisted capacity check from the
        // already-exhausted shared registration budget.
        const fresh = await createApiApplication(
          readApiConfiguration(registrationConfig),
          async () => ({ client: fixture.db.client, close: async () => {} }),
          undefined,
          undefined,
          registrationConfig,
        );
        scope.after(() => fresh.close());
        const fullIntent = registrationInput('full@example.invalid');
        const full = await send(
          fresh.getHttpAdapter().getInstance(),
          '/auth/register',
          'POST',
          { ...fullIntent, confirmation: fullIntent.password },
        );
        assert.equal(full.statusCode, 409);
        const newSignIn = await send(
          registrationHttp,
          '/auth/password',
          'POST',
          {
            email: registrationEmail,
            password: signup.password,
          },
        );
        assert.equal(newSignIn.statusCode, 200);
        const newStatus = await send(
          registrationHttp,
          '/auth/session',
          'GET',
          undefined,
          newSignIn.json().accessToken,
        );
        assert.equal(newStatus.json().routing, 'onboarding_required');
        assert.notEqual(newStatus.json().accountId, newSubject);
        assert.equal(
          (
            await send(
              registrationHttp,
              '/auth/session/sign-out',
              'POST',
              undefined,
              newSignIn.json().accessToken,
            )
          ).statusCode,
          204,
        );
      },
    );
  },
);
