import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import test from 'node:test';
import { CredentialAttempts } from '../dist/auth/credential-attempts.js';

test('credential attempts blind and normalize identities, isolate operation and environment, and validate the protected result', async () => {
  let outcome = 0;
  const calls = [];
  const database = () => ({
    async $queryRaw(_query, ...arguments_) {
      calls.push(arguments_);
      if (outcome instanceof Error) throw outcome;
      return [{ retry: outcome }];
    },
  });
  const key = Buffer.alloc(32, 1);
  const attempts = new CredentialAttempts(database, 'local', key);
  await attempts.consume('password', 'Member@example.invalid');
  await attempts.consume('password', 'MEMBER@EXAMPLE.INVALID');
  await attempts.consume('register', 'member@example.invalid');
  await new CredentialAttempts(database, 'development', key).consume(
    'password',
    'member@example.invalid',
  );
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(new Set([calls[0][2], calls[2][2], calls[3][2]]).size, 3);
  for (const [env, kind, digest] of calls) {
    assert.match(env, /^(local|development)$/);
    assert.match(kind, /^(password|register)$/);
    assert.match(digest, /^[a-f0-9]{64}$/);
  }
  outcome = 45;
  await assert.rejects(attempts.consume('password', 'member@example.invalid'), {
    code: 'RATE_LIMIT_EXCEEDED',
    details: { retryAfterSeconds: 45 },
  });
  for (const bad of [
    undefined,
    null,
    '0',
    -1,
    61,
    new Error('synthetic private driver data'),
  ]) {
    outcome = bad;
    await assert.rejects(
      attempts.consume('password', 'member@example.invalid'),
      {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Application request failed.',
      },
    );
  }
});
