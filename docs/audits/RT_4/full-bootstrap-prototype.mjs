// Loaded only by the disposable startup audit. Never registered by the API.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { httpResourceDefaults } from '@ibeseech/configuration/server';

export const fullStartupPath = '/auth/isolated-startup/full';
export const boundedStartupPath = '/auth/isolated-startup/bounded';
const limit = 16_384;
const escape = (status, code) =>
  Object.assign(new Error(code), { statusCode: status });

export function mountFullStartup(
  fastify,
  options,
  path = fullStartupPath,
  responseLimit = limit,
) {
  const {
    controller,
    authentication,
    prisma,
    discoveryModule,
    ProfileMedia,
    OnboardingDrafts,
    key,
    normalizeError,
  } = options;
  const attempted = new Set();
  const bounded = (response) => {
    if (Buffer.byteLength(JSON.stringify(response)) > responseLimit)
      throw escape(413, 'envelope limit');
    return response;
  };
  let active = 0;
  fastify.post(path, { bodyLimit: 8192 }, async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    const deadline =
      performance.now() + httpResourceDefaults.HTTP_HANDLER_TIMEOUT_MS;
    const assertOpen = () => {
      if (reply.sent || reply.raw.destroyed || performance.now() >= deadline)
        throw escape(503, 'interrupted');
    };
    if (active >= 4)
      return reply.code(429).send({ code: 'RATE_LIMIT_EXCEEDED' });
    active++;
    try {
      const { operationId, locationPermission, query } = request.body ?? {};
      if (
        Object.keys(request.body ?? {}).length !== 3 ||
        typeof operationId !== 'string' ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(operationId)
      )
        throw escape(422, 'invalid intent');
      const input = discoveryModule.parseDiscoveryQuery(query);
      if (input.cursor || input.detailId || input.omit?.length || input.live)
        throw escape(422, 'initial page only');
      // Run the real context handler, including its validation, budgets and final fence.
      const context = await controller.startupContext(
        { locationPermission },
        request,
        reply,
      );
      assertOpen();
      if (
        context.session.routing !== 'member_eligible' ||
        context.location?.outcome !== 'ok' ||
        !context.capabilities?.locationReady ||
        context.capabilities.policy?.status !== 'enabled'
      )
        return bounded({ version: 2, context, outcome: 'context_only' });

      const intent = context.session.sessionId + ':' + operationId;
      if (attempted.has(intent)) throw escape(409, 'attempt already used');
      if (attempted.size >= 256) throw escape(429, 'attempt table full');
      // The disposable server never forgets an admitted attempt. A serving
      // version needs a durable retry decision across workers and restarts.
      attempted.add(intent);
      const token = request.headers.authorization.slice(7);
      const owner = await authentication.sessions.realtimeAdmissionOwner(token);
      assertOpen();
      if (
        owner.id !== context.session.sessionId ||
        owner.accountId !== context.session.accountId
      )
        throw escape(401, 'authority changed');

      const response = await prisma.$transaction(
        async (tx) => {
          const discovery = new discoveryModule.DiscoveryService(() => tx, key);
          const filters = { ...input.filters };
          const age = context.capabilities.policy.filters?.find(
            ({ filterId }) => filterId === 'age',
          );
          if (
            filters.age === undefined &&
            age?.enabled &&
            age.allowedTiers.includes(context.capabilities.tier)
          ) {
            authentication.limits?.consume(
              'onboarding',
              'identity',
              owner.accountId,
            );
            const onboarding = new OnboardingDrafts(() => tx, 'audit-fixture');
            const saved = await onboarding.datingPreferences(owner);
            assertOpen();
            const range = saved.preferences?.ageRange;
            if (Array.isArray(range)) {
              const [low, high] = range;
              if (
                Number.isInteger(low) &&
                Number.isInteger(high) &&
                low >= 18 &&
                low <= 120 &&
                high >= low
              )
                filters.age = [low, Math.min(high, 120)];
            }
          }
          authentication.limits?.consume(
            'discovery',
            'identity',
            owner.accountId,
          );
          const page = await discovery.query(owner, { ...input, filters });
          assertOpen();
          if (page.revision !== context.capabilities.revision)
            throw escape(409, 'policy changed');

          let grant = null;
          const first = page.items[0];
          const photo = first?.media?.find(({ kind }) => kind === 'photo');
          if (photo) {
            authentication.limits?.consume(
              'discovery',
              'identity',
              owner.accountId,
            );
            const media = new ProfileMedia(() => tx, {});
            try {
              // No storage access in the transaction. Grant authorization is still
              // distinct from the live redemption by the ordinary content endpoint.
              grant = await media.discoveryRead(
                owner,
                first.id,
                photo.id,
                input.selectedSlot,
              );
            } finally {
              await media.onApplicationShutdown();
            }
          }
          assertOpen();
          return bounded({
            version: 2,
            context,
            outcome: 'page',
            page,
            grant,
            filters,
          });
        },
        { isolationLevel: 'ReadCommitted' },
      );
      assertOpen();
      return response;
    } catch (error) {
      if (reply.sent || reply.raw.destroyed) return;
      if (error.statusCode)
        return reply.code(error.statusCode).send({
          code:
            {
              401: 'AUTHENTICATION_REQUIRED',
              409: 'CONFLICT',
              413: 'PAYLOAD_TOO_LARGE',
              422: 'VALIDATION_FAILED',
              429: 'RATE_LIMIT_EXCEEDED',
              503: 'SERVICE_UNAVAILABLE',
            }[error.statusCode] ?? 'SERVICE_UNAVAILABLE',
        });
      const safe = normalizeError(error, request.id);
      if (safe.retryAfterSeconds)
        reply.header('retry-after', String(safe.retryAfterSeconds));
      return reply.code(safe.statusCode).send(safe);
    } finally {
      active--;
    }
  });
}

async function measureGrantAuthority({
  actor,
  page,
  requestFor,
  control,
  describe,
  switchRestObservation,
}) {
  const profile = page.items[0];
  const body = {
    memberId: profile.id,
    mediaId: profile.media.find(({ kind }) => kind === 'photo').id,
  };
  const outcomes = [];
  for (const observed of [false, true, true, false]) {
    switchRestObservation(observed);
    await control.query('BEGIN');
    let held = true;
    let pending;
    try {
      await control.query('SET LOCAL ROLE ibeseech_migrator');
      await control.query('SELECT ibeseech.lock_session_account($1)', [
        actor.account,
      ]);
      pending = Promise.all(
        Array.from({ length: 2 }, () =>
          requestFor(actor, 'POST', '/auth/discovery/media', body),
        ),
      );
      await delay(100);
      const { rows } = await control.query(`
        SELECT count(*)::int AS waiting FROM pg_catalog.pg_locks wanted
        JOIN pg_catalog.pg_locks held USING (locktype, database, classid, objid, objsubid)
        WHERE held.locktype='advisory' AND held.pid=pg_backend_pid() AND held.granted AND NOT wanted.granted
      `);
      assert(
        rows[0].waiting > 0,
        'Must verify real contention against the exact held lock',
      );
      await control.query('ROLLBACK');
      held = false;
      const pair = (await pending).map(describe);
      for (const event of pair) {
        assert.equal(event.status, 200);
        assert(
          event.statements.some(
            (sql) =>
              sql.operation ===
              (observed ? 'observe_session_access' : 'read_sessions'),
          ),
        );
        assert(
          event.statements.some(
            (sql) => sql.operation === 'discovery_media_issue',
          ),
        );
      }
      outcomes.push({ observed, waiting: rows[0].waiting, pair });
    } finally {
      if (held) await control.query('ROLLBACK');
      if (pending) await Promise.allSettled([pending]);
      switchRestObservation(false);
    }
  }
  return outcomes;
}

export async function benchmarkFullStartup({
  actors,
  requestFor,
  describe,
  control,
  photo,
  driver,
  switchRestObservation,
}) {
  const readState = async (actor) =>
    (
      await control.query(
        `
      SELECT
        (SELECT coalesce(sum(requests),0)::int FROM ibeseech.discovery_query_budget WHERE account_id=$1) AS budget,
        (SELECT count(*)::int FROM ibeseech.discovery_exposure WHERE viewer_id=$1) AS impressions,
        (SELECT count(*)::int FROM ibeseech.discovery_media_leases WHERE viewer_id=$1) AS leases
    `,
        [actor.account],
      )
    ).rows[0];

  const candidates = actors.slice(0, 2);
  const samples = [];
  const run = async (actor, strategy, extraRoundTripMs) => {
    const start = performance.now();
    const cpuStart = process.cpuUsage();
    const rssStart = process.memoryUsage.rss();
    const steps = [];
    const invoke = async (method, path, body) => {
      if (extraRoundTripMs) await delay(extraRoundTripMs);
      const result = await requestFor(actor, method, path, body);
      steps.push(result);
      assert.equal(
        result.status,
        200,
        JSON.stringify({ strategy, ...describe(result) }),
      );
      return result;
    };
    const query = { pageSize: 1, filters: { age: [18, 120] }, live: false };
    let page;
    let grant;
    let metadata;
    if (strategy === 'full') {
      metadata = await invoke('POST', fullStartupPath, {
        locationPermission: 'approximate',
        operationId: randomUUID(),
        query,
      });
      const parsed = metadata.json();
      assert.equal(parsed.outcome, 'page');
      ({ page, grant } = parsed);
      assert(metadata.body.length <= limit);
    } else {
      metadata = await invoke('POST', '/auth/startup/v1', {
        locationPermission: 'approximate',
      });
      const parsed = metadata.json();
      assert.equal(parsed.session.routing, 'member_eligible');
      assert(parsed.capabilities.locationReady);
      page = (await invoke('POST', '/auth/discovery/query', query)).json();
      const first = page.items[0];
      grant = (
        await invoke('POST', '/auth/discovery/media', {
          memberId: first.id,
          mediaId: first.media.find(({ kind }) => kind === 'photo').id,
        })
      ).json();
    }
    assert.equal(page.items.length, 1);
    assert(
      page.nextCursor,
      'A multi-candidate fixture must preserve a continuation cursor',
    );
    assert(page.items[0].media.some(({ id }) => id === grant.id));
    const bytes = await invoke('GET', grant.url);
    assert(bytes.body.equals(photo));
    return {
      strategy,
      extraRoundTripMs,
      totalMs: performance.now() - start,
      metadataBytes: metadata.body.length,
      requests: steps.length,
      inboundBytes: steps.reduce((sum, step) => sum + step.body.length, 0),
      firstAttempt: true,
      processCpu: process.cpuUsage(cpuStart),
      rssDelta: process.memoryUsage.rss() - rssStart,
      stages: steps.map(describe),
    };
  };
  // Interleave strategies and actors so each strategy serves equivalent policy
  // and fresh traversal cost. The second cohort adds symmetric client delay.
  for (const extraRoundTripMs of [0, 120]) {
    for (let i = 0; i < 2; i++) {
      const pair = i % 2 ? ['full', 'context'] : ['context', 'full'];
      for (const strategy of pair) {
        const actor = candidates[i % candidates.length];
        const before = await readState(actor);
        samples.push(await run(actor, strategy, extraRoundTripMs));
        const after = await readState(actor);
        assert.equal(after.impressions - before.impressions, 1);
      }
    }
  }

  const actor = candidates[0];
  const savedAge = [30, 45];
  const preferences = await requestFor(
    actor,
    'GET',
    '/auth/onboarding/preferences',
  );
  assert.equal(preferences.status, 200);
  const { revision, policy } = preferences.json();
  const stored = await requestFor(
    actor,
    'POST',
    '/auth/onboarding/preferences',
    {
      operationId: randomUUID(),
      revision,
      version: policy.version,
      field: 'ageRange',
      value: savedAge,
    },
  );
  assert.equal(stored.status, 200);
  assert.deepEqual(stored.json().preferences.ageRange, savedAge);
  const operationId = randomUUID();
  const body = {
    locationPermission: 'approximate',
    operationId,
    query: { pageSize: 1, filters: {}, live: false },
  };
  const first = await requestFor(actor, 'POST', fullStartupPath, body);
  assert.equal(first.status, 200);
  assert.deepEqual(first.json().filters.age, savedAge);
  const page = first.json().page;
  const continued = await requestFor(actor, 'POST', '/auth/discovery/query', {
    ...body.query,
    filters: first.json().filters,
    cursor: page.nextCursor,
  });
  assert.equal(continued.status, 200);
  assert.notEqual(continued.json().items[0]?.id, page.items[0].id);
  const afterFirst = await readState(actor);
  const changedWindow = await requestFor(
    actor,
    'POST',
    '/auth/discovery/query',
    {
      ...body.query,
      filters: first.json().filters,
      cursor: page.nextCursor,
      pageSize: 2,
    },
  );
  assert.equal(changedWindow.status, 400);
  assert.equal(changedWindow.json().code, 'VALIDATION_FAILED');
  assert.deepEqual(await readState(actor), afterFirst);
  const replay = await requestFor(actor, 'POST', fullStartupPath, body);
  assert.equal(replay.status, 409);
  assert.deepEqual(await readState(actor), afterFirst);
  const crossAccount = await requestFor(
    actors[1],
    'GET',
    first.json().grant.url,
  );
  assert(crossAccount.status >= 400);
  const invalid = await requestFor(actor, 'POST', fullStartupPath, {
    ...body,
    operationId: randomUUID(),
    query: { ...body.query, cursor: page.nextCursor },
  });
  assert.equal(invalid.status, 422);
  assert.deepEqual(await readState(actor), afterFirst);
  const oversized = await requestFor(actor, 'POST', boundedStartupPath, {
    ...body,
    operationId: randomUUID(),
  });
  assert.equal(oversized.status, 413);
  assert.deepEqual(await readState(actor), afterFirst);

  const restObservation = await measureGrantAuthority({
    actor,
    page,
    requestFor,
    control,
    describe,
    switchRestObservation,
  });
  return {
    samples,
    restObservation,
    pool: driver.summary(),
    replayStatus: replay.status,
    continuation: true,
    savedAgeApplied: true,
    changedWindowStatus: changedWindow.status,
    crossAccountStatus: crossAccount.status,
    invalidStatus: invalid.status,
    oversizedStatus: oversized.status,
    rollbackPreservedAccounting: true,
  };
}
