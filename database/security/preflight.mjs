import console from 'node:console';
import process from 'node:process';
import { catalog } from './catalog.mjs';
import {
  developmentProfile,
  safeError,
  sessionClient,
  withClient,
} from './target.mjs';

try {
  await withClient(
    sessionClient(developmentProfile(), 'migration', 'postgres'),
    async (client) => {
      await client.query('BEGIN READ ONLY');
      try {
        const evidence = await catalog(client);
        console.log(JSON.stringify(evidence));
        if (
          !evidence.target.expected_database ||
          !evidence.target.bootstrap ||
          !evidence.target.read_only
        ) {
          process.exitCode = 1;
        }
      } finally {
        await client.query('ROLLBACK');
      }
    },
  );
} catch (error) {
  console.error(
    JSON.stringify({ preflight: 'failed', code: safeError(error) }),
  );
  process.exitCode = 1;
}
