import { z } from 'zod';
import type { ApplicationEnvironment } from './client.js';
import {
  type ConfigurationAccess,
  type EnvironmentReader,
  parsedUrl,
} from './validation.js';

export type DatabaseRole = 'runtime' | 'migration';

export interface DatabaseConfiguration {
  readonly url: string;
}

const variables = {
  runtime: 'DATABASE_URL',
  migration: 'DIRECT_DATABASE_URL',
} as const;
const tlsModes = new Set(['require', 'verify-ca', 'verify-full']);

export function readDatabase(
  reader: EnvironmentReader,
  environment: ApplicationEnvironment,
  requiredRole: DatabaseRole | undefined,
): (role: DatabaseRole) => ConfigurationAccess<DatabaseConfiguration> {
  const schema = z.string().refine((value) => {
    const url = parsedUrl(value);
    if (
      !url ||
      !/^postgres(?:ql)?:\/\//.test(value) ||
      !url.hostname ||
      !url.pathname.slice(1) ||
      url.hash
    )
      return false;

    const sslModes = url.searchParams.getAll('sslmode');
    return (
      (environment === 'local' && sslModes.length === 0) ||
      (sslModes.length === 1 && tlsModes.has(sslModes[0] ?? ''))
    );
  });

  const readUrl = (role: DatabaseRole) =>
    reader.read(variables[role], schema, {
      required: requiredRole === role,
      severity: requiredRole === role ? 'fatal' : 'feature',
      emptyIsMissing: true,
    });

  const urls = { runtime: readUrl('runtime'), migration: readUrl('migration') };

  return (role) => {
    const url = urls[role];
    return url === undefined
      ? { status: 'unavailable', issues: [reader.unavailable(variables[role])] }
      : { status: 'configured', value: { url } };
  };
}
