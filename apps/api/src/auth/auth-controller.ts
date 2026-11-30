import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import { setTimeout as wait } from 'node:timers/promises';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  authEmail,
  localPasswordAvailable,
  presentation,
  type AuthMethod,
  type AuthPresentation,
} from './auth-policy.js';
import {
  MemberSessionService,
  safeAuthError,
} from './member-session-service.js';
import { isRecord } from './provider-contract.js';

export const ISOLATED_AUTH = Symbol('ISOLATED_AUTH');
export interface IsolatedAuthenticationOptions {
  readonly configuration: EnvironmentInput;
  readonly sessions: MemberSessionService;
  readonly presentation?: Readonly<
    Partial<Record<AuthMethod, AuthPresentation>>
  >;
}

const budgets = {
  availability: [60, 8],
  email: [20, 4],
  password: [8, 2],
  restore: [30, 4],
  refresh: [20, 4],
  status: [30, 4],
  signout: [15, 4],
  revoke: [6, 2],
} as const;
type Operation = keyof typeof budgets;

function exactBody(
  body: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (
    !isRecord(body) ||
    Object.keys(body).length !== keys.length ||
    !keys.every((key) => typeof body[key] === 'string')
  ) {
    throw new ApplicationError('VALIDATION_FAILED', {
      validationSection: 'body',
    });
  }
  return body;
}

function bearer(request: FastifyRequest): string {
  const match = /^Bearer ([A-Za-z0-9._-]{80})$/.exec(
    request.headers.authorization ?? '',
  );
  if (!match?.[1]) throw new ApplicationError('AUTHENTICATION_REQUIRED');
  return match[1];
}

@Controller('auth')
export class AuthController {
  private readonly enabled: boolean;
  private readonly counters = new Map<
    Operation,
    { until: number; used: number; active: number }
  >();

  constructor(
    @Inject(ISOLATED_AUTH)
    private readonly options: IsolatedAuthenticationOptions,
  ) {
    this.enabled = localPasswordAvailable(options.configuration);
  }

  private async execute<T>(
    operation: Operation,
    request: FastifyRequest,
    reply: FastifyReply,
    work: () => T | Promise<T>,
  ): Promise<T> {
    reply.header('cache-control', 'no-store');
    if (request.url.includes('?'))
      throw new ApplicationError('INVALID_REQUEST');
    if (
      request.body !== undefined &&
      operation !== 'email' &&
      operation !== 'password' &&
      operation !== 'refresh'
    )
      throw new ApplicationError('VALIDATION_FAILED', {
        validationSection: 'body',
      });
    const [quota, concurrency] = budgets[operation];
    const now = performance.now();
    const counter = this.counters.get(operation) ?? {
      until: 0,
      used: 0,
      active: 0,
    };
    this.counters.set(operation, counter);
    if (now >= counter.until) {
      counter.until = now + 10_000;
      counter.used = 0;
    }
    if (counter.used >= quota || counter.active >= concurrency) {
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: 10,
      });
    }
    counter.used++;
    counter.active++;
    const normalizeDenial = operation === 'password';
    try {
      if (
        !this.enabled &&
        operation !== 'availability' &&
        operation !== 'email'
      )
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return await work();
    } catch (error) {
      const safe = safeAuthError(error);
      const remaining = 200 - (performance.now() - now);
      if (
        normalizeDenial &&
        safe.code === 'AUTHENTICATION_REQUIRED' &&
        remaining > 0
      ) {
        await wait(remaining);
      }
      throw safe;
    } finally {
      counter.active--;
    }
  }

  @Get('availability')
  availability(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('availability', request, reply, () =>
      presentation(this.enabled, this.options.presentation ?? {}),
    );
  }

  @Post('email')
  @HttpCode(200)
  email(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('email', request, reply, () => {
      if (!authEmail(exactBody(body, ['email']).email)) {
        throw new ApplicationError('VALIDATION_FAILED', {
          validationSection: 'body',
        });
      }
      return this.enabled
        ? { next: 'password', messageKey: 'auth.continue_with_password' }
        : { next: 'unavailable', messageKey: 'auth.registration_unavailable' };
    });
  }

  @Post('password')
  @HttpCode(200)
  password(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('password', request, reply, () => {
      const fields = exactBody(body, ['email', 'password']);
      const email = authEmail(fields.email);
      const password = fields.password;
      if (
        !email ||
        typeof password !== 'string' ||
        !password ||
        Buffer.byteLength(password) > 4096
      )
        throw new ApplicationError('AUTHENTICATION_REQUIRED');
      return this.options.sessions.signIn(email, password);
    });
  }

  @Post('session/restore')
  @HttpCode(200)
  restore(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('restore', request, reply, () =>
      this.options.sessions.status(bearer(request)),
    );
  }

  @Post('session/refresh')
  @HttpCode(200)
  refresh(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('refresh', request, reply, () => {
      const { refreshToken } = exactBody(body, ['refreshToken']);
      if (typeof refreshToken !== 'string')
        throw new ApplicationError('AUTHENTICATION_REQUIRED');
      return this.options.sessions.refresh(refreshToken);
    });
  }

  @Get('session')
  status(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('status', request, reply, () =>
      this.options.sessions.status(bearer(request)),
    );
  }

  @Post('session/sign-out')
  @HttpCode(204)
  signout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('signout', request, reply, () =>
      this.options.sessions.signOut(bearer(request), false),
    );
  }

  @Post('session/sign-out-all')
  @HttpCode(204)
  revoke(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('revoke', request, reply, () =>
      this.options.sessions.signOut(bearer(request), true),
    );
  }
}
