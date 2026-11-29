import process from 'node:process';
import { defineConfig } from 'prisma/config';
import { databaseUrl, usesTransactionPooler } from './src/configuration.js';

// Offline commands need no environment file. Only migration status can obtain
// a database target from this foundation config.
function migrationUrl(): string | undefined {
  const [command, action] = process.argv.slice(2);
  if (command !== 'migrate' || action !== 'status') return;
  const url = databaseUrl(process.env, 'migration');
  if (usesTransactionPooler(url)) {
    throw new Error(
      'The migration profile requires a session or direct endpoint.',
    );
  }
  if (process.env.APP_ENV !== 'local') {
    url.searchParams.set('sslaccept', 'strict');
  }
  return url.href;
}

const url = migrationUrl();
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'migrations' },
  ...(url ? { datasource: { url } } : {}),
});
