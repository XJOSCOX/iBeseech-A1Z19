import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const defaults = JSON.parse(
  readFileSync(new URL('./P8_2_R1_1/policy-defaults.json', import.meta.url)),
);
const profile = {
  id: '00000000-0000-4000-8000-000000000001',
  firstName: 'Fixture',
  age: 33,
  location: 'Fixture City',
  aboutMe: 'Synthetic profile text used only to estimate response size. '.repeat(4),
  lookingFor: 'Long-term relationship',
  interests: 'Reading, walking and music',
  lifestyle: {},
  commonGround: {},
  photoVerified: false,
  identityVerified: false,
  media: Array.from({ length: 4 }, (_, i) => ({
    id: '00000000-0000-4000-9000-' + String(i + 1).padStart(12, '0'),
    kind: 'photo',
  })),
};
const context = {
  session: {
    state: 'active',
    accountId: '00000000-0000-4000-8000-000000000002',
    sessionId: '00000000-0000-4000-8000-000000000003',
    routing: 'member_eligible',
    sessionExpiresAt: '2027-01-01T00:00:00.000Z',
  },
  location: {
    outcome: 'ok',
    observationProtocol: 3,
    location: {
      policy: defaults.location,
      current: { available: true, precision: 'approximate' },
      dating: { kind: 'current' },
      radius: { miles: 25 },
      remoteSlots: 0,
      revisions: { choice: 1, current: 1, trip: 1 },
    },
  },
  capabilities: {
    revision: 1,
    policy: defaults.discovery,
    tier: 'free',
    selectedLocations: [],
    locationReady: true,
  },
};
const grant = {
  id: profile.media[0].id,
  url: '/auth/discovery/content/00000000-0000-4000-8000-000000000004',
  expiresInSeconds: 60,
};
function bytes(values) {
  const parts = values.map((value) => Buffer.from(JSON.stringify(value)));
  return {
    json: parts.reduce((sum, part) => sum + part.length, 0),
    gzip: parts.reduce((sum, part) => sum + gzipSync(part).length, 0),
    maxJson: Math.max(...parts.map((part) => part.length)),
  };
}
for (const count of [1, 3, 10, 20]) {
  const page = {
    revision: 1,
    items: Array.from({ length: count }, (_, i) => ({
      ...profile,
      id: '00000000-0000-4000-8000-' + String(i + 100).padStart(12, '0'),
      firstName: 'Fixture ' + (i + 1),
    })),
    nextCursor: 'x'.repeat(240),
  };
  const responses = Object.values(context);
  assert.equal(page.items.length, count);
  console.log(
    JSON.stringify({
      count,
      existing: bytes([...responses, page, grant]),
      contextFirst: bytes([{ version: 1, ...context }, page, grant]),
      combined: bytes([{ version: 1, ...context, page, firstPhoto: grant }]),
    }),
  );
}
