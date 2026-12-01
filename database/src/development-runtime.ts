import { createHash } from 'node:crypto';
import type { URL } from 'node:url';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import { assertHostedRole, databaseUrl } from './configuration.js';
import { openDatabaseClient, type DatabaseConnection } from './client.js';

// Pins the authorized iBeseech Development project without publishing its ID.
const developmentProjectDigest =
  '24f1bdbfc7cd6a0c17d3ee1fcb0ed6a23428fad809df37353380b463cbb75c6b';

export class RuntimeDatabaseError extends Error {
  constructor(
    readonly category: 'configuration' | 'target' | 'connection' | 'identity',
  ) {
    super(`Database runtime verification failed (${category}).`);
  }
}

export function assertDevelopmentTarget(
  url: URL,
  approvedProjectDigest: string,
  purpose: 'member' | 'staff' | 'migration' = 'member',
): void {
  try {
    if (purpose === 'staff') {
      if (
        !/^ibeseech_staff_runtime\.[a-z0-9]+$/.test(
          decodeURIComponent(url.username),
        )
      )
        throw new Error('A dedicated staff database role is required.');
    } else {
      assertHostedRole(url, purpose === 'member' ? 'runtime' : 'migration');
    }
    const [, project] = decodeURIComponent(url.username).split('.');
    if (
      !project ||
      createHash('sha256').update(project).digest('hex') !==
        approvedProjectDigest ||
      !/^aws-\d+-us-west-2\.pooler\.supabase\.com$/.test(url.hostname) ||
      url.port !== '5432' ||
      url.pathname !== '/postgres' ||
      !url.password ||
      !['require', 'verify-ca', 'verify-full'].includes(
        url.searchParams.get('sslmode') ?? '',
      ) ||
      [...url.searchParams.keys()].length !== 1
    ) {
      throw new Error('The runtime target does not match its approval.');
    }
  } catch {
    throw new RuntimeDatabaseError('target');
  }
}

export function assertDevelopmentStaffTarget(
  url: URL,
  purpose: 'staff' | 'migration' = 'staff',
) {
  assertDevelopmentTarget(url, developmentProjectDigest, purpose);
  if (url.searchParams.get('sslmode') !== 'verify-full') {
    throw new RuntimeDatabaseError('target');
  }
}

export async function verifyRuntimeIdentity(
  connection: DatabaseConnection,
): Promise<DatabaseConnection> {
  try {
    const result = await connection.client.$queryRaw<{ verified: boolean }[]>`
      SELECT current_database() = 'postgres'
        AND current_user = 'ibeseech_runtime' AND session_user = current_user
        AND current_setting('search_path') = 'pg_catalog, ibeseech, pg_temp'
        AND has_schema_privilege(current_user, 'ibeseech', 'USAGE')
        AND NOT has_schema_privilege(current_user, 'ibeseech', 'CREATE')
        AS verified
    `;
    if (result[0]?.verified === true) return connection;
  } catch {
    await connection.close().catch(() => undefined);
    throw new RuntimeDatabaseError('connection');
  }
  await connection.close().catch(() => undefined);
  throw new RuntimeDatabaseError('identity');
}

export async function openDevelopmentRuntime(
  input: EnvironmentInput,
): Promise<DatabaseConnection> {
  let url: URL;
  try {
    url = databaseUrl(input, 'runtime');
  } catch {
    throw new RuntimeDatabaseError('configuration');
  }
  if (input.APP_ENV !== 'local' && input.APP_ENV !== 'development') {
    throw new RuntimeDatabaseError('target');
  }
  assertDevelopmentTarget(url, developmentProjectDigest);
  let connection: DatabaseConnection;
  try {
    connection = await openDatabaseClient(input);
  } catch {
    throw new RuntimeDatabaseError('connection');
  }
  return verifyRuntimeIdentity(connection);
}
