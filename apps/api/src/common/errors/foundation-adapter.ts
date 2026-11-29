import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { BackendLogger } from '../logging/backend-logger.js';
import { requestCompletion } from '../logging/request-logging.js';
import { createRequestId, requestIdHeader } from '../request-correlation.js';
import { sendHttpError, sendNotFound } from './http-error-handler.js';

export class FoundationAdapter extends FastifyAdapter {
  constructor(logger?: BackendLogger, noIndex = false) {
    const complete = logger && requestCompletion(logger);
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
        if (noIndex) reply.header('x-robots-tag', 'noindex, nofollow');
        if (complete) {
          const started = performance.now();
          reply.raw.once('finish', () => {
            complete(request, reply, performance.now() - started);
          });
        }
        sendHttpError(error, request, reply, true);
      },
    });
    this.getInstance().addHook('onRequest', (request, reply, done) => {
      reply.header(requestIdHeader, request.id);
      if (noIndex) reply.header('x-robots-tag', 'noindex, nofollow');
      done();
    });
    if (complete) {
      this.getInstance().addHook('onResponse', (request, reply, done) => {
        complete(request, reply, reply.elapsedTime);
        done();
      });
    }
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
