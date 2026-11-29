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
import {
  ApiDatabaseStartupError,
  DatabaseService,
  type DatabaseConnector,
} from './database/database.service.js';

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
  connect: DatabaseConnector,
): Promise<NestFastifyApplication> {
  const adapter = new FoundationAdapter({ logger: false, trustProxy: false });
  let app: NestFastifyApplication | undefined;
  let failure: Error;
  try {
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule.configure(configuration, connect),
      adapter,
      { logger: false, abortOnError: false },
    );
    await app.init();
    return app;
  } catch (error) {
    if (app) {
      try {
        await app.close();
      } catch {
        await adapter.close().catch(() => undefined);
        await app
          .get(DatabaseService, { strict: false })
          .onApplicationShutdown()
          .catch(() => undefined);
      }
    } else {
      await adapter.close().catch(() => undefined);
    }
    failure =
      error instanceof ApiDatabaseStartupError
        ? error
        : new Error('API application initialization failed.');
  }
  throw failure;
}

export async function startApi(
  configuration: ApiConfiguration,
  connect: DatabaseConnector,
): Promise<NestFastifyApplication> {
  const app = await createApiApplication(configuration, connect);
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
