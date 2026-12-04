import { Buffer } from 'node:buffer';
import process from 'node:process';
import { URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { openDatabaseClient } from '@ibeseech/database';
import { AuthController } from '../../dist/auth/auth-controller.js';
import { AuthRequestLimits } from '../../dist/auth/auth-request-limits.js';
import { CredentialAttempts } from '../../dist/auth/credential-attempts.js';

const url = new URL(process.env.IBESEECH_AUDIT_RUNTIME_URL);
if (url.hostname !== '127.0.0.1' || url.pathname !== '/audit_schema')
  throw new Error('Expected a disposable local database.');
const { client, close } = await openDatabaseClient({
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3000',
  DATABASE_URL: url.href,
});
const key = Buffer.from(process.env.IBESEECH_AUDIT_BLINDING_KEY, 'hex');
let providerCalls = 0;
const registration = {
  appliesTo: () => true,
  async start() {
    providerCalls++;
    return {};
  },
};
const controller = new AuthController({
  policy: {
    password: true,
    registrationRequested: true,
    environment: 'local',
    limit: 20,
  },
  limits: new AuthRequestLimits(key),
  ...(process.argv[2] === 'protected' && {
    credentialAttempts: new CredentialAttempts(() => client, 'local', key),
  }),
  sessions: {
    async signIn() {
      providerCalls++;
      return {};
    },
  },
  registration,
});
const request = { url: '/auth/fixture' };
const reply = { hasHeader: () => true };
process.on('message', async ({ id, operation, email }) => {
  if (operation === 'close') {
    await close();
    process.disconnect();
    return;
  }
  try {
    const password = 'Synthetic!123';
    const prior = providerCalls;
    if (operation === 'password')
      await controller.password({ email, password }, request, reply);
    else
      await controller.register(
        {
          email,
          password,
          confirmation: password,
          operationId: randomUUID(),
          language: 'en',
          evidence: [
            {
              digest: 'a'.repeat(64),
              referenceId: randomUUID(),
              kind: 'ACCEPTANCE',
            },
          ],
        },
        request,
        reply,
      );
    process.send({ id, result: 'ok', providerCalls: providerCalls - prior });
  } catch (error) {
    process.send({
      id,
      result: error.code,
      retry: error.details?.retryAfterSeconds,
    });
  }
});
process.send({ ready: true });
