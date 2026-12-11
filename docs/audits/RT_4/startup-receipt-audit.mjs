import assert from 'node:assert/strict';

const queryRoute = '/auth/discovery/query';

// Installed only in the loopback, disposable FoundationAdapter audit.
export function installReceiptLossProbe(fastify) {
  let discardResponse = false;
  let discarded = 0;
  fastify.addHook('onSend', (request, reply, payload, done) => {
    if (!discardResponse || request.routeOptions.url !== queryRoute) {
      done(null, payload);
      return;
    }
    // The real route has already finished its protected SQL and serialized
    // its response. Close deliberately before any response body reaches Node.
    discardResponse = false;
    assert.equal(reply.statusCode, 200);
    discarded++;
    reply.hijack();
    reply.raw.destroy();
  });
  return async ({ actor, requestFor, control }) => {
    const state = async () =>
      (
        await control.query(
          `
        SELECT
          (SELECT coalesce(sum(requests),0)::int FROM ibeseech.discovery_query_budget WHERE account_id=$1) AS budget,
          (SELECT count(*)::int FROM ibeseech.discovery_exposure WHERE viewer_id=$1) AS impressions,
          (SELECT count(*)::int FROM ibeseech.discovery_page_snapshots WHERE viewer_id=$1) AS traversals
      `,
          [actor.account],
        )
      ).rows[0];
    const delta = (from, to) => ({
      budget: to.budget - from.budget,
      impressions: to.impressions - from.impressions,
      traversals: to.traversals - from.traversals,
    });

    const body = { pageSize: 1, filters: { age: [18, 120] } };
    const initial = await state();
    discardResponse = true;
    await assert.rejects(requestFor(actor, 'POST', queryRoute, body), {
      code: 'ECONNRESET',
    });
    assert.equal(discarded, 1);
    const lost = await state();
    const retry = await requestFor(actor, 'POST', queryRoute, body);
    assert.equal(retry.status, 200);
    assert.equal(retry.json().items.length, 1);
    assert.equal(typeof retry.json().nextCursor, 'string');
    const repeated = await state();
    const lostResponse = delta(initial, lost);
    const repeatedRequest = delta(lost, repeated);
    assert.deepEqual(lostResponse, {
      budget: 1,
      impressions: 1,
      traversals: 1,
    });
    assert.deepEqual(repeatedRequest, lostResponse);
    return {
      transport: 'ECONNRESET',
      retryStatus: retry.status,
      lostResponse,
      repeatedRequest,
    };
  };
}
