import {
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { requestIdHeader } from '../request-correlation.js';
import { ApplicationError } from './application-error.js';
import type { ErrorCode } from './error-contract.js';
import { normalizeError } from './normalize-error.js';

const responseCodes = new WeakMap<FastifyReply, ErrorCode>();

export function getHttpErrorCode(reply: FastifyReply): ErrorCode | undefined {
  return responseCodes.get(reply);
}

export function sendHttpError(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
  transport = false,
): void {
  if (reply.sent || reply.raw.destroyed) return;
  const body = normalizeError(error, request.id, transport);
  responseCodes.set(reply, body.code);
  reply.header(requestIdHeader, request.id);
  if (body.statusCode === 401 && !reply.hasHeader('www-authenticate')) {
    reply.header('www-authenticate', 'Bearer');
  }
  if (body.retryAfterSeconds !== undefined) {
    reply.header('retry-after', String(body.retryAfterSeconds));
  }
  reply.code(body.statusCode).type('application/json').send(body);
}

export function sendNotFound(
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  sendHttpError(new ApplicationError('RESOURCE_NOT_FOUND'), request, reply);
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    sendHttpError(
      error,
      http.getRequest<FastifyRequest>(),
      http.getResponse<FastifyReply>(),
    );
  }
}
