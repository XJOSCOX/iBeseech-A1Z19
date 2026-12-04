import { Buffer } from 'node:buffer';
import process from 'node:process';
import { URL } from 'node:url';
import { createHmac, randomUUID } from 'node:crypto';
import { openDatabaseClient } from '@ibeseech/database';
import { AuthController } from '../../dist/auth/auth-controller.js';
import { AuthRequestLimits } from '../../dist/auth/auth-request-limits.js';
import { CredentialAttempts } from '../../dist/auth/credential-attempts.js';

const url = new URL(process.env.IBESEECH_AUDIT_RUNTIME_URL);
if (
  url.hostname !== '127.0.0.1' ||
  !['/audit_schema', '/audit_reviewed59'].includes(url.pathname)
)
  throw new Error('Expected a disposable local database.');
const { client, close } = await openDatabaseClient({
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3000',
  DATABASE_URL: url.href,
});
const key = Buffer.from(process.env.IBESEECH_AUDIT_BLINDING_KEY, 'hex');
const bindingRoot = Buffer.from(process.env.IBESEECH_AUDIT_BINDING_ROOT, 'hex');
const mode = process.argv[2];
const credentialAttempts =
  mode === 'protected'
    ? new CredentialAttempts(() => client, 'local', bindingRoot)
    : mode === 'reviewed-digest'
      ? {
          async consume(operation, email) {
            const digest = createHmac('sha256', key)
              .update(
                `ibeseech.auth-credential-attempt.v1\0local\0${operation}\0${email.toLowerCase()}`,
              )
              .digest('hex');
            const [{ retry }] = await client.$queryRaw`
            SELECT ibeseech.auth_claim_credential_attempt('local'::text, ${operation}::text, ${digest}::text) AS retry
          `;
            if (retry > 0)
              throw Object.assign(new Error('Rate limited'), {
                code: 'RATE_LIMIT_EXCEEDED',
                details: { retryAfterSeconds: retry },
              });
          },
        }
      : undefined;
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
  credentialAttempts,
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
  const prior = providerCalls;
  try {
    const password = 'Synthetic!123';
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
      providerCalls: providerCalls - prior,
    });
  }
});
process.send({ ready: true });
