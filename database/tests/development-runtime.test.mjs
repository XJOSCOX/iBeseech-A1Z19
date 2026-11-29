import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { URL } from 'node:url';
import {
  assertDevelopmentTarget,
  openDevelopmentRuntime,
  verifyRuntimeIdentity,
} from '../dist/src/development-runtime.js';

const project = 'syntheticproject';
const digest = createHash('sha256').update(project).digest('hex');
const expected = new URL(
  'postgresql://aws-0-us-west-2.pooler.supabase.com:5432/postgres?sslmode=require',
);
expected.username = 'ibeseech_runtime.' + project;
Reflect.set(expected, 'password', 'synthetic-value');

test('requires the approved project, runtime role, Oregon session pooler and explicit TLS', () => {
  assert.doesNotThrow(() => assertDevelopmentTarget(expected, digest));
  const variants = [
    (u) => {
      u.username = 'postgres.' + project;
    },
    (u) => {
      u.username = 'ibeseech_migrator.' + project;
    },
    (u) => {
      u.username = 'ibeseech_runtime.otherproject';
    },
    (u) => {
      u.port = '6543';
    },
    (u) => {
      u.hostname = 'example.invalid';
    },
    (u) => {
      u.search = '';
    },
    (u) => {
      u.searchParams.set('sslmode', 'disable');
    },
    (u) => {
      u.searchParams.set('host', 'example.invalid');
    },
  ];
  for (const change of variants) {
    const url = new URL(expected);
    change(url);
    assert.throws(() => assertDevelopmentTarget(url, digest), {
      category: 'target',
    });
  }
});

test('fails closed on missing runtime configuration before dialing', async () => {
  await assert.rejects(
    openDevelopmentRuntime({
      APP_NAME: 'iBeseech',
      APP_ENV: 'development',
      PORT: '3100',
    }),
    { category: 'configuration' },
  );
});

test('identity probe keeps verified clients and releases mismatched and failing clients', async () => {
  let closes = 0;
  const accepted = {
    client: {
      async $queryRaw() {
        return [{ verified: true }];
      },
    },
    async close() {
      closes++;
    },
  };
  assert.equal(await verifyRuntimeIdentity(accepted), accepted);
  assert.equal(closes, 0);
  const mismatch = {
    ...accepted,
    client: {
      async $queryRaw() {
        return [{ verified: false }];
      },
    },
  };
  await assert.rejects(verifyRuntimeIdentity(mismatch), {
    category: 'identity',
  });
  const failing = {
    ...accepted,
    client: {
      async $queryRaw() {
        throw new Error('private provider context');
      },
    },
  };
  await assert.rejects(verifyRuntimeIdentity(failing), {
    message: 'Database runtime verification failed (connection).',
  });
  assert.equal(closes, 2);
});
