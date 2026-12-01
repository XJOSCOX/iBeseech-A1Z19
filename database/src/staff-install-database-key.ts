import process from 'node:process';
import { Client } from 'pg';
import { poolOptions } from './configuration.js';
import { assertDevelopmentStaffTarget } from './development-runtime.js';
import { staffDatabaseSigningKey } from './staff.js';

async function install() {
  const {
    APP_ENV,
    DIRECT_DATABASE_URL,
    ADMIN_STAFF_DATABASE_URL,
    ADMIN_STAFF_CRYPTO_KEY,
  } = process.env;
  if (
    APP_ENV !== 'development' ||
    !DIRECT_DATABASE_URL ||
    !ADMIN_STAFF_DATABASE_URL ||
    !ADMIN_STAFF_CRYPTO_KEY ||
    !/^[A-Za-z0-9_-]{43}$/.test(ADMIN_STAFF_CRYPTO_KEY)
  )
    throw new Error('Invalid staff provisioning settings.');
  const migration = new URL(DIRECT_DATABASE_URL);
  // Require full verification for this command without changing other migration tooling.
  migration.searchParams.set('sslmode', 'verify-full');
  assertDevelopmentStaffTarget(migration, 'migration');
  assertDevelopmentStaffTarget(new URL(ADMIN_STAFF_DATABASE_URL));
  const settings = poolOptions(migration);
  const client = new Client({
    connectionString: settings.connectionString,
    ssl: settings.ssl,
    connectionTimeoutMillis: 2_000,
    statement_timeout: 3_000,
  });
  await client.connect();
  try {
    const {
      rows: [identity],
    } = await client.query<{ verified: boolean }>(
      `SELECT current_user='ibeseech_migrator' AND session_user=current_user AND current_database()='postgres' AS verified`,
    );
    if (!identity?.verified) throw new Error('Invalid migration identity.');
    const key = staffDatabaseSigningKey(ADMIN_STAFF_CRYPTO_KEY);
    await client.query(
      `INSERT INTO ibeseech.staff_database_keys(environment,signing_key)
       VALUES ('development',$1) ON CONFLICT (environment) DO NOTHING`,
      [key],
    );
    const {
      rows: [result],
    } = await client.query<{ verified: boolean }>(
      `SELECT signing_key=$1 AS verified FROM ibeseech.staff_database_keys WHERE environment='development'`,
      [key],
    );
    if (!result?.verified)
      throw new Error('Existing database signing key differs.');
  } finally {
    await client.end();
  }
}

try {
  await install();
  process.stdout.write('Development staff database signing key verified.\n');
} catch {
  process.stderr.write(
    'Staff database key provisioning could not be verified.\n',
  );
  process.exitCode = 1;
}
