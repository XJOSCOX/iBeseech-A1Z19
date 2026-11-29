import type { FastifyReply, FastifyRequest } from 'fastify';
import { getHttpErrorCode } from '../errors/http-error-handler.js';
import type { BackendLogger } from './backend-logger.js';

export function requestCompletion(logger: BackendLogger) {
  const completed = new WeakSet<FastifyReply>();
  return (request: FastifyRequest, reply: FastifyReply, durationMs: number) => {
    if (completed.has(reply)) return;
    completed.add(reply);
    logger.requestCompleted({
      requestId: request.id,
      method: request.method,
      route: request.is404
        ? 'unmatched'
        : (request.routeOptions.url ?? 'unclassified'),
      statusCode: reply.statusCode,
      durationMs,
      errorCode: getHttpErrorCode(reply),
    });
  };
}
