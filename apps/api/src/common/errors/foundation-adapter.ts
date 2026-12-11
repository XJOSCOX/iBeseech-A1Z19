import {
  httpResourceDefaults,
  type HttpResourceLimits,
  type AuthenticationDeadlines,
} from '@ibeseech/configuration/server';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { BackendPerformanceCapture } from '../logging/performance-capture.js';
import type { BackendLogger } from '../logging/backend-logger.js';
import { healthPaths } from '../../health/health-paths.js';
import { createRequestBudget } from '../request-budget.js';
import { ApplicationError } from './application-error.js';
import { requestCompletion } from '../logging/request-logging.js';
import { createRequestId, requestIdHeader } from '../request-correlation.js';
import { sendHttpError, sendNotFound } from './http-error-handler.js';

export class FoundationAdapter extends FastifyAdapter {
  private stopping = false;
  private readonly handlers = new Set<Promise<unknown>>();
  readonly connectionTimeoutMs: number;
  constructor(
    logger?: BackendLogger,
    noIndex = false,
    limits: HttpResourceLimits = httpResourceDefaults,
    auth?: AuthenticationDeadlines,
    private readonly capture?: BackendPerformanceCapture,
  ) {
    const complete = logger && requestCompletion(logger);
    const connectionTimeoutMs = Math.max(
      limits.HTTP_CONNECTION_TIMEOUT_MS,
      auth ? auth.refreshHandlerMs + 1_000 : 0,
    );
    super({
      logger: false,
      trustProxy: false,
      http: {
        headersTimeout: limits.HTTP_RECEIPT_TIMEOUT_MS,
        connectionsCheckingInterval: 500,
      },
      requestTimeout: limits.HTTP_RECEIPT_TIMEOUT_MS,
      connectionTimeout: connectionTimeoutMs,
      keepAliveTimeout: limits.HTTP_KEEP_ALIVE_TIMEOUT_MS,
      handlerTimeout: limits.HTTP_HANDLER_TIMEOUT_MS,
      bodyLimit: limits.HTTP_MAX_BODY_BYTES,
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
    this.connectionTimeoutMs = connectionTimeoutMs;
    const handlerBudgets: Readonly<Record<string, number>> = auth
      ? {
          '/auth/password': auth.passwordHandlerMs,
          '/auth/session/refresh': auth.refreshHandlerMs,
          '/auth/session/sign-out': auth.signOutHandlerMs,
          '/auth/session/sign-out-all': auth.signOutHandlerMs,
        }
      : {};
    const handlers = this.handlers;
    this.getInstance().addHook('onRoute', (route) => {
      const budget = handlerBudgets[route.url];
      if (route.method === 'POST' && budget !== undefined)
        route.handlerTimeout = budget;
      const handler = route.handler;
      route.handler = function (request, reply) {
        const active = capture
          ? capture.response(
              request.routeOptions.url ?? '',
              request.id,
              request.raw.headersDistinct['x-ibeseech-android-build']
                ?.length === 1
                ? request.headers['x-ibeseech-android-build']
                : undefined,
              reply.raw,
              () => handler.call(this, request, reply),
            )
          : handler.call(this, request, reply);
        if (!(active instanceof Promise)) return active;
        handlers.add(active);
        return active.finally(() => {
          handlers.delete(active);
        });
      };
    });
    const admit = createRequestBudget(limits);
    this.getInstance().addHook('onRequest', (request, reply, done) => {
      reply.header(requestIdHeader, request.id);
      if (noIndex) reply.header('x-robots-tag', 'noindex, nofollow');
      if (this.stopping)
        return done(new ApplicationError('SERVICE_UNAVAILABLE'));
      const admission = admit(
        request.method === 'GET' && request.url === healthPaths.ready,
      );
      if (!admission.release) {
        return done(
          new ApplicationError('RATE_LIMIT_EXCEEDED', {
            retryAfterSeconds: admission.retryAfterSeconds,
          }),
        );
      }
      reply.raw.once('close', admission.release);
      if (Buffer.byteLength(request.url) > limits.HTTP_MAX_URL_BYTES) {
        return done(new ApplicationError('URI_TOO_LONG'));
      }
      if (
        Number(request.headers['content-length']) > limits.HTTP_MAX_BODY_BYTES
      ) {
        return done(new ApplicationError('PAYLOAD_TOO_LARGE'));
      }
      if (
        request.method === 'POST' &&
        (request.routeOptions.url === '/auth/startup/v1' ||
          request.routeOptions.url === '/auth/startup/v2')
      ) {
        // Fastify clears its request timer when the incoming body closes.
        // Keep the startup deadline in force until the response closes.
        const timer = setTimeout(() => {
          if (!reply.sent && !reply.raw.destroyed)
            reply.send(new ApplicationError('SERVICE_UNAVAILABLE'));
        }, limits.HTTP_HANDLER_TIMEOUT_MS);
        timer.unref();
        reply.raw.once('close', () => clearTimeout(timer));
      }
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

  override async close(): Promise<undefined> {
    try {
      await super.close();
      // A disconnected client may have ended the HTTP lifecycle while its
      // authenticated handler was still finishing a bounded database action.
      await Promise.allSettled(this.handlers);
      return undefined;
    } finally {
      this.capture?.close();
    }
  }

  beginShutdown(): void {
    this.stopping = true;
  }

  override setNotFoundHandler() {
    return super.setNotFoundHandler(sendNotFound);
  }

  override setErrorHandler() {
    // Nest installs its error proxy after routes have already been registered.
    return this.getInstance();
  }
}
