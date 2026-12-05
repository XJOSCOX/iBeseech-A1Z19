import assert from 'node:assert/strict';
import process from 'node:process';
import { openDatabaseClient } from '../../../database/dist/src/client.js';
import {
  closeApiApplication,
  createApiApplication,
} from '../../../apps/api/dist/bootstrap.js';
import { readApiConfiguration } from '../../../apps/api/dist/config/api-configuration.js';

const settings = process.env;
const database = new URL(settings.DATABASE_URL);
assert.equal(settings.APP_ENV, 'local');
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.pathname, '/audit_schema');
assert.equal(database.username, 'ibeseech_runtime');
assert.equal(settings.REALTIME_ENABLED, 'true');
const app = await createApiApplication(
  readApiConfiguration(settings),
  () => openDatabaseClient(settings),
  undefined,
  undefined,
  settings,
);
await app.listen(0, '127.0.0.1');
process.send({ port: app.getHttpServer().address().port });

async function shutdown() {
  await closeApiApplication(app);
  if (process.connected) process.disconnect();
}
process.once('disconnect', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
