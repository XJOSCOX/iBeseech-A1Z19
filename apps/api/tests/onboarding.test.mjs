import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { createApiApplication } from '../dist/bootstrap.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import {
  ageOn,
  draftView,
  OnboardingDrafts,
  parseDatingPreferenceMutation,
  parseDraftMutation,
} from '../dist/auth/onboarding-drafts.js';
import { versionPayload } from '../dist/version.js';
import { fixtureConfig } from './fixtures/password-fixture.mjs';

const now = new Date('2026-03-01T00:00:00Z');
const fields = [
  { key: 'firstName', max: 80, required: true },
  { key: 'birthDate', max: 10, required: true },
  { key: 'religion', max: 100, required: false },
];
const edit = (field, value, extra = {}) => ({
  operationId: randomUUID(),
  revision: 0,
  version: 1,
  field,
  value,
  ...extra,
});

test('profile privacy keeps legacy writes compatible and forwards only explicit outbound changes', async () => {
  const owner = {
    accountId: randomUUID(),
    id: randomUUID(),
    accessDigest: 'fixture',
    environment: 'local',
  };
  const existing = {
    version: 1,
    revision: 4,
    operationId: randomUUID(),
    mode: 'standard',
    verifiedOnly: true,
    paused: false,
    shown: [],
  };
  const received = [];
  let outcome = 'ok';
  const service = new OnboardingDrafts(() => ({
    async $queryRaw(_parts, ...args) {
      received.push(JSON.parse(args[5]));
      return [
        {
          result: {
            outcome,
            resultsIdentityOnly: true,
            verifiedOnly: true,
            revision: 5,
          },
        },
      ];
    },
  }));
  assert.equal(
    (await service.privacy(owner, existing, true, true)).resultsIdentityOnly,
    true,
  );
  assert.deepEqual(received[0], existing);
  await service.privacy(
    owner,
    { ...existing, resultsIdentityOnly: false },
    true,
    true,
  );
  assert.equal(received[1].resultsIdentityOnly, false);
  outcome = 'verification_required';
  await assert.rejects(
    service.privacy(
      owner,
      { ...existing, resultsIdentityOnly: true },
      true,
      true,
    ),
    {
      code: 'FORBIDDEN_OPERATION',
    },
  );
});

test('age uses server UTC dates, rejects impossible dates and handles leap-day birthdays', () => {
  assert.equal(ageOn('2008-02-29', new Date('2026-02-28T23:59:59Z')), 17);
  assert.equal(ageOn('2008-02-29', now), 18);
  assert.equal(ageOn('2008-03-02', now), 17);
  assert.equal(ageOn('2007-02-29', now), null);
  assert.equal(ageOn('2026-03-02', now), null);
  assert.equal(ageOn('1900-01-01', now), 126);
});

test('validates the mutation envelope and projects only the server-provided field policy', () => {
  assert.deepEqual(parseDraftMutation(edit('religion', null)).patch, {
    religion: null,
  });
  assert.deepEqual(parseDraftMutation(edit('firstName', ' Synthetic ')).patch, {
    firstName: 'Synthetic',
  });
  assert.throws(() => parseDraftMutation(edit('firstName', 42)), {
    code: 'VALIDATION_FAILED',
  });
  assert.throws(
    () => parseDraftMutation(edit('firstName', 'x' + String.fromCharCode(0))),
    {
      code: 'VALIDATION_FAILED',
    },
  );
  assert.throws(
    () => parseDraftMutation(edit('firstName', 'A', { version: 0 })),
    { code: 'VALIDATION_FAILED' },
  );
  const complete = draftView(
    3,
    { birthDate: '2008-02-29', firstName: 'Synthetic', religion: null },
    fields,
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

test('dating preference mutations use a bounded envelope without a caller-selected owner', () => {
  const body = edit('radius', 25);
  assert.deepEqual(parseDatingPreferenceMutation(body), {
    operationId: body.operationId,
    field: 'radius',
    version: 1,
    revision: 0,
    payload: '25',
  });
  for (const rejected of [
    { ...body, field: 'radius.invalid' },
    { ...body, field: 'manualCity' },
    { ...body, field: 'city' },
    { ...body, field: 'citySearch' },
    { ...body, accountId: randomUUID() },
    { ...body, value: 'x'.repeat(1025) },
    { ...body, revision: -1 },
  ]) {
    assert.throws(() => parseDatingPreferenceMutation(rejected), {
      code: 'VALIDATION_FAILED',
    });
  }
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
    build: 18,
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
  let outcome = 'ok';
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
                outcome,
                revision: 1,
                answers: { firstName: 'Synthetic' },
                fields,
                missingRequired: ['birthDate'],
                photoCount: 2,
                minPhotos: 2,
                datingCity: null,
                datingRegionCode: null,
                locationReady: false,
                ready: false,
                completed: false,
                reviewToken: 'b'.repeat(64),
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
    payload: edit('firstName', 'Synthetic', { configurationRevision: 12 }),
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.json().progress.discoveryEligible, false);
  assert.deepEqual(queries[0].slice(1, 4), [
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
  assert.equal(queries[0][0], false);
  assert.equal(queries[0].length, 19);
  assert.equal(queries[0][9], 12);
  for (const [rejected, statusCode] of [
    ['invalid', 400],
    ['age_required', 400],
    ['conflict', 409],
  ]) {
    outcome = rejected;
    const response = await http.inject({
      method: 'POST',
      url: '/auth/onboarding',
      headers,
      payload: edit('firstName', 'Synthetic'),
    });
    assert.equal(response.statusCode, statusCode);
  }

  outcome = 'ok';
  assert.equal((await http.inject('/auth/onboarding/review')).statusCode, 401);
  const reviewed = await http.inject({
    url: '/auth/onboarding/review',
    headers: { ...headers, 'x-ibeseech-profile-catalog': '2' },
  });
  assert.equal(reviewed.statusCode, 200);
  assert.equal(reviewed.headers['cache-control'], 'no-store');
  assert.equal(reviewed.json().ready, false);
  assert.equal(reviewed.json().locationReady, false);
  assert.equal(reviewed.json().draft.progress.discoveryEligible, false);
  assert.equal(queries.at(-1)[0], true);
  assert.deepEqual(queries.at(-1).slice(1, 7), [
    owner.accountId,
    owner.id,
    owner.accessDigest,
    'local',
    null,
    null,
  ]);
  const queryCount = queries.length;
  const submit = (payload) =>
    http.inject({
      method: 'POST',
      url: '/auth/onboarding/review',
      headers,
      payload,
    });
  assert.equal((await submit({ reviewToken: 'bad' })).statusCode, 400);
  assert.equal(
    (await submit({ reviewToken: 'b'.repeat(64), completed: true })).statusCode,
    400,
  );
  assert.equal(queries.length, queryCount);
  outcome = 'conflict';
  assert.equal(
    (await submit({ reviewToken: reviewed.json().reviewToken })).statusCode,
    409,
  );
  assert.equal(queries.at(-1).at(-1), reviewed.json().reviewToken);
});

test('shared location routes authorize the owner and keep proof payloads and outcomes bounded', async (t) => {
  const owner = {
    accountId: randomUUID(),
    id: randomUUID(),
    accessDigest: 'fixture',
    environment: 'local',
  };
  const received = [];
  const application = await createApiApplication(
    readApiConfiguration(fixtureConfig),
    async () => ({
      client: {
        async $queryRaw(_query, ...values) {
          received.push(values);
          return [
            {
              result: {
                outcome: 'ok',
                location: {
                  current: { state: 'saved' },
                  refresh: { manual: { outcome: 'ok' } },
                },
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
  t.after(() => application.close());
  const http = application.getHttpAdapter().getInstance();
  assert.equal(
    (await http.inject('/auth/member/location/export')).statusCode,
    401,
  );
  assert.equal(received.length, 0);
  const headers = { authorization: 'Bearer ' + 'x'.repeat(80) };
  for (const url of [
    '/auth/onboarding/location',
    '/auth/member/location',
    '/auth/member/location/export',
  ]) {
    const response = await http.inject({ url, headers });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.json().location.current.state, 'saved');
    assert.equal(
      response.json().observationProtocol,
      url.endsWith('/export') ? undefined : 3,
    );
    assert.deepEqual(received.at(-1).slice(0, 4), [
      owner.accountId,
      owner.id,
      owner.accessDigest,
      owner.environment,
    ]);
  }
  const request = {
    action: 'submit',
    operationId: randomUUID(),
    value: {
      challenge: randomUUID(),
      fixAgeMs: 241,
      accuracyMetres: 60,
      latitudeE5: 3027000,
      longitudeE5: -9774000,
    },
  };
  const denied = await http.inject({
    method: 'POST',
    url: '/auth/onboarding/location',
    headers,
    payload: { ...request, value: { ...request.value, ownerId: randomUUID() } },
  });
  assert.equal(denied.statusCode, 400);
  assert.equal(received.length, 3);
  const accepted = await http.inject({
    method: 'POST',
    url: '/auth/member/location',
    headers,
    payload: request,
  });
  assert.equal(accepted.statusCode, 200);
  assert.equal(received.at(-1)[5], request.operationId);
  assert.equal(received.at(-1)[6], request.action);
  assert.deepEqual(JSON.parse(received.at(-1)[7]), request.value);
  const envelope = (action, value) =>
    http.inject({
      method: 'POST',
      url: '/auth/member/location',
      headers,
      payload: { action, operationId: request.operationId, value },
    });
  assert.equal(
    (
      await envelope('challengeObservation', {
        precision: 'precise',
        renew: false,
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await envelope('challengeObservation', {
        precision: 'precise',
        renew: false,
        intent: 'recovery',
      })
    ).statusCode,
    400,
  );
  const challenge = await envelope('challengeObservation', {
    precision: 'precise',
    renew: false,
    intent: 'automatic',
  });
  assert.equal(challenge.statusCode, 200);
  assert.equal(challenge.json().observationProtocol, 3);
  assert.equal(received.at(-1)[6], 'challengeObservation');
  assert.equal(
    (await envelope('submitObservation', request.value)).statusCode,
    400,
  );
  assert.equal(
    (
      await envelope('submitObservation', {
        ...request.value,
        latitudeE5: 3027050,
        longitudeE5: -9774150,
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await envelope('downgrade', { sessionId: randomUUID() })).statusCode,
    400,
  );
  assert.equal((await envelope('downgrade', {})).statusCode, 200);
});
