import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { staffAuthorizationCodeDigest } from '@ibeseech/configuration/server';
import { Client } from 'pg';
import { poolOptions } from './configuration.js';
import { assertDevelopmentStaffTarget } from './development-runtime.js';

async function revoke() {
  const rawCode = readFileSync(0, 'utf8').trim();
  const digest = staffAuthorizationCodeDigest(rawCode);
  if (
    process.env.APP_ENV !== 'development' ||
    !process.env.DIRECT_DATABASE_URL ||
    !digest
  )
    throw new Error('Unavailable.');
  const url = new URL(process.env.DIRECT_DATABASE_URL);
  assertDevelopmentStaffTarget(url, 'migration');
  const client = new Client({
    connectionString: poolOptions(url).connectionString,
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ revoked: boolean }>(
      'SELECT ibeseech.revoke_staff_registration_code($1,$2) AS revoked',
      ['development', digest],
    );
    return rows[0]?.revoked === true;
  } finally {
    await client.end();
  }
}

try {
  const revoked = await revoke();
  process.stdout.write(
    revoked
      ? 'Staff code revoked.\n'
      : 'Staff code was already consumed or revoked.\n',
  );
} catch {
  process.stderr.write('Staff code revocation is unavailable.\n');
  process.exitCode = 1;
}
