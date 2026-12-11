// Fixture-only independent worker. Synthetic settings arrive over IPC.
import { Readable } from 'node:stream';
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';

import { PrismaClient } from '../../../database/dist/generated/client/client.js';
import { poolOptions } from '../../../database/dist/src/configuration.js';

let app;
process.on('message', async (input) => {
  try {
    if (input === 'stop') {
      await app?.close();
      process.disconnect();
      return;
    }
    const { input: settings, legacy } = input;
    const root = legacy
      ? '../../../.tmp/d374-runtime/build19/apps/api/dist/'
      : '../../../apps/api/dist/';
    const [
      { createApiApplication },
      { readApiConfiguration },
      { AUTHENTICATION },
      { ProfileMedia },
    ] = await Promise.all([
      import(root + 'bootstrap.js'),
      import(root + 'config/api-configuration.js'),
      import(root + 'auth/auth-controller.js'),
      import(root + 'media/profile-media.js'),
    ]);
    const url = new URL(settings.DATABASE_URL);
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/audit_schema')
      throw new Error('Disposable loopback PostgreSQL required');
    const prisma = new PrismaClient({
      adapter: new PrismaPg(
        poolOptions(url, {
          statementMs: 4000,
          clientQueryMs: 4750,
          lockMs: 250,
          idleTransactionMs: 2000,
        }),
        { schema: 'ibeseech' },
      ),
    });
    app = await createApiApplication(
      readApiConfiguration(settings),
      async () => {
        await prisma.$connect();
        return { client: prisma, close: () => prisma.$disconnect() };
      },
      undefined,
      undefined,
      settings,
    );
    const photo = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#45566b' },
    })
      .jpeg()
      .toBuffer();
    app.get(AUTHENTICATION).profileMedia = new ProfileMedia(
      () => prisma,
      {
        async readDerivative() {
          return { stream: Readable.from([photo]), bytes: photo.length };
        },
      },
      'audit-fixture',
    );
    await app.listen(0, '127.0.0.1');
    process.send({ port: app.getHttpServer().address().port });
  } catch {
    process.send?.({ failed: true });
    process.exitCode = 1;
    try {
      await app?.close();
    } finally {
      if (process.connected) process.disconnect();
    }
  }
});
