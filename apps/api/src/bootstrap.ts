import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppModule } from './app.module.js';
import {
  API_CONFIGURATION,
  type ApiConfiguration,
} from './config/api-configuration.js';

class FoundationAdapter extends FastifyAdapter {
  override setNotFoundHandler() {
    return super.setNotFoundHandler(
      (_request: FastifyRequest, reply: FastifyReply) =>
        reply.code(404).send({ statusCode: 404, message: 'Not Found' }),
    );
  }
}

export async function createApiApplication(
  configuration: ApiConfiguration,
): Promise<NestFastifyApplication> {
  const adapter = new FoundationAdapter({ logger: false, trustProxy: false });
  let app: NestFastifyApplication | undefined;
  try {
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule.configure(configuration),
      adapter,
      { logger: false, abortOnError: false },
    );
    await app.init();
    return app;
  } catch {
    if (app) {
      await app.close().catch(() => adapter.close().catch(() => undefined));
    } else {
      await adapter.close().catch(() => undefined);
    }
    throw new Error('API application initialization failed.');
  }
}

export async function startApi(
  configuration: ApiConfiguration,
): Promise<NestFastifyApplication> {
  const app = await createApiApplication(configuration);
  try {
    const { port } = app.get<ApiConfiguration>(API_CONFIGURATION);
    // Hosted network binding is enabled only by a later authorized task.
    await app.listen({ port, host: '127.0.0.1' });
    return app;
  } catch {
    await app.close().catch(() => undefined);
    throw new Error('API loopback listener could not start.');
  }
}
