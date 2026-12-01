import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createApiApplication } from '../dist/bootstrap.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import {
  ageOn,
  draftView,
  parseDraftMutation,
} from '../dist/auth/onboarding-drafts.js';
import { versionPayload } from '../dist/version.js';
import { fixtureConfig } from './fixtures/password-fixture.mjs';

const now = new Date('2026-03-01T00:00:00Z');
const edit = (field, value, extra = {}) => ({
  operationId: randomUUID(),
  revision: 0,
  version: 1,
  field,
  value,
  ...extra,
});

test('age uses server UTC dates, rejects impossible dates and handles leap-day birthdays', () => {
  assert.equal(ageOn('2008-02-29', new Date('2026-02-28T23:59:59Z')), 17);
  assert.equal(ageOn('2008-02-29', now), 18);
  assert.equal(ageOn('2008-03-02', now), 17);
  assert.equal(ageOn('2007-02-29', now), null);
  assert.equal(ageOn('2026-03-02', now), null);
  assert.equal(ageOn('1900-01-01', now), 126);
  assert.throws(
    () => parseDraftMutation(edit('birthDate', '2009-03-01'), now),
    { code: 'ONBOARDING_AGE_REQUIRED' },
  );
});

test('only declared fields can change and publication remains blocked after answering every question', () => {
  assert.deepEqual(parseDraftMutation(edit('religion', null)).patch, {
    religion: null,
  });
  assert.throws(() => parseDraftMutation(edit('firstName', null)), {
    code: 'VALIDATION_FAILED',
  });
  assert.throws(() => parseDraftMutation(edit('datingPreference', 'invalid')), {
    code: 'VALIDATION_FAILED',
  });
  for (const field of [
    'accountId',
    'eligible',
    'genderIdentity',
    'verification',
    'datingLocation',
  ]) {
    assert.throws(() => parseDraftMutation(edit(field, 'synthetic')), {
      code: 'VALIDATION_FAILED',
    });
  }
  assert.throws(
    () => parseDraftMutation(edit('firstName', 'A', { version: 0 })),
    { code: 'VALIDATION_FAILED' },
  );
  const payload = edit('firstName', 'Synthetic');
  assert.equal(
    parseDraftMutation(payload).fingerprint,
    parseDraftMutation(payload).fingerprint,
  );
  const first = draftView(0, {}, now);
  const complete = draftView(
    1,
    Object.fromEntries(
      first.fields.map(({ key, required }) => [
        key,
        key === 'birthDate' ? '2008-02-29' : required ? 'synthetic' : null,
      ]),
    ),
    now,
  );
  assert.equal(complete.progress.nextField, null);
  assert.equal(complete.progress.discoveryEligible, false);
  assert.deepEqual(complete.progress.pendingStages, [
    'location',
    'media',
    'verification',
    'review',
  ]);
});

test('version is public without database work and reports only trusted Development revisions', async (t) => {
  const config = readApiConfiguration({
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3100',
  });
  const expected = {
    application: 'iBeseech',
    version: 1,
    build: 1,
    environment: 'local',
  };
  const app = await createApiApplication(config, async () => ({
    client: {
      $queryRaw() {
        throw new Error('unexpected query');
      },
    },
    async close() {},
  }));
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  const first = await http.inject('/version');
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json(), expected);
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.deepEqual((await http.inject('/version')).json(), expected);
  assert.equal(
    (await http.inject({ method: 'POST', url: '/version' })).statusCode,
    404,
  );
  const commit = 'a'.repeat(40);
  const hosted = {
    RENDER: 'true',
    RENDER_SERVICE_TYPE: 'web',
    RENDER_EXTERNAL_HOSTNAME: 'ibeseech-api-dev.onrender.com',
    RENDER_GIT_COMMIT: commit,
  };
  const development = {
    ...config,
    environment: 'development',
    listenerHost: '0.0.0.0',
  };
  assert.equal(versionPayload(development, hosted).gitRevision, commit);
  assert.equal(
    versionPayload(development, { ...hosted, RENDER_GIT_COMMIT: 'malformed' })
      .gitRevision,
    undefined,
  );
  assert.equal(versionPayload(config, hosted).gitRevision, undefined);
});

test('authenticated onboarding forwards only the verified owner session and never accepts an account selector', async (t) => {
  const queries = [];
  const owner = {
    accountId: randomUUID(),
    id: randomUUID(),
    accessDigest: 'a'.repeat(64),
    environment: 'local',
  };
  const configuration = readApiConfiguration(fixtureConfig);
  const app = await createApiApplication(
    configuration,
    async () => ({
      client: {
        async $queryRaw(_, ...parameters) {
          queries.push(parameters);
          return [
            {
              result: {
                outcome: 'ok',
                revision: 1,
                answers: { firstName: 'Synthetic' },
              },
            },
          ];
        },
      },
      async close() {},
    }),
    undefined,
    {
      configuration: fixtureConfig,
      sessions: {
        async onboardingOwner() {
          return owner;
        },
      },
    },
  );
  t.after(() => app.close());
  const http = app.getHttpAdapter().getInstance();
  assert.equal((await http.inject('/auth/onboarding')).statusCode, 401);
  assert.equal(queries.length, 0);
  const headers = { authorization: 'Bearer ' + 'x'.repeat(80) };
  const result = await http.inject({
    method: 'POST',
    url: '/auth/onboarding',
    headers,
    payload: edit('firstName', 'Synthetic'),
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.json().progress.discoveryEligible, false);
  assert.deepEqual(queries[0].slice(0, 3), [
    owner.accountId,
    owner.id,
    owner.accessDigest,
  ]);
  const wrong = await http.inject({
    method: 'POST',
    url: '/auth/onboarding',
    headers,
    payload: edit('firstName', 'Synthetic', { accountId: randomUUID() }),
  });
  assert.equal(wrong.statusCode, 400);
  assert.equal(queries.length, 1);
});
