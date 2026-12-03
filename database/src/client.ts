import { PrismaPg } from '@prisma/adapter-pg';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import { PrismaClient } from '../generated/client/client.js';
import {
  applicationSchema,
  assertHostedRole,
  configuredDatabase,
  poolOptions,
  usesTransactionPooler,
} from './configuration.js';

export interface DatabaseConnection {
  client: PrismaClient;
  close: () => Promise<void>;
}

export async function openDatabaseClient(
  input: EnvironmentInput,
  createClient = (adapter: PrismaPg) => new PrismaClient({ adapter }),
): Promise<DatabaseConnection> {
  const { url, deadlines } = configuredDatabase(input, 'runtime');
  if (usesTransactionPooler(url)) {
    throw new Error(
      'The Prisma runtime requires a session or direct endpoint.',
    );
  }
  if (input.APP_ENV !== 'local') {
    assertHostedRole(url, 'runtime');
  }
  const adapter = new PrismaPg(poolOptions(url, deadlines), {
    schema: applicationSchema,
  });
  let client: PrismaClient | undefined;
  try {
    client = createClient(adapter);
    await client.$connect();
  } catch {
    await client?.$disconnect().catch(() => undefined);
    throw new Error('Database client initialization failed.');
  }
  let closing: Promise<void> | undefined;
  const connected = client;
  return {
    client: connected,
    close: () =>
      (closing ??= connected.$disconnect().catch(() => {
        throw new Error('Database client cleanup failed.');
      })),
  };
}
