import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const route = '/auth/startup/v2';

export function installStartupReleaseLossProbe(fastify) {
  let lose = false;
  fastify.addHook('onSend', (request, reply, payload, done) => {
    if (
      !lose ||
      request.routeOptions.url !== route ||
      reply.statusCode !== 200
    ) {
      done(null, payload);
      return;
    }
    lose = false;
    reply.hijack();
    reply.raw.destroy();
  });
  return async ({
    actors,
    requestFor,
    control,
    describe,
    driver,
    photo,
    independent,
    credentials,
  }) => {
    const actor = actors[0];
    const state = async () =>
      (
        await control.query(
          `
      SELECT (SELECT coalesce(sum(requests),0)::int FROM ibeseech.discovery_query_budget WHERE account_id=$1) budget,
        (SELECT count(*)::int FROM ibeseech.discovery_exposure WHERE viewer_id=$1) impressions,
        (SELECT count(*)::int FROM ibeseech.discovery_page_snapshots WHERE viewer_id=$1) traversals,
        (SELECT count(*)::int FROM ibeseech.discovery_media_leases WHERE viewer_id=$1) grants,
        (SELECT count(*)::int FROM ibeseech.discovery_startup_receipt WHERE session_id IN
          (SELECT id FROM ibeseech.account_sessions WHERE account_id=$1)) receipts
    `,
          [actor.account],
        )
      ).rows[0];
    const initial = await state();
    const body = {
      permission: 'approximate',
      action: 'bootstrap',
      ordinal: 1,
      operationId: randomUUID(),
    };
    const send = (input = body) => requestFor(actor, 'POST', route, input);
    lose = true;
    await assert.rejects(send(), { code: 'ECONNRESET' });
    assert.equal(lose, false);
    const committed = await state();
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(initial).map((key) => [key, committed[key] - initial[key]]),
      ),
      { budget: 2, impressions: 1, traversals: 1, grants: 1, receipts: 1 },
    );
    const duplicates = await independent((other) =>
      Promise.all([send(), other(actor, 'POST', route, body)]),
    );
    for (const reply of duplicates) {
      assert.equal(reply.status, 200, JSON.stringify(describe(reply)));
      assert.equal(reply.json().outcome, 'page');
      assert(reply.body.length <= 16_384);
      assert.equal(reply.json().page.items.length, 1);
      assert(reply.json().page.nextCursor);
      assert(reply.json().grant);
    }
    assert.equal(
      duplicates[0].json().grant.url,
      duplicates[1].json().grant.url,
    );
    const restarted = await independent((other) =>
      other(actor, 'POST', route, body),
    );
    assert.equal(restarted.status, 200);
    assert.equal(restarted.json().grant?.url, duplicates[0].json().grant.url);
    assert.deepEqual(await state(), committed);
    const forged = await independent((other) =>
      other(actor, 'POST', route, { ...body, operationId: randomUUID() }),
    );
    assert.equal(forged.json().outcome, 'sequence_conflict');
    assert.deepEqual(await state(), committed);
    const { page, grant, filters } = duplicates[0].json();
    const target = page.items[0].id;
    await control.query(
      'INSERT INTO ibeseech.discovery_blocks(blocker_id,blocked_id) VALUES ($1,$2)',
      [target, actor.account],
    );
    const blocked = await independent((other) =>
      other(actor, 'POST', route, body),
    );
    assert.equal(blocked.json().outcome, 'history_unavailable');
    assert(!Object.hasOwn(blocked.json(), 'page'));
    assert.equal((await requestFor(actor, 'GET', grant.url)).status, 404);
    assert.deepEqual(await state(), committed);
    await control.query(
      'DELETE FROM ibeseech.discovery_blocks WHERE blocker_id=$1 AND blocked_id=$2',
      [target, actor.account],
    );
    const content = await requestFor(actor, 'GET', grant.url);
    assert.equal(content.status, 200);
    assert(content.body.equals(photo));
    const wrongMember = await requestFor(actors[1], 'GET', grant.url);
    assert.equal(wrongMember.status, 404);
    const next = await requestFor(actor, 'POST', '/auth/discovery/query', {
      filters,
      cursor: page.nextCursor,
      pageSize: 1,
    });
    assert.equal(next.status, 200, JSON.stringify(describe(next)));
    assert.notEqual(next.json().items[0]?.id, page.items[0].id);
    const synthetic = (
      await control.query(
        `
      SELECT s.id,s.access_digest,s.environment FROM ibeseech.account_sessions s WHERE account_id=$1
    `,
        [actor.account],
      )
    ).rows[0];
    const protectedRow = (
      await control.query(
        'SELECT operation_id,intent_digest,ordinal FROM ibeseech.discovery_startup_receipt WHERE session_id=$1',
        [synthetic.id],
      )
    ).rows[0];
    await control.query('BEGIN');
    await control.query('SET LOCAL ROLE ibeseech_runtime');
    await assert.rejects(
      control.query('UPDATE ibeseech.discovery_startup_receipt SET ordinal=3'),
      { code: '42501' },
    );
    await control.query('ROLLBACK');
    const beforeIncomplete = await state();
    await control.query('BEGIN');
    await control.query('SET LOCAL ROLE ibeseech_runtime');
    const partial = [
      actor.account,
      synthetic.id,
      synthetic.access_digest,
      synthetic.environment,
      2,
      randomUUID(),
      protectedRow.intent_digest,
    ];
    const claimed = await control.query(
      "SELECT ibeseech.begin_discovery_startup($1,$2,$3,$4,$5,$6,$7,'claim') AS result",
      partial,
    );
    assert.equal(claimed.rows[0].result.outcome, 'claimed');
    const projected = await control.query(
      'SELECT ibeseech.query_discovery_startup_page($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9) AS result',
      [...partial, JSON.stringify(filters), page.revision],
    );
    assert.equal(projected.rows[0].result.outcome, 'ok');
    assert(projected.rows[0].result.grant);
    assert.equal(projected.rows[0].result.receiptOutcome, 'page');
    await control.query('ROLLBACK');
    assert.deepEqual(await state(), beforeIncomplete);
    await control.query('BEGIN');
    await control.query('SET LOCAL ROLE ibeseech_runtime');
    const incomplete = await control.query(
      "SELECT ibeseech.begin_discovery_startup($1,$2,$3,$4,$5,$6,$7,'claim') AS result",
      partial,
    );
    assert.equal(incomplete.rows[0].result.outcome, 'claimed');
    await assert.rejects(control.query('COMMIT'), { code: '23514' });
    assert.deepEqual(await state(), beforeIncomplete);
    const duplicateFinish = await control.query(
      'SELECT ibeseech.finish_discovery_startup($1,$2,$3,$4,$5,$6,$7) AS result',
      [
        actor.account,
        synthetic.id,
        synthetic.access_digest,
        synthetic.environment,
        1,
        protectedRow.operation_id,
        protectedRow.intent_digest,
      ],
    );
    assert.equal(duplicateFinish.rows[0].result, 'conflict');

    const oldActor = { ...actor };
    const rotated = credentials.create(synthetic.id, 'access');
    await control.query('BEGIN');
    try {
      await control.query('SET LOCAL ROLE ibeseech_migrator');
      await control.query('SELECT ibeseech.lock_session_account($1)', [
        actor.account,
      ]);
      await control.query(
        'UPDATE ibeseech.account_sessions SET access_digest=$1 WHERE id=$2',
        [rotated.digest, synthetic.id],
      );
      await control.query('COMMIT');
    } catch (error) {
      await control.query('ROLLBACK');
      throw error;
    }
    actor.token = rotated.token;
    await independent(async (other) => {
      assert.equal((await other(oldActor, 'POST', route, body)).status, 401);
      const recovered = await other(actor, 'POST', route, body);
      assert.equal(recovered.json().grant?.url, grant.url);
    });
    assert.equal(
      (
        await requestFor(actor, 'POST', route, {
          ...body,
          permission: 'precise',
        })
      ).json().outcome,
      'sequence_conflict',
    );

    await control.query(
      "UPDATE ibeseech.discovery_media_leases SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [grant.url.split('/').at(-1)],
    );
    const beforeExpired = await state();
    const expired = await independent((other) =>
      other(actor, 'POST', route, body),
    );
    assert.equal(expired.status, 200);
    assert.equal(expired.json().outcome, 'page');
    assert.equal(expired.json().grant, null);
    assert.deepEqual(await state(), beforeExpired);
    assert.equal((await requestFor(actor, 'GET', grant.url)).status, 404);

    await control.query(
      "UPDATE ibeseech.discovery_startup_receipt SET recover_until=clock_timestamp()-interval '1 second' WHERE session_id=$1",
      [synthetic.id],
    );
    await control.query('SELECT ibeseech.prune_discovery_startup_recovery()');
    const nextBody = { ...body, ordinal: 2, operationId: randomUUID() };
    const abandoned = await send({ ...nextBody, action: 'abandon' });
    assert.equal(abandoned.json().outcome, 'history_unavailable');
    const afterAbandon = await state();
    const delayed = await send(nextBody);
    assert.equal(delayed.json().outcome, 'history_unavailable');
    assert.deepEqual(await state(), afterAbandon);

    const raceIntent = { ...body, ordinal: 3, operationId: randomUUID() };
    const beforeRace = await state();
    const race = await independent((other) =>
      Promise.all([send(raceIntent), other(actor, 'POST', route, raceIntent)]),
    );
    for (const reply of race) {
      assert.equal(reply.status, 200, JSON.stringify(describe(reply)));
      assert.equal(reply.json().outcome, 'page');
    }
    assert.equal(race[0].json().grant?.url, race[1].json().grant?.url);
    const afterRace = await state();
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(beforeRace).map((key) => [
          key,
          afterRace[key] - beforeRace[key],
        ]),
      ),
      { budget: 2, impressions: 1, traversals: 1, grants: 1, receipts: 0 },
    );

    const samples = [];
    const benchmarkActor = actors[1];
    let sequence = 0;
    for (const [index, strategy] of [
      'legacy',
      'context',
      'full',
      'full',
      'context',
      'legacy',
    ].entries()) {
      const roundTripDelayMs = index >= 3 ? 120 : 0;
      const cpu = process.cpuUsage();
      const rss = process.memoryUsage.rss();
      const before = performance.now();
      const steps = [];
      const run = async (method, path, input) => {
        if (roundTripDelayMs) await delay(roundTripDelayMs);
        const response = await requestFor(benchmarkActor, method, path, input);
        assert.equal(response.status, 200, JSON.stringify(describe(response)));
        steps.push(response);
        return response.json();
      };
      let locator;
      if (strategy === 'full') {
        const result = await run('POST', route, {
          ...body,
          ordinal: ++sequence,
          operationId: randomUUID(),
          filters: { age: [18, 120] },
        });
        locator = result.grant.url;
      } else {
        if (strategy === 'legacy') {
          await run('POST', '/auth/session/restore');
          await run('GET', '/auth/member/location');
          await run('GET', '/auth/discovery/capabilities');
        } else {
          await run('POST', '/auth/startup/v1', {
            locationPermission: 'approximate',
          });
        }
        const profile = (
          await run('POST', '/auth/discovery/query', {
            pageSize: 1,
            filters: { age: [18, 120] },
          })
        ).items[0];
        const mediaId = profile.media.find(({ kind }) => kind === 'photo').id;
        locator = (
          await run('POST', '/auth/discovery/media', {
            memberId: profile.id,
            mediaId,
          })
        ).url;
      }
      if (roundTripDelayMs) await delay(roundTripDelayMs);
      const bytes = await requestFor(benchmarkActor, 'GET', locator);
      assert.equal(bytes.status, 200);
      assert(bytes.body.equals(photo));
      steps.push(bytes);
      samples.push({
        strategy,
        roundTripDelayMs,
        cpu: process.cpuUsage(cpu),
        rssDelta: process.memoryUsage.rss() - rss,
        elapsedMs: performance.now() - before,
        requests: steps.length,
        bodyBytes: steps.reduce(
          (total, response) => total + response.body.length,
          0,
        ),
        sql: steps.map(describe),
      });
    }
    await independent(async (legacy) => {
      const old = await legacy(benchmarkActor, 'POST', '/auth/session/restore');
      assert.equal(old.status, 200);
      const location = await legacy(
        benchmarkActor,
        'GET',
        '/auth/member/location',
      );
      assert.equal(location.status, 200);
      const results = await legacy(
        benchmarkActor,
        'POST',
        '/auth/discovery/query',
        { pageSize: 1, filters: { age: [18, 120] } },
      );
      assert.equal(results.status, 200);
      const first = results.json().items[0];
      const media = first.media.find(({ kind }) => kind === 'photo').id;
      const issue = await legacy(
        benchmarkActor,
        'POST',
        '/auth/discovery/media',
        { memberId: first.id, mediaId: media },
      );
      assert.equal(issue.status, 200);
      assert(
        (await legacy(benchmarkActor, 'GET', issue.json().url)).body.equals(
          photo,
        ),
      );
    }, true);
    await control.query(
      "UPDATE ibeseech.account_sessions SET state='REVOKED',sealed_provider=NULL,revoked_at=clock_timestamp() WHERE id=$1",
      [synthetic.id],
    );
    await independent(async (other) => {
      assert.equal((await other(actor, 'POST', route, body)).status, 401);
      assert.equal((await other(actor, 'GET', grant.url)).status, 401);
    });
    return {
      committed,
      blockRecovery: true,
      credentialSupersession: true,
      revocation: true,
      build19Compatible: true,
      concurrentRecovery: duplicates.map(describe),
      concurrentFresh: race.map(describe),
      pool: driver.summary(),
      samples,
      sameLease: true,
      wrongMemberStatus: wrongMember.status,
      continuationStatus: next.status,
      abandoned: true,
      restarted: true,
      pendingGuard: true,
      expiredGrant: true,
    };
  };
}
