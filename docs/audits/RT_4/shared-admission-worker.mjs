import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { root, input } = await new Promise((accept) =>
  process.once('message', accept),
);
const load = (file) => import(pathToFileURL(resolve(root, file)).href);
const { createApiApplication } = await load('apps/api/dist/bootstrap.js');
const { readApiConfiguration } = await load(
  'apps/api/dist/config/api-configuration.js',
);
const { openDatabaseClient } =
  await import('../../../database/dist/src/client.js');

const app = await createApiApplication(
  readApiConfiguration(input),
  () => openDatabaseClient(input),
  undefined,
  undefined,
  input,
);
process.once('disconnect', () => void app.close());
await app.listen(0, '127.0.0.1');
process.send({ port: app.getHttpServer().address().port });
