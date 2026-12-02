import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  DiscoveryService,
  parseDiscoveryCitySearch,
  parseDiscoveryQuery,
  parseDiscoverySavedFilter,
  parseSelectedLocations,
} from '../dist/discovery/discovery-service.js';

const owner = {
  accountId: randomUUID(),
  id: randomUUID(),
  accessDigest: 'v1.' + '1'.repeat(64),
  environment: 'local',
};

test('discovery request validation rejects arbitrary fields and locations', () => {
  assert.deepEqual(parseDiscoveryQuery({ filters: {}, pageSize: 10 }), {
    filters: {},
    pageSize: 10,
    selectedSlot: null,
    detailId: null,
    cursor: null,
  });
  assert.throws(() => parseDiscoveryQuery({ filters: {}, pageSize: 21 }));
  assert.throws(() =>
    parseDiscoveryQuery({ filters: {}, coordinates: [0, 0] }),
  );
  assert.throws(() =>
    parseSelectedLocations({ operationId: randomUUID(), cityIds: [-1] }),
  );
  assert.deepEqual(
    parseSelectedLocations({ operationId: owner.id, cityIds: [123] }),
    {
      operationId: owner.id,
      cityIds: [123],
    },
  );
  assert.equal(parseDiscoveryCitySearch({ query: '  Austin  ' }), 'Austin');
  assert.throws(() => parseDiscoveryCitySearch({ query: '%' }));
  assert.throws(() =>
    parseDiscoveryCitySearch({ query: 'Austin', latitude: 30 }),
  );
  assert.deepEqual(parseDiscoverySavedFilter({ action: 'list' }), {
    action: 'list',
    input: {},
  });
  assert.throws(() =>
    parseDiscoverySavedFilter({
      action: 'save',
      id: owner.id,
      label: 'Home',
      filters: {},
      tier: 'gold',
    }),
  );
  assert.deepEqual(
    parseDiscoverySavedFilter({
      action: 'save',
      id: owner.id,
      label: ' Home ',
      filters: {},
    }),
    { action: 'save', input: { id: owner.id, label: 'Home', filters: {} } },
  );
});

test('discovery cursor is opaque, authenticated and bound to the member and filters', async () => {
  const snapshotId = randomUUID();
  const queries = [];
  const service = new DiscoveryService(
    () => ({
      $queryRaw: async (_sql, ...args) => {
        queries.push(args);
        return [
          {
            result: {
              outcome: 'ok',
              revision: 1,
              items: [{ firstName: 'Synthetic' }],
              hasMore: true,
              snapshotId,
              nextKey: 7,
            },
          },
        ];
      },
    }),
    randomBytes(32),
  );
  const input = parseDiscoveryQuery({ filters: {}, pageSize: 10 });
  const first = await service.query(owner, input);
  assert.equal(first.items.length, 1);
  assert.ok(first.nextCursor);
  assert.doesNotMatch(first.nextCursor, /Synthetic|accountId|revision/);
  await service.query(owner, { ...input, cursor: first.nextCursor });
  assert.deepEqual(queries[1].slice(-3), [snapshotId, 7, 1]);
  await assert.rejects(() =>
    service.query(
      { ...owner, accountId: randomUUID() },
      { ...input, cursor: first.nextCursor },
    ),
  );
  await assert.rejects(() =>
    service.query(owner, {
      ...input,
      filters: { religion: 'christian' },
      cursor: first.nextCursor,
    }),
  );
  const last = first.nextCursor.at(-1);
  await assert.rejects(() =>
    service.query(owner, {
      ...input,
      cursor: first.nextCursor.slice(0, -1) + (last === 'A' ? 'B' : 'A'),
    }),
  );
});
