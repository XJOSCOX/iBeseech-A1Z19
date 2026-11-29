import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createRequestId, requestIdHeader } from '../request-correlation.js';
import { sendHttpError, sendNotFound } from './http-error-handler.js';

export class FoundationAdapter extends FastifyAdapter {
  constructor() {
    super({
      logger: false,
      trustProxy: false,
      requestIdHeader: false,
      genReqId: createRequestId,
      frameworkErrors(
        error: Error,
        request: FastifyRequest,
        reply: FastifyReply,
      ) {
        sendHttpError(error, request, reply, true);
      },
    });
    this.getInstance().addHook('onRequest', (request, reply, done) => {
      reply.header(requestIdHeader, request.id);
      done();
    });
    // Fastify captures the active error handler when it registers a route.
    super.setErrorHandler((error, request, reply) => {
      sendHttpError(error, request, reply, true);
    });
  }

  override setNotFoundHandler() {
    return super.setNotFoundHandler(sendNotFound);
  }

  override setErrorHandler() {
    // Nest installs its error proxy after routes have already been registered.
    return this.getInstance();
  }
}
