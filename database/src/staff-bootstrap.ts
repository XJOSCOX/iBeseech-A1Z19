import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { Client } from 'pg';
import { poolOptions } from './configuration.js';
import { assertDevelopmentStaffTarget } from './development-runtime.js';
import { staffEmail, StaffCrypto } from './staff-crypto.js';

async function bootstrap() {
  const environment = process.env.APP_ENV;
  if (
    (environment !== 'local' && environment !== 'development') ||
    !process.env.DIRECT_DATABASE_URL ||
    !process.env.ADMIN_STAFF_CRYPTO_KEY
  )
    throw new Error('Unavailable.');
  const url = new URL(process.env.DIRECT_DATABASE_URL);
  if (environment === 'development')
    assertDevelopmentStaffTarget(url, 'migration');
  else if (
    url.hostname !== '127.0.0.1' ||
    url.username !== 'ibeseech_migrator' ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.search ||
    url.hash
  )
    throw new Error('Unavailable.');
  const raw = readFileSync(0, 'utf8');
  if (raw.length > 1024) throw new Error('Unavailable.');
  const input: unknown = JSON.parse(raw);
  if (
    !input ||
    typeof input !== 'object' ||
    !('email' in input && 'invitation' in input) ||
    typeof input.email !== 'string' ||
    typeof input.invitation !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(input.invitation)
  )
    throw new Error('Unavailable.');
  const address = staffEmail(input.email);
  if (!address) throw new Error('Unavailable.');
  const keys = new StaffCrypto(process.env.ADMIN_STAFF_CRYPTO_KEY);
  const client = new Client({
    ...(environment === 'development'
      ? {
          connectionString: poolOptions(url).connectionString,
          ssl: { rejectUnauthorized: true },
        }
      : { connectionString: url.href }),
    connectionTimeoutMillis: 2000,
    statement_timeout: 3000,
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ accepted: boolean }>(
      'SELECT ibeseech.staff_bootstrap($1, $2, $3) AS accepted',
      [
        environment,
        keys.digest('invitation', input.invitation),
        keys.digest('email', address),
      ],
    );
    if (!rows[0]?.accepted) throw new Error('Unavailable.');
  } finally {
    await client.end();
  }
}

try {
  await bootstrap();
  process.stdout.write('Initial Founder invitation prepared.\n');
} catch {
  process.stderr.write(
    'Staff bootstrap was not authorized or is unavailable.\n',
  );
  process.exitCode = 1;
}
