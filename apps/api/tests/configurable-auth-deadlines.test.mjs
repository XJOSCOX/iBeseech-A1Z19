import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';
import {
  httpResourceDefaults,
  parseServerConfiguration,
} from '@ibeseech/configuration/server';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { SupabasePasswordAdapter } from '../dist/auth/supabase-password-adapter.js';

const policy = {
  issuer: 'https://fixture.invalid/auth/v1',
  audience: 'authenticated',
  algorithms: ['ES256'],
  clockSkewSeconds: 0,
};
const deadline = {
  provisioning: 250,
  initialPassword: 250,
  password: 500,
  refresh: 250,
  jwks: 250,
  revocation: 250,
};

test('password and refresh use different validated deadlines and cancel late I/O', async () => {
  let cancelled = 0;
  const adapter = new SupabasePasswordAdapter(
    policy,
    {
      async grant(_payload, signal) {
        signal.addEventListener('abort', () => cancelled++, { once: true });
        await sleep(375, undefined, { signal });
        return {};
      },
    },
    Date.now,
    deadline,
  );
  await assert.rejects(
    adapter.password('staff@fixture.invalid', 'synthetic', 'reference'),
    { category: 'unavailable' },
  );
  await assert.rejects(adapter.refresh('synthetic', 'reference'), {
    category: 'timeout',
  });
  assert.equal(cancelled, 1);
});

test('slow member authentication routes get their calculated budget while general routes retain their timeout', async () => {
  const config = parseServerConfiguration({
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3000',
  });
  const fastify = new FoundationAdapter(
    undefined,
    false,
    { ...httpResourceDefaults, HTTP_HANDLER_TIMEOUT_MS: 500 },
    config.authDeadlines,
  );
  const http = fastify.getInstance();
  const slow = async () => {
    await sleep(650);
    return { ok: true };
  };
  http.post('/auth/password', slow);
  http.post('/ordinary', slow);
  try {
    assert.equal(
      (await http.inject({ method: 'POST', url: '/auth/password' })).statusCode,
      200,
    );
    assert.equal(
      (await http.inject({ method: 'POST', url: '/ordinary' })).statusCode,
      503,
    );
  } finally {
    await http.close();
  }
});
