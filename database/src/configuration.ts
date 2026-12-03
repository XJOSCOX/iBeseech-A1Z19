import { URL } from 'node:url';
import {
  parseServerConfiguration,
  type EnvironmentInput,
  type DatabaseRuntimeDeadlines,
} from '@ibeseech/configuration/server';
import type { PoolConfig } from 'pg';
import {
  enforceRuntimeDeadlines,
  runtimeDeadlines,
} from './runtime-deadlines.js';

export type DatabasePurpose = 'runtime' | 'migration';
export const applicationSchema = 'ibeseech';

export function assertHostedRole(url: URL, purpose: DatabasePurpose): void {
  const required =
    purpose === 'runtime' ? 'ibeseech_runtime' : 'ibeseech_migrator';
  const role = decodeURIComponent(url.username);
  const sharedPooler = url.hostname.endsWith('.pooler.supabase.com');
  if (
    sharedPooler
      ? !new RegExp(`^${required}\\.[a-z0-9]+$`).test(role)
      : role !== required
  ) {
    throw new Error('A dedicated application database role is required.');
  }
}

export function databaseUrl(
  input: EnvironmentInput,
  purpose: DatabasePurpose,
): URL {
  return configuredDatabase(input, purpose).url;
}

export function configuredDatabase(
  input: EnvironmentInput,
  purpose: DatabasePurpose,
) {
  const configuration = parseServerConfiguration(input, { database: purpose });
  if (configuration.status !== 'ready') {
    throw new Error('Database configuration is invalid.');
  }
  const database = configuration.readDatabase(purpose);
  if (database.status !== 'configured') {
    throw new Error('Database configuration is unavailable.');
  }
  return {
    url: new URL(database.value.url),
    deadlines: configuration.databaseRuntimeDeadlines,
  };
}

export function usesTransactionPooler(url: URL): boolean {
  return url.hostname.endsWith('.pooler.supabase.com') && url.port === '6543';
}

export function poolOptions(
  url: URL,
  deadlines: DatabaseRuntimeDeadlines = runtimeDeadlines,
): PoolConfig {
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
    query_timeout: deadlines.clientQueryMs,
    onConnect: (client) => enforceRuntimeDeadlines(client, deadlines),
  };
}
