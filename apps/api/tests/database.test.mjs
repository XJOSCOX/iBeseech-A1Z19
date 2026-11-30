import assert from 'node:assert/strict';
import test from 'node:test';
import { URL } from 'node:url';
import { RuntimeDatabaseError } from '@ibeseech/database';
import { createApiApplication } from '../dist/bootstrap.js';
import {
  loadApiEnvironment,
  readApiConfiguration,
} from '../dist/config/api-configuration.js';
import { DatabaseService } from '../dist/database/database.service.js';

const valid = { APP_NAME: 'iBeseech', APP_ENV: 'development', PORT: '3100' };

test('selects the runtime database role and keeps explicit auth inputs out of application diagnostics', () => {
  const runtime = ['private', 'runtime', 'fixture'].join('-');
  const unreadable = new URL('https://example.invalid/.env');
  const selected = loadApiEnvironment(
    {
      ...valid,
      DATABASE_URL: runtime,
      DIRECT_DATABASE_URL: 'migration-fixture',
      SUPABASE_SECRET_KEY: 'provider-fixture',
    },
    unreadable,
  );
  assert.equal(selected.DATABASE_URL, runtime);
  assert.equal(Object.hasOwn(selected, 'DIRECT_DATABASE_URL'), false);
  assert.equal(selected.SUPABASE_SECRET_KEY, 'provider-fixture');
  assert.equal(
    Object.hasOwn(readApiConfiguration(selected), 'SUPABASE_SECRET_KEY'),
    false,
  );
  assert.equal(
    Object.hasOwn(readApiConfiguration(selected), 'DATABASE_URL'),
    false,
  );
});

test('the real Nest module creates one database handle and shuts it down once', async () => {
  let starts = 0;
  let closes = 0;
  const client = {};
  const app = await createApiApplication(
    readApiConfiguration(valid),
    async () => {
      starts++;
      return {
        client,
        async close() {
          closes++;
        },
      };
    },
  );
  const service = app.get(DatabaseService);
  try {
    assert.equal(service, app.get(DatabaseService));
    await service.onModuleInit();
    assert.equal(service.client, client);
    assert.equal(starts, 1);
  } finally {
    await app.close();
  }
  await service.onApplicationShutdown();
  assert.equal(closes, 1);
  assert.throws(() => service.client, /unavailable/);
});

test('a connection failure rejects Nest initialization with a redacted category', async () => {
  await assert.rejects(
    createApiApplication(readApiConfiguration(valid), async () => {
      throw new Error('private driver diagnostic');
    }),
    { message: 'API database startup failed (connection).' },
  );
  await assert.rejects(
    createApiApplication(readApiConfiguration(valid), async () => {
      throw new RuntimeDatabaseError('identity');
    }),
    { category: 'identity' },
  );
});

test('the startup timeout releases a late handle once and leaves no client available', async () => {
  const pending = Promise.withResolvers();
  const released = Promise.withResolvers();
  let closes = 0;
  const service = new DatabaseService(() => pending.promise, 5);
  await assert.rejects(service.onModuleInit(), { category: 'timeout' });
  await service.onApplicationShutdown();
  pending.resolve({
    client: {},
    async close() {
      closes++;
      released.resolve();
    },
  });
  await released.promise;
  assert.equal(closes, 1);
  assert.throws(() => service.client, /unavailable/);
});
