import { URL } from 'node:url';
import {
  parseServerConfiguration,
  type EnvironmentInput,
} from '@ibeseech/configuration/server';
import type { PoolConfig } from 'pg';

export type DatabasePurpose = 'runtime' | 'migration';

export function databaseUrl(
  input: EnvironmentInput,
  purpose: DatabasePurpose,
): URL {
  const configuration = parseServerConfiguration(input, { database: purpose });
  if (configuration.status !== 'ready') {
    throw new Error('Database configuration is invalid.');
  }
  const database = configuration.readDatabase(purpose);
  if (database.status !== 'configured') {
    throw new Error('Database configuration is unavailable.');
  }
  return new URL(database.value.url);
}

export function usesTransactionPooler(url: URL): boolean {
  return url.hostname.endsWith('.pooler.supabase.com') && url.port === '6543';
}

export function poolOptions(url: URL): PoolConfig {
  const connection = new URL(url);
  const sslMode = connection.searchParams.get('sslmode');
  for (const name of connection.searchParams.keys()) {
    if (name !== 'sslmode' && name !== 'pgbouncer') {
      throw new Error('Unsupported database connection parameter.');
    }
  }
  // pg lets parameters in the URL override the explicit TLS object.
  connection.search = '';
  return {
    connectionString: connection.href,
    ssl: sslMode ? { rejectUnauthorized: true } : false,
    max: 2,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
    query_timeout: 12_000,
  };
}
