import assert from 'node:assert/strict';
import test from 'node:test';
import { URL } from 'node:url';
import { databaseUrl, poolOptions } from '../dist/src/configuration.js';
import { openDatabaseClient } from '../dist/src/index.js';

const settings = { APP_NAME: 'iBeseech', APP_ENV: 'development', PORT: '3000' };
const session =
  'postgresql://session.example.invalid:5432/postgres?sslmode=require';
const transaction =
  'postgresql://fixture.pooler.supabase.com:6543/postgres?sslmode=require';

test('keeps database purposes separate and requires hosted TLS', () => {
  const input = {
    ...settings,
    DATABASE_URL: transaction,
    DIRECT_DATABASE_URL: session,
  };
  assert.equal(databaseUrl(input, 'runtime').port, '6543');
  assert.equal(databaseUrl(input, 'migration').port, '5432');
  assert.throws(() =>
    databaseUrl({ ...settings, DATABASE_URL: session }, 'migration'),
  );
  assert.throws(() =>
    databaseUrl(
      { ...settings, DATABASE_URL: session.split('?')[0] },
      'runtime',
    ),
  );
});

test('enforces certificate verification and rejects driver option overrides', () => {
  const secured = poolOptions(new URL(session));
  assert.deepEqual(secured.ssl, { rejectUnauthorized: true });
  assert.equal(new URL(secured.connectionString).search, '');
  assert.throws(() =>
    poolOptions(new URL(session + '&host=another.example.invalid')),
  );
});

test('rejects the shared transaction pooler before constructing a Prisma client', async () => {
  let called = false;
  await assert.rejects(
    openDatabaseClient({ ...settings, DATABASE_URL: transaction }, () => {
      called = true;
    }),
    /session or direct/,
  );
  assert.equal(called, false);
});

test('owns cleanup once and redacts connection errors', async () => {
  let closes = 0;
  const input = { ...settings, DATABASE_URL: session };
  const open = await openDatabaseClient(input, () => ({
    async $connect() {},
    async $disconnect() {
      closes++;
    },
  }));
  await Promise.all([open.close(), open.close()]);
  assert.equal(closes, 1);
  await assert.rejects(
    openDatabaseClient(input, () => ({
      async $connect() {
        throw new Error('private driver context');
      },
      async $disconnect() {
        closes++;
      },
    })),
    { message: 'Database client initialization failed.' },
  );
  assert.equal(closes, 2);
});
