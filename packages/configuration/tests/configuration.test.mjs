import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import test from 'node:test';
import { URL } from 'node:url';
import { projectClientConfiguration } from '@ibeseech/configuration/client';
import {
  effectiveRegistrationCapacity,
  meetsActivationPrerequisites,
  parseServerConfiguration,
  readFounderApi,
} from '@ibeseech/configuration/server';

const local = {
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3000',
};
const production = { ...local, APP_ENV: 'production' };

test('Founder hosted configuration pins its origin and requires separate Development staff credentials', () => {
  const transport = randomBytes(32).toString('base64url');
  const custody = randomBytes(32).toString('base64url');
  const founder = {
    STAFF_API_ENVIRONMENT: 'development',
    STAFF_API_BACKEND_URL: 'https://api-dev.ibeseech.com',
    STAFF_API_CLIENT_ID: 'founder-center',
    STAFF_API_SIGNING_KEY_ID: 'current',
    STAFF_API_SIGNING_KEY: transport,
  };
  assert.equal(readFounderApi(founder)?.origin, founder.STAFF_API_BACKEND_URL);
  assert.equal(
    readFounderApi({
      ...founder,
      STAFF_API_ENVIRONMENT: 'production',
      STAFF_API_BACKEND_URL: 'https://api.ibeseech.com',
    })?.origin,
    'https://api.ibeseech.com',
  );
  assert.equal(
    readFounderApi({ ...founder, STAFF_API_ENVIRONMENT: 'production' }),
    undefined,
  );
  assert.equal(
    readFounderApi({
      ...founder,
      STAFF_API_BACKEND_URL: 'https://example.invalid',
    }),
    undefined,
  );
  assert.equal(
    readFounderApi({ ...founder, STAFF_API_SIGNING_KEY: '' }),
    undefined,
  );
  const hosted = {
    ...local,
    APP_ENV: 'development',
    RENDER: 'true',
    HOSTED_LISTENER_ENABLED: 'true',
    RENDER_EXTERNAL_HOSTNAME: 'ibeseech-api-dev.onrender.com',
    RENDER_SERVICE_TYPE: 'web',
    ADMIN_GATEWAY_ENABLED: 'true',
    ADMIN_GATEWAY_PATH: '/synthetic-entry/redeem',
    ADMIN_STAFF_DATABASE_URL:
      'postgresql://ibeseech_staff_runtime.fixture:fixture@aws-0-us-west-2.pooler.supabase.com:5432/postgres?sslmode=verify-full',
    ADMIN_STAFF_CRYPTO_KEY: custody,
    ...founder,
  };
  const staff = (input) => parseServerConfiguration(input).readStaffGateway?.();
  assert.ok(staff(hosted));
  assert.equal(
    staff({ ...hosted, STAFF_API_BACKEND_URL: 'https://api.ibeseech.com' }),
    undefined,
  );
  assert.equal(staff({ ...hosted, STAFF_API_SIGNING_KEY: custody }), undefined);
  assert.equal(
    staff({ ...hosted, STAFF_API_PREVIOUS_KEY_ID: 'old' }),
    undefined,
  );
  assert.equal(
    staff({
      ...hosted,
      STAFF_API_PREVIOUS_KEY_ID: 'current',
      STAFF_API_PREVIOUS_SIGNING_KEY: randomBytes(32).toString('base64url'),
    }),
    undefined,
  );
  assert.equal(
    staff({
      ...hosted,
      STAFF_API_PREVIOUS_KEY_ID: 'old',
      STAFF_API_PREVIOUS_SIGNING_KEY: randomBytes(32).toString('base64url'),
    })?.signingKeys.length,
    2,
  );
  assert.equal(
    staff({ ...hosted, RENDER_EXTERNAL_HOSTNAME: 'other.onrender.com' }),
    undefined,
  );
  assert.equal(
    staff({
      ...hosted,
      ADMIN_STAFF_DATABASE_URL: hosted.ADMIN_STAFF_DATABASE_URL.replace(
        'ibeseech_staff_runtime',
        'ibeseech_runtime',
      ),
    }),
    undefined,
  );
  assert.equal(
    staff({
      ...hosted,
      ADMIN_STAFF_DATABASE_URL: hosted.ADMIN_STAFF_DATABASE_URL.replace(
        'verify-full',
        'require',
      ),
    }),
    undefined,
  );
});
// Non-routable fixture endpoints and values, exclusively for validation.
function withFixtureCredentials(location, marker) {
  const url = new URL(location);
  url.username = 'fixture';
  url.password = marker;
  return url.href;
}

const db = withFixtureCredentials(
  'postgresql://database.invalid/sample?sslmode=require',
  'db-sentinel',
);
const direct = withFixtureCredentials(
  'postgresql://direct.invalid/sample?sslmode=verify-full',
  'direct-sentinel',
);
const provider = {
  SUPABASE_URL: 'https://project.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  SUPABASE_SECRET_KEY: 'sb_secret_fixture',
};
const pathFixture = '/validation-fixture-only';

test('the location catalog pin is shared across isolated environments and respects emergency controls', () => {
  const setting = 'DATING_LOCATION_CATALOG_VERSION';
  assert.equal(ready().locationCatalog, undefined);
  const development = {
    ...local,
    APP_ENV: 'development',
    EMERGENCY_WRITES_OFF: 'false',
  };
  assert.equal(
    ready({ ...development, [setting]: 'fixture-v1' }).locationCatalog,
    'fixture-v1',
  );
  const invalid = ready({ ...development, [setting]: 'fixture/v1' });
  issue(invalid, setting, 'invalid');
  assert.equal(invalid.locationCatalog, undefined);
  for (const environment of ['local', 'development', 'staging', 'production']) {
    assert.equal(
      ready({ ...development, APP_ENV: environment, [setting]: 'fixture-v1' })
        .locationCatalog,
      'fixture-v1',
    );
  }
  assert.equal(
    ready({
      ...development,
      [setting]: 'fixture-v1',
      EMERGENCY_WRITES_OFF: 'true',
    }).locationCatalog,
    undefined,
  );
});

function ready(input = local, requirements) {
  const result = parseServerConfiguration(input, requirements);
  assert.equal(result.status, 'ready');
  return result;
}

function issue(result, variable, code, severity = 'feature') {
  assert(
    result.issues.some(
      (item) =>
        item.variable === variable &&
        item.code === code &&
        item.severity === severity,
    ),
  );
}

test('four explicit environment identifiers and default log level', () => {
  for (const environment of ['local', 'development', 'staging', 'production']) {
    assert.deepEqual(ready({ ...local, APP_ENV: environment }).application, {
      name: local.APP_NAME,
      environment,
      port: 3000,
      logLevel: 'info',
      listenerHost: '127.0.0.1',
    });
  }
  assert.equal(
    ready({ ...local, LOG_LEVEL: 'warn', PORT: '65535' }).application.logLevel,
    'warn',
  );
});

test('missing core fields are fatal and unknown application identifiers are rejected', () => {
  const empty = parseServerConfiguration({});
  assert.equal(empty.status, 'invalid');
  for (const name of ['APP_NAME', 'APP_ENV', 'PORT'])
    issue(empty, name, 'missing', 'fatal');
  for (const [name, value] of [
    ['APP_NAME', ''],
    ['APP_NAME', 'invalid-brand-sentinel'],
    ['APP_ENV', 'Development'],
    ['APP_ENV', 'test'],
    ['LOG_LEVEL', 'secret-log-value'],
  ]) {
    const result = parseServerConfiguration({ ...local, [name]: value });
    assert.equal(result.status, 'invalid');
    issue(result, name, 'invalid', 'fatal');
    if (value) assert(!JSON.stringify(result).includes(value));
  }
});

test('listener ports never coerce signs, spacing, fraction, overflow or exponent', () => {
  for (const port of [
    '0',
    '-1',
    '65536',
    '1e3',
    '0x10',
    '1.5',
    ' 443',
    '443\n',
    '',
    '9007199254740992',
  ]) {
    const result = parseServerConfiguration({ ...local, PORT: port });
    assert.equal(result.status, 'invalid');
    issue(result, 'PORT', 'invalid', 'fatal');
  }
});

test('missing sensitive capabilities are off and optional providers do not block startup', () => {
  const result = ready();
  assert(Object.values(result.availability).every((flag) => flag === false));
  assert(Object.values(result.authentication).every((flag) => flag === false));
  assert.equal(result.administration.gatewayAvailable, false);
  assert.equal(result.registration.publicRegistrationAvailable, false);
  assert.equal(result.registration.environmentMaximum, undefined);
  assert.deepEqual(result.issues, []);
  assert.equal(result.readDatabase('runtime').status, 'unavailable');
  assert.equal(result.readSupabaseServer().status, 'unavailable');
});

test('every malformed activation flag disables itself and strict false stays false', () => {
  const flags = [
    'REALTIME_ENABLED',
    'REAL_USER_OPERATIONS_ALLOWED',
    'BIOMETRIC_PROCESSING_ALLOWED',
    'SAFETY_SCREENING_ALLOWED',
    'LIVE_PAYMENTS_ALLOWED',
    'HOT_MATCH_PUBLIC_ALLOWED',
    'PUBLIC_REGISTRATION_ALLOWED',
    'AUTH_EMAIL_AVAILABLE',
    'AUTH_PASSWORD_SIGNIN_AVAILABLE',
    'AUTH_OTP_SIGNIN_AVAILABLE',
    'AUTH_GOOGLE_AVAILABLE',
    'AUTH_FACEBOOK_AVAILABLE',
    'AUTH_PHONE_AVAILABLE',
    'PHONE_CONFIRMATION_AVAILABLE',
    'ADMIN_GATEWAY_ENABLED',
  ];
  const malformed = ready({
    ...production,
    ...provider,
    LIMIT_USER: '50',
    ...Object.fromEntries(flags.map((flag) => [flag, 'INVALID-SENTINEL'])),
  });
  for (const flag of flags) issue(malformed, flag, 'invalid');
  assert(Object.values(malformed.availability).every((flag) => flag === false));
  assert(
    Object.values(malformed.authentication).every((flag) => flag === false),
  );
  assert.equal(malformed.registration.publicRegistrationAvailable, false);
  assert.equal(malformed.administration.gatewayAvailable, false);
  assert(!JSON.stringify(malformed).includes('INVALID-SENTINEL'));
  for (const value of ['FALSE', 'yes', '0', 'true ', '', 'true\n']) {
    const result = ready({ ...production, REALTIME_ENABLED: value });
    assert.equal(result.availability.realtimeAvailable, false);
    issue(result, 'REALTIME_ENABLED', 'invalid');
  }
  for (const [value, expected] of [
    ['true', true],
    ['false', false],
  ]) {
    assert.equal(
      ready({ ...production, REALTIME_ENABLED: value }).availability
        .realtimeAvailable,
      expected,
    );
  }
});

test('restricted Development configures registration without enabling other protected capabilities', () => {
  for (const environment of ['local', 'development']) {
    const result = ready({
      ...local,
      APP_ENV: environment,
      ...provider,
      AUTH_EMAIL_AVAILABLE: 'true',
      AUTH_GOOGLE_AVAILABLE: 'true',
      AUTH_PHONE_AVAILABLE: 'true',
      PHONE_CONFIRMATION_AVAILABLE: 'true',
      PUBLIC_REGISTRATION_ALLOWED: 'true',
      LIMIT_USER: '10000',
      REAL_USER_OPERATIONS_ALLOWED: 'true',
      BIOMETRIC_PROCESSING_ALLOWED: 'true',
      SAFETY_SCREENING_ALLOWED: 'true',
      LIVE_PAYMENTS_ALLOWED: 'true',
      HOT_MATCH_PUBLIC_ALLOWED: 'true',
    });
    assert.deepEqual(result.authentication, {
      emailAvailable: true,
      passwordSigninAvailable: false,
      otpSigninAvailable: false,
      facebookAvailable: false,
      googleAvailable: true,
      phoneAvailable: false,
      phoneConfirmationAvailable: false,
    });
    issue(result, 'AUTH_PHONE_AVAILABLE', 'protected');
    issue(result, 'PHONE_CONFIRMATION_AVAILABLE', 'protected');
    assert.equal(result.registration.publicRegistrationAvailable, true);
    assert(Object.values(result.availability).every((flag) => flag === false));
  }
});

test('phone authentication and confirmation remain independent environment settings', () => {
  const input = { ...production, ...provider };
  assert.deepEqual(
    ready({ ...input, PHONE_CONFIRMATION_AVAILABLE: 'true' }).authentication,
    {
      emailAvailable: false,
      passwordSigninAvailable: false,
      otpSigninAvailable: false,
      facebookAvailable: false,
      googleAvailable: false,
      phoneAvailable: false,
      phoneConfirmationAvailable: true,
    },
  );
  assert.deepEqual(
    ready({ ...input, AUTH_PHONE_AVAILABLE: 'true' }).authentication,
    {
      emailAvailable: false,
      passwordSigninAvailable: false,
      otpSigninAvailable: false,
      facebookAvailable: false,
      googleAvailable: false,
      phoneAvailable: true,
      phoneConfirmationAvailable: false,
    },
  );
});

test('email method flags are independent and Production denies password even with prerequisites', () => {
  const email = { ...local, ...provider, AUTH_EMAIL_AVAILABLE: 'true' };
  const password = ready({ ...email, AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true' });
  assert.equal(password.authentication.passwordSigninAvailable, true);
  assert.equal(password.authentication.otpSigninAvailable, false);
  const otp = ready({ ...email, AUTH_OTP_SIGNIN_AVAILABLE: 'true' });
  assert.equal(otp.authentication.passwordSigninAvailable, false);
  assert.equal(otp.authentication.otpSigninAvailable, true);
  const mismatch = ready({
    ...local,
    ...provider,
    AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
  });
  assert.equal(mismatch.authentication.passwordSigninAvailable, false);
  issue(mismatch, 'AUTH_PASSWORD_SIGNIN_AVAILABLE', 'prerequisite');
  const productionPassword = ready({
    ...email,
    APP_ENV: 'production',
    AUTH_PASSWORD_SIGNIN_AVAILABLE: 'true',
  });
  assert.equal(
    productionPassword.authentication.passwordSigninAvailable,
    false,
  );
  issue(productionPassword, 'AUTH_PASSWORD_SIGNIN_AVAILABLE', 'protected');
});

test('requested email and Google capability fail closed when publishable settings are unavailable', () => {
  const result = ready({
    ...local,
    AUTH_EMAIL_AVAILABLE: 'true',
    AUTH_GOOGLE_AVAILABLE: 'true',
  });
  assert.equal(result.authentication.emailAvailable, false);
  assert.equal(result.authentication.googleAvailable, false);
  issue(result, 'AUTH_EMAIL_AVAILABLE', 'prerequisite');
  issue(result, 'AUTH_GOOGLE_AVAILABLE', 'prerequisite');
});

test('registration requires an explicit safe ceiling and no policy is inferred from 10000', () => {
  const input = { ...production, PUBLIC_REGISTRATION_ALLOWED: 'true' };
  for (const [value, code] of [
    [undefined, 'missing'],
    ['', 'missing'],
    ['10,000', 'invalid'],
    ['-1', 'invalid'],
    ['1.2', 'invalid'],
    ['1e4', 'invalid'],
    ['non-numeric', 'invalid'],
    ['9007199254740992', 'invalid'],
  ]) {
    const result = ready({ ...input, LIMIT_USER: value });
    assert.equal(result.registration.environmentMaximum, undefined);
    assert.equal(result.registration.publicRegistrationAvailable, false);
    issue(result, 'LIMIT_USER', code);
  }
  const zero = ready({ ...input, LIMIT_USER: '0' });
  assert.equal(zero.registration.environmentMaximum, 0);
  assert.equal(zero.registration.publicRegistrationAvailable, false);
  const explicit = ready({ ...input, LIMIT_USER: '10000' });
  assert.equal(explicit.registration.environmentMaximum, 10000);
  assert.equal(explicit.registration.publicRegistrationAvailable, true);
  assert.equal(
    ready({
      ...input,
      LIMIT_USER: '10000',
      PUBLIC_REGISTRATION_ALLOWED: 'false',
    }).registration.publicRegistrationAvailable,
    false,
  );
});

test('effective ceiling never exceeds either validated value and denies unverifiable input', () => {
  assert.equal(effectiveRegistrationCapacity(9, 7), 7);
  assert.equal(effectiveRegistrationCapacity(7, 9), 7);
  assert.equal(effectiveRegistrationCapacity(7, 0), 0);
  for (const invalid of [
    undefined,
    -1,
    1.5,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    assert.equal(effectiveRegistrationCapacity(invalid, 4), undefined);
    assert.equal(effectiveRegistrationCapacity(4, invalid), undefined);
  }
});

test('emergency controls fail closed on malformed values and deny admission for write shutdown', () => {
  for (const value of ['true', 'unverified']) {
    const result = ready({
      ...production,
      LIMIT_USER: '8',
      PUBLIC_REGISTRATION_ALLOWED: 'true',
      EMERGENCY_WRITES_OFF: value,
      EMERGENCY_ADMIN_OFF: value,
    });
    assert.equal(result.availability.emergencyWritesOff, true);
    assert.equal(result.availability.emergencyAdminOff, true);
    assert.equal(result.registration.publicRegistrationAvailable, false);
    if (value === 'unverified') {
      issue(result, 'EMERGENCY_WRITES_OFF', 'invalid');
      issue(result, 'EMERGENCY_ADMIN_OFF', 'invalid');
    }
  }
});

test('separate database requirements are fatal only when selected', () => {
  const input = { ...production, DATABASE_URL: db };
  assert.equal(
    ready(input, { database: 'runtime' }).readDatabase('runtime').value.url,
    db,
  );
  const missing = parseServerConfiguration(input, { database: 'migration' });
  assert.equal(missing.status, 'invalid');
  issue(missing, 'DIRECT_DATABASE_URL', 'missing', 'fatal');
  const migration = ready(
    { ...production, DIRECT_DATABASE_URL: direct },
    { database: 'migration' },
  );
  assert.equal(migration.readDatabase('migration').value.url, direct);
  assert.equal(migration.readDatabase('runtime').status, 'unavailable');
});

test('database URLs require a PostgreSQL host and database, and hosted TLS', () => {
  for (const url of [
    'mysql://host.invalid/sample',
    'postgresql:///sample',
    'postgresql://host.invalid',
    'postgresql://host.invalid/sample',
    'postgresql://host.invalid/sample?sslmode=disable',
    'postgresql://host.invalid/sample?sslmode=require&sslmode=disable',
  ]) {
    const optional = ready({ ...production, DATABASE_URL: url });
    issue(optional, 'DATABASE_URL', 'invalid');
    assert.equal(optional.readDatabase('runtime').status, 'unavailable');
    const required = parseServerConfiguration(
      { ...production, DATABASE_URL: url },
      { database: 'runtime' },
    );
    assert.equal(required.status, 'invalid');
    issue(required, 'DATABASE_URL', 'invalid', 'fatal');
    assert(!JSON.stringify(required).includes(url));
  }
  assert.equal(
    ready(
      { ...local, DATABASE_URL: 'postgres://localhost/sample' },
      { database: 'runtime' },
    ).status,
    'ready',
  );
});

test('Supabase project URL and modern keys are role-specific and optional by default', () => {
  const input = { ...production, ...provider };
  const config = ready(input, { supabase: 'publishable' });
  assert.deepEqual(config.readSupabasePublishable().value, {
    url: provider.SUPABASE_URL,
    publishableKey: provider.SUPABASE_PUBLISHABLE_KEY,
  });
  assert.deepEqual(config.readSupabaseServer().value, {
    url: provider.SUPABASE_URL,
    secretKey: provider.SUPABASE_SECRET_KEY,
  });
  assert.equal(
    ready(
      { ...input, SUPABASE_SECRET_KEY: '' },
      { supabase: 'publishable' },
    ).readSupabaseServer().status,
    'unavailable',
  );
  for (const [role, variable, value] of [
    ['publishable', 'SUPABASE_PUBLISHABLE_KEY', 'sb_secret_wrongrole'],
    ['server', 'SUPABASE_SECRET_KEY', 'sb_publishable_wrongrole'],
    ['server', 'SUPABASE_SECRET_KEY', 'legacy-jwt-fixture'],
    ['publishable', 'SUPABASE_URL', 'http://project.invalid'],
    [
      'publishable',
      'SUPABASE_URL',
      withFixtureCredentials('https://project.invalid', 'project-sentinel'),
    ],
  ]) {
    const invalid = parseServerConfiguration(
      { ...input, [variable]: value },
      { supabase: role },
    );
    assert.equal(invalid.status, 'invalid');
    issue(invalid, variable, 'invalid', 'fatal');
    assert(!JSON.stringify(invalid).includes(value));
  }
  const missing = parseServerConfiguration(
    { ...production, SUPABASE_SECRET_KEY: provider.SUPABASE_SECRET_KEY },
    { supabase: 'server' },
  );
  assert.equal(missing.status, 'invalid');
  issue(missing, 'SUPABASE_URL', 'missing', 'fatal');
  assert.equal(
    ready(
      { ...local, ...provider, SUPABASE_URL: 'http://127.0.0.1:54321' },
      { supabase: 'publishable' },
    ).status,
    'ready',
  );
});

test('gateway stays disabled, defaults to protected limits, and accepts only tighter bounds', () => {
  assert.deepEqual(ready().administration, {
    gatewayAvailable: false,
    sessionLimits: {
      accessTokenTtlSeconds: 300,
      sessionIdleTimeoutSeconds: 900,
      sessionMaxDurationSeconds: 28800,
    },
  });
  const attempted = ready({
    ...production,
    ADMIN_GATEWAY_ENABLED: 'true',
    ADMIN_GATEWAY_PATH: pathFixture,
    ADMIN_ACCESS_TOKEN_TTL_SECONDS: '240',
    ADMIN_SESSION_IDLE_TIMEOUT_SECONDS: '600',
    ADMIN_SESSION_MAX_DURATION_SECONDS: '3600',
  });
  issue(attempted, 'ADMIN_GATEWAY_ENABLED', 'protected');
  assert.equal(attempted.administration.gatewayAvailable, false);
  assert.deepEqual(attempted.administration.sessionLimits, {
    accessTokenTtlSeconds: 240,
    sessionIdleTimeoutSeconds: 600,
    sessionMaxDurationSeconds: 3600,
  });
  assert.equal(attempted.readPrivateGatewayPath().value, pathFixture);
  for (const [variable, value] of [
    ['ADMIN_ACCESS_TOKEN_TTL_SECONDS', '301'],
    ['ADMIN_SESSION_IDLE_TIMEOUT_SECONDS', '901'],
    ['ADMIN_SESSION_MAX_DURATION_SECONDS', '28801'],
    ['ADMIN_SESSION_IDLE_TIMEOUT_SECONDS', '0'],
    ['ADMIN_SESSION_MAX_DURATION_SECONDS', '100'],
  ]) {
    const result = ready({ ...production, [variable]: value });
    assert.equal(result.administration.sessionLimits, undefined);
    assert.equal(result.administration.gatewayAvailable, false);
    issue(
      result,
      variable === 'ADMIN_SESSION_MAX_DURATION_SECONDS' && value === '100'
        ? 'ADMIN_SESSION_IDLE_TIMEOUT_SECONDS'
        : variable,
      'invalid',
    );
  }
});

test('gateway path rejects public and ambiguous routes without revealing values', () => {
  for (const path of [
    '/',
    '/Api/hidden',
    '/_next/test',
    '//hostname',
    '/fixture/../test',
    '/%2froute',
    '/route?key=secret',
    '/route\n',
  ]) {
    const result = ready({ ...production, ADMIN_GATEWAY_PATH: path });
    assert.equal(result.readPrivateGatewayPath().status, 'unavailable');
    issue(result, 'ADMIN_GATEWAY_PATH', 'invalid');
    assert(!JSON.stringify(result).includes('key=secret'));
  }
});

test('authorization fails closed independently of environment flags', () => {
  const all = {
    protectedRulesAllow: true,
    environmentAvailable: true,
    operationsEnabled: true,
    readinessVerified: true,
    marketReady: true,
    providerReady: true,
    eligible: true,
    authorized: true,
    ownerApproved: true,
  };
  assert.equal(meetsActivationPrerequisites(all), true);
  assert.equal(
    meetsActivationPrerequisites({ environmentAvailable: true }),
    false,
  );
  for (const gate of Object.keys(all)) {
    const incomplete = { ...all };
    delete incomplete[gate];
    assert.equal(meetsActivationPrerequisites(incomplete), false);
    assert.equal(
      meetsActivationPrerequisites({ ...all, [gate]: false }),
      false,
    );
    assert.equal(
      meetsActivationPrerequisites({ ...all, [gate]: 'true' }),
      false,
    );
  }
});

test('client projection and ordinary serialization never carry scoped secrets or private path', () => {
  const result = ready({
    ...production,
    ...provider,
    DATABASE_URL: db,
    DIRECT_DATABASE_URL: direct,
    ADMIN_GATEWAY_PATH: pathFixture,
  });
  const visible = projectClientConfiguration({
    ...result.application,
    database: db,
    credential: provider.SUPABASE_SECRET_KEY,
    path: pathFixture,
  });
  assert.deepEqual(visible, {
    name: local.APP_NAME,
    environment: 'production',
  });
  for (const value of [
    db,
    direct,
    pathFixture,
    provider.SUPABASE_SECRET_KEY,
    provider.SUPABASE_PUBLISHABLE_KEY,
  ]) {
    assert(!JSON.stringify(visible).includes(value));
    assert(!JSON.stringify(result).includes(value));
  }
  for (const raw of ['BAD-DSN-SENTINEL', 'sb_invalid_PROVIDER-SENTINEL']) {
    const rejected = parseServerConfiguration(
      { ...production, DATABASE_URL: raw, SUPABASE_SECRET_KEY: raw },
      { database: 'runtime', supabase: 'server' },
    );
    assert.equal(rejected.status, 'invalid');
    assert(!JSON.stringify(rejected).includes(raw));
  }
});

test('tracked example validates for local startup with credentials blank and no implied ceiling', () => {
  const sample = parseEnv(
    readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8'),
  );
  const result = ready(sample);
  assert.equal(result.registration.environmentMaximum, undefined);
  assert.equal(result.registration.publicRegistrationAvailable, false);
  assert.equal(result.administration.gatewayAvailable, false);
  assert(Object.values(result.availability).every((flag) => flag === false));
  assert.equal(result.readSupabaseServer().status, 'unavailable');
  assert.equal(result.readPrivateGatewayPath().status, 'unavailable');
});

test('profile media configuration denies cross-environment and cross-project storage', () => {
  const fixture = {
    PROFILE_MEDIA_STORAGE: 'local',
    PROFILE_MEDIA_S3_ENDPOINT: 'http://127.0.0.1:9123',
    PROFILE_MEDIA_S3_REGION: 'us-east-1',
    PROFILE_MEDIA_S3_BUCKET: 'fixture-private',
    PROFILE_MEDIA_S3_ACCESS_KEY_ID: 'fixture-key-id-only',
    PROFILE_MEDIA_S3_SECRET_ACCESS_KEY: 'synthetic-placeholder-only-value',
  };
  assert.equal(ready().readProfileMedia, undefined);
  assert.equal(
    ready({ ...local, ...fixture }).readProfileMedia?.().mode,
    'local',
  );
  assert.equal(
    ready({ ...production, ...fixture }).readProfileMedia,
    undefined,
  );
  assert.equal(
    ready({
      ...local,
      ...fixture,
      PROFILE_MEDIA_S3_ENDPOINT: 'http://private.invalid:9123',
    }).readProfileMedia,
    undefined,
  );
  const hosted = {
    ...local,
    ...fixture,
    APP_ENV: 'development',
    SUPABASE_URL: 'https://fixture.supabase.co',
    PROFILE_MEDIA_STORAGE: 'supabase',
    PROFILE_MEDIA_S3_ENDPOINT:
      'https://fixture.storage.supabase.co/storage/v1/s3',
  };
  for (const environment of ['development', 'staging', 'production']) {
    assert.equal(
      ready({ ...hosted, APP_ENV: environment }).readProfileMedia?.().mode,
      'supabase',
    );
  }
  assert.equal(
    ready({ ...hosted, APP_ENV: 'local' }).readProfileMedia,
    undefined,
  );
  assert.equal(
    ready({ ...hosted, SUPABASE_URL: 'https://other.supabase.co' })
      .readProfileMedia,
    undefined,
  );
  assert.equal(
    ready({ ...hosted, PROFILE_MEDIA_S3_SECRET_ACCESS_KEY: '' })
      .readProfileMedia,
    undefined,
  );
});

test('Development may increase the statement deadline without weakening other database limits', () => {
  const base = { APP_NAME: 'iBeseech', APP_ENV: 'development', PORT: '3000' };
  const variable = 'DEVELOPMENT_DATABASE_STATEMENT_TIMEOUT_MS';
  const result = parseServerConfiguration({ ...base, [variable]: '4000' });
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.databaseRuntimeDeadlines, {
    statementMs: 4000,
    lockMs: 250,
    idleTransactionMs: 2000,
    clientQueryMs: 4750,
  });
  for (const value of ['0', '749', '5001', '4e3']) {
    assert.equal(
      parseServerConfiguration({ ...base, [variable]: value }).status,
      'invalid',
    );
  }
  const shortHandler = parseServerConfiguration({
    ...base,
    [variable]: '4000',
    HTTP_RECEIPT_TIMEOUT_MS: '3000',
    HTTP_HANDLER_TIMEOUT_MS: '4500',
  });
  assert.equal(shortHandler.status, 'invalid');
  const local = parseServerConfiguration({
    ...base,
    APP_ENV: 'local',
    [variable]: '4000',
  });
  assert.equal(local.status, 'invalid');
  assert.ok(
    local.issues.some(
      (issue) => issue.variable === variable && issue.code === 'protected',
    ),
  );
  const fallback = parseServerConfiguration({ ...base, [variable]: '' });
  assert.equal(fallback.databaseRuntimeDeadlines.statementMs, 750);
});
