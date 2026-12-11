import { measurePerformance, startPerformanceStage } from '@ibeseech/database';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  parseStartupIntent,
  startupResponseLimit,
  type DiscoveryStartup,
} from '../discovery/discovery-startup.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import { finished } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  parseDiscoveryCitySearch,
  parseDiscoveryMedia,
  parseDiscoveryQuery,
  parseDiscoverySavedFilter,
  parseSelectedLocations,
  type DiscoveryService,
} from '../discovery/discovery-service.js';
import {
  parseMediaCommand,
  type ProfileMedia,
} from '../media/profile-media.js';
import {
  authEmail,
  effectiveAvailability,
  passwordCreationIssues,
  type AuthenticationConfiguration,
} from './auth-policy.js';
import {
  MemberSessionService,
  safeAuthError,
} from './member-session-service.js';
import { isRecord, uuidPattern } from './provider-contract.js';
import { parseLocationCommand } from './location-command.js';
import type { CredentialAttempts } from './credential-attempts.js';
import {
  type AuthClientResolver,
  type AuthRequestLimits,
  headerFieldCount,
  isRenderAuthHost,
} from './auth-request-limits.js';
import type {
  RegistrationInput,
  RegistrationService,
} from './registration-service.js';
import {
  parseDatingPreferenceMutation,
  parseDraftMutation,
  parseProfileCompletion,
  type OnboardingDrafts,
} from './onboarding-drafts.js';

export const AUTHENTICATION = Symbol('AUTHENTICATION');
export type RealtimeAdmissionMode =
  'local-direct' | 'development-shared' | 'hosted-trusted';

export interface AuthenticationOptions {
  readonly policy: AuthenticationConfiguration;
  readonly sessions?: MemberSessionService;
  readonly registration?: RegistrationService;
  readonly clientAddress?: AuthClientResolver;
  readonly sharedDevelopmentBudget?: true;
  readonly realtimeAdmissionMode?: RealtimeAdmissionMode;
  readonly limits?: AuthRequestLimits;
  readonly credentialAttempts?: CredentialAttempts;
  readonly onboarding?: OnboardingDrafts;
  readonly profileMedia?: ProfileMedia;
  readonly discovery?: DiscoveryService;
  readonly startup?: DiscoveryStartup;
}

export interface IsolatedAuthenticationOptions {
  readonly configuration: EnvironmentInput;
  readonly sessions: MemberSessionService;
  readonly registration?: RegistrationService;
}

const budgets = {
  availability: [60, 8],
  legal: [30, 4],
  email: [20, 4],
  password: [8, 2],
  register: [10, 2],
  restore: [30, 4],
  refresh: [20, 4],
  status: [30, 4],
  onboarding: [60, 6],
  discovery: [60, 6],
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

function parseRegistration(body: unknown): RegistrationInput {
  if (!isRecord(body) || Object.keys(body).length !== 6) {
    throw new ApplicationError('VALIDATION_FAILED', {
      validationSection: 'body',
    });
  }
  const { operationId, password, confirmation, language, evidence } = body;
  const email = authEmail(body.email);
  if (
    typeof operationId !== 'string' ||
    !uuidPattern.test(operationId) ||
    !email ||
    typeof password !== 'string' ||
    typeof confirmation !== 'string' ||
    passwordCreationIssues(password, confirmation).length ||
    typeof language !== 'string' ||
    !/^[a-zA-Z0-9-]{2,35}$/.test(language) ||
    !Array.isArray(evidence) ||
    evidence.length === 0 ||
    evidence.length > 16
  ) {
    throw new ApplicationError('VALIDATION_FAILED', {
      validationSection: 'body',
    });
  }
  const receipts = evidence.map<RegistrationInput['evidence'][number]>(
    (value: unknown) => {
      if (
        !isRecord(value) ||
        Object.keys(value).length !== 3 ||
        typeof value.referenceId !== 'string' ||
        !uuidPattern.test(value.referenceId) ||
        typeof value.digest !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.digest) ||
        (value.kind !== 'ACCEPTANCE' && value.kind !== 'ACKNOWLEDGMENT')
      ) {
        throw new ApplicationError('VALIDATION_FAILED', {
          validationSection: 'body',
        });
      }
      return {
        referenceId: value.referenceId,
        digest: value.digest,
        kind: value.kind,
      };
    },
  );
  return { operationId, email, password, language, evidence: receipts };
}

@Controller('auth')
export class AuthController {
  private readonly policy: AuthenticationConfiguration;
  private readonly counters = new Map<
    Operation,
    { until: number; used: number; active: number }
  >();

  constructor(
    @Inject(AUTHENTICATION)
    private readonly options: AuthenticationOptions,
  ) {
    this.policy = options.policy;
  }

  private sessions(): MemberSessionService {
    const sessions = this.options.sessions;
    if (!sessions) throw new ApplicationError('AUTHENTICATION_REQUIRED');
    return sessions;
  }

  private registration() {
    const { policy } = this;
    if (
      !policy.password ||
      !policy.registrationRequested ||
      policy.limit === undefined
    )
      return;
    const service = this.options.registration;
    if (service?.appliesTo(policy.environment, policy.limit)) return service;
  }

  private async registrationAvailable() {
    return (
      (await this.registration()
        ?.offered()
        .catch(() => false)) ?? false
    );
  }
  private async execute<T>(
    operation: Operation,
    request: FastifyRequest,
    reply: FastifyReply,
    work: (enabled: boolean) => T | Promise<T>,
    allowsBody = false,
  ): Promise<T> {
    if (!reply.hasHeader('cache-control'))
      reply.header('cache-control', 'no-store');
    if (request.url.includes('?'))
      throw new ApplicationError('INVALID_REQUEST');
    if (
      request.body !== undefined &&
      !allowsBody &&
      operation !== 'email' &&
      operation !== 'password' &&
      operation !== 'register' &&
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
      const client = this.options.clientAddress?.(request);
      const shared = this.options.sharedDevelopmentBudget;
      const enabled =
        this.policy.password &&
        (shared
          ? isRenderAuthHost(request.headers.host) &&
            headerFieldCount(request, 'host') === 1
          : !this.options.clientAddress || client !== undefined);
      if (!enabled && operation !== 'availability' && operation !== 'email')
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      if (enabled && operation !== 'availability') {
        if (shared)
          this.options.limits?.consume(operation, 'development-shared', '');
        else if (client)
          this.options.limits?.consume(operation, 'client', client);
      }
      return await work(enabled);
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
    return this.execute('availability', request, reply, async (enabled) =>
      effectiveAvailability(
        enabled,
        enabled && (await this.registrationAvailable()),
      ),
    );
  }

  @Get('legal-requirements')
  legalRequirements(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('legal', request, reply, () => {
      const language = request.headers['accept-language'];
      if (
        typeof language !== 'string' ||
        !/^(en|fr|ht|es|pt|de|it|nl)$/.test(language)
      ) {
        throw new ApplicationError('VALIDATION_FAILED', {
          validationSection: 'headers',
        });
      }
      const service = this.registration();
      if (!service) throw new ApplicationError('REGISTRATION_UNAVAILABLE');
      return service.legalRequirements(language);
    });
  }

  @Post('email')
  @HttpCode(200)
  email(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('email', request, reply, async (enabled) => {
      const email = authEmail(exactBody(body, ['email']).email);
      if (!email) {
        throw new ApplicationError('VALIDATION_FAILED', {
          validationSection: 'body',
        });
      }
      if (enabled)
        this.options.limits?.consume('email', 'identity', email.toLowerCase());
      return enabled
        ? {
            next: 'credentials',
            signInAvailable: true,
            registrationAvailable: await this.registrationAvailable(),
            messageKey: 'auth.continue_with_email',
          }
        : { next: 'unavailable', messageKey: 'auth.registration_unavailable' };
    });
  }

  @Post('register')
  @HttpCode(202)
  register(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('register', request, reply, async () => {
      const service = this.registration();
      if (!service) throw new ApplicationError('REGISTRATION_UNAVAILABLE');
      const input = parseRegistration(body);
      this.options.limits?.consume(
        'register',
        'identity',
        input.email.toLowerCase(),
      );
      await this.options.credentialAttempts?.consume('register', input.email);
      const start = performance.now();
      const { completion } = await service.start(input);
      // A committed reservation is the receipt boundary. Provider timing
      // and identity outcomes never choose the HTTP success path.
      void completion?.catch(() => undefined);
      const remaining = 3000 - (performance.now() - start);
      if (remaining > 0) await wait(remaining);
      return { messageKey: 'auth.registration_received' };
    });
  }

  @Post('password')
  @HttpCode(200)
  password(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('password', request, reply, async () => {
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
      this.options.limits?.consume('password', 'identity', email.toLowerCase());
      await this.options.credentialAttempts?.consume('password', email);
      return measurePerformance('authentication', () =>
        this.sessions().signIn(email, password),
      );
    });
  }

  @Post('session/restore')
  @HttpCode(200)
  restore(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('restore', request, reply, () =>
      this.sessions().routingStatus(bearer(request), 'restore'),
    );
  }

  @Post('startup/v1')
  @HttpCode(200)
  startupContext(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'restore',
      request,
      reply,
      async () => {
        const { locationPermission } = exactBody(body, ['locationPermission']);
        if (
          locationPermission !== 'approximate' &&
          locationPermission !== 'precise'
        )
          throw new ApplicationError('VALIDATION_FAILED', {
            validationSection: 'body',
          });
        const token = bearer(request);
        const sessions = this.sessions();
        const assertResponseOpen = () => {
          if (reply.sent || reply.raw.destroyed)
            throw new ApplicationError('SERVICE_UNAVAILABLE');
        };
        assertResponseOpen();
        const { session, context: metadata } = await sessions.startupAuthority(
          token,
          assertResponseOpen,
          async (routing, owner) => {
            if (routing !== 'member_eligible' && routing !== 'dashboard_ready')
              return undefined;
            const onboarding = this.options.onboarding;
            if (!onboarding) return undefined;
            const location = await this.startupRead(
              this.execute(
                'onboarding',
                request,
                reply,
                () => {
                  this.options.limits?.consume(
                    'onboarding',
                    'identity',
                    owner.accountId,
                  );
                  return measurePerformance('location_state', () =>
                    onboarding.location(owner, {
                      action: 'state',
                      operationId: null,
                      payload: '{}',
                    }),
                  );
                },
                true,
              ),
            );
            assertResponseOpen();
            const discovery = this.options.discovery;
            const capabilities =
              location && routing === 'member_eligible' && discovery
                ? await this.startupRead(
                    this.execute(
                      'discovery',
                      request,
                      reply,
                      () => {
                        this.options.limits?.consume(
                          'discovery',
                          'identity',
                          owner.accountId,
                        );
                        return measurePerformance(
                          'discovery_capabilities',
                          () => discovery.capabilities(owner),
                        );
                      },
                      true,
                    ),
                  )
                : undefined;
            return { location, capabilities };
          },
        );
        const context = { version: 1, session };
        if (!metadata) return context;
        const response = {
          ...context,
          ...metadata,
          observedAt: new Date().toISOString(),
        };
        // Match the normal Android JSON response cap. Only metadata reads have
        // occurred, so the client can safely continue using existing endpoints.
        return Buffer.byteLength(JSON.stringify(response)) <= 16_384
          ? response
          : context;
      },
      true,
    );
  }

  @Post('startup/v2')
  @HttpCode(200)
  startupFull(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'restore',
      request,
      reply,
      async () => {
        const startup = this.options.startup;
        if (!startup) throw new ApplicationError('RESOURCE_NOT_FOUND');
        const intent = parseStartupIntent(body);
        if (intent.action === 'bootstrap' && !this.options.profileMedia)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        const assertOpen = () => {
          if (reply.sent || reply.raw.destroyed)
            throw new ApplicationError('SERVICE_UNAVAILABLE');
        };
        const { session, context: result } =
          await this.sessions().startupAuthority(
            bearer(request),
            assertOpen,
            async (routing, owner, session) => {
              const context = { version: 1, session };
              const budget = <T>(
                category: 'onboarding' | 'discovery',
                read: () => Promise<T>,
              ) =>
                this.execute(
                  category,
                  request,
                  reply,
                  async () => {
                    assertOpen();
                    this.options.limits?.consume(
                      category,
                      'identity',
                      owner.accountId,
                    );
                    return read();
                  },
                  true,
                );
              if (intent.action === 'abandon')
                return startup.respond(
                  owner,
                  intent,
                  context,
                  assertOpen,
                  budget,
                );
              const { onboarding, discovery } = this.options;
              if (routing !== 'member_eligible' || !onboarding || !discovery)
                return { version: 2, context, outcome: 'context_only' };
              const location = await this.startupRead(
                budget('onboarding', () =>
                  measurePerformance('location_state', () =>
                    onboarding.location(owner, {
                      action: 'state',
                      operationId: null,
                      payload: '{}',
                    }),
                  ),
                ),
              );
              const capabilities =
                location?.outcome === 'ok'
                  ? await this.startupRead(
                      budget('discovery', () =>
                        measurePerformance('discovery_capabilities', () =>
                          discovery.capabilities(owner),
                        ),
                      ),
                    )
                  : undefined;
              assertOpen();
              return startup.respond(
                owner,
                intent,
                {
                  ...context,
                  location,
                  capabilities,
                  observedAt: new Date().toISOString(),
                },
                assertOpen,
                budget,
              );
            },
          );
        const resultWithFinalSession = {
          ...result,
          context: { ...result.context, session },
        };
        if (
          Buffer.byteLength(JSON.stringify(resultWithFinalSession)) >
          startupResponseLimit
        )
          throw new ApplicationError('SERVICE_UNAVAILABLE');
        return resultWithFinalSession;
      },
      true,
    );
  }

  private async startupRead<T>(read: Promise<T>): Promise<T | undefined> {
    try {
      return await read;
    } catch (error) {
      const safe = safeAuthError(error);
      if (
        safe.code !== 'DEPENDENCY_TIMEOUT' &&
        safe.code !== 'DEPENDENCY_UNAVAILABLE' &&
        safe.code !== 'SERVICE_UNAVAILABLE'
      )
        throw safe;
      return undefined;
    }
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
      return this.sessions().refresh(refreshToken);
    });
  }

  @Get('session')
  status(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('status', request, reply, () =>
      this.sessions().routingStatus(bearer(request)),
    );
  }

  @Post('presence/foreground')
  @HttpCode(200)
  updatePresence(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'discovery',
      request,
      reply,
      async () => {
        if (
          typeof body !== 'object' ||
          body === null ||
          Object.keys(body).length !== 1 ||
          !('foreground' in body) ||
          typeof body.foreground !== 'boolean'
        ) {
          throw new ApplicationError('VALIDATION_FAILED', {
            validationSection: 'body',
          });
        }
        const owner = await this.sessions().onboardingOwner(bearer(request));
        if (!this.options.discovery)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.discovery.updatePresence(owner, body.foreground);
      },
      true,
    );
  }

  @Get('discovery/capabilities')
  discoveryCapabilities(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('discovery', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('discovery', 'identity', owner.accountId);
      if (!this.options.discovery)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.discovery.capabilities(owner);
    });
  }

  @Post('discovery/query')
  @HttpCode(200)
  discoveryQuery(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'discovery',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('discovery', 'identity', owner.accountId);
        if (!this.options.discovery)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.discovery.query(owner, parseDiscoveryQuery(body));
      },
      true,
    );
  }

  @Post('discovery/locations')
  @HttpCode(200)
  discoveryLocations(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'discovery',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('discovery', 'identity', owner.accountId);
        if (!this.options.discovery)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.discovery.setLocations(
          owner,
          parseSelectedLocations(body),
        );
      },
      true,
    );
  }

  @Post('discovery/cities')
  @HttpCode(200)
  discoveryCities(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'discovery',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('discovery', 'identity', owner.accountId);
        if (!this.options.discovery)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.discovery.searchCities(
          owner,
          parseDiscoveryCitySearch(body),
        );
      },
      true,
    );
  }

  @Post('discovery/saved-filters')
  @HttpCode(200)
  discoverySavedFilters(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'discovery',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('discovery', 'identity', owner.accountId);
        if (!this.options.discovery)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.discovery.savedFilters(
          owner,
          parseDiscoverySavedFilter(body),
        );
      },
      true,
    );
  }

  @Post('discovery/media')
  @HttpCode(200)
  discoveryMedia(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'discovery',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('discovery', 'identity', owner.accountId);
        if (!this.options.profileMedia)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        const { memberId, mediaId, selectedSlot } = parseDiscoveryMedia(body);
        return this.options.profileMedia.discoveryRead(
          owner,
          memberId,
          mediaId,
          selectedSlot,
        );
      },
      true,
    );
  }

  @Get('discovery/content/:leaseId')
  async discoveryContent(
    @Param('leaseId') leaseId: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    reply.header('cache-control', 'private, no-store');
    const interrupted = new AbortController();
    const signal = AbortSignal.any([request.signal, interrupted.signal]);
    const cancel = () => interrupted.abort();
    reply.raw.once('close', cancel);
    reply.raw.once('finish', () => reply.raw.off('close', cancel));
    const body = await this.execute('discovery', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      if (headerFieldCount(request, 'range') > 1)
        throw new ApplicationError('INVALID_REQUEST');
      if (!this.options.profileMedia)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.profileMedia.discoveryDownload(
        owner,
        leaseId,
        request.headers.range,
        signal,
      );
    });
    // Fastify owns response errors. The route also owns the source until its
    // stream teardown completes, even if the client socket has already closed.
    const firstByte = startPerformanceStage('storage_first_byte');
    const transfer = startPerformanceStage('storage_transfer');
    const observeFirstByte = () =>
      body.stream.prependOnceListener('data', firstByteReceived);
    const firstByteReceived = () => firstByte?.();
    const ended = () => transfer?.();
    const failed = (error: unknown) => transfer?.(error);
    if (firstByte) body.stream.once('resume', observeFirstByte);
    if (transfer) {
      body.stream.prependOnceListener('end', ended);
      body.stream.prependOnceListener('error', failed);
    }
    const settled = finished(body.stream, { cleanup: true }).catch(
      () => undefined,
    );
    const destroyStream = () => body.stream.destroy();
    try {
      if (signal.aborted) destroyStream();
      else {
        signal.addEventListener('abort', destroyStream, { once: true });
        if (body.contentRange)
          reply.code(206).header('content-range', body.contentRange);
        if (body.bytes !== undefined)
          reply.header('content-length', body.bytes);
        reply
          .type(body.mime)
          .header('accept-ranges', 'bytes')
          .send(body.stream);
      }
    } catch (error) {
      destroyStream();
      throw error;
    } finally {
      await settled;
      if (firstByte) {
        body.stream.off('resume', observeFirstByte);
        body.stream.off('data', firstByteReceived);
      }
      if (transfer) {
        body.stream.off('end', ended);
        body.stream.off('error', failed);
      }
      signal.removeEventListener('abort', destroyStream);
    }
    return reply;
  }

  @Get('onboarding')
  draft(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('onboarding', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('onboarding', 'identity', owner.accountId);
      if (!this.options.onboarding)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.onboarding.access(
        owner,
        undefined,
        request.headers['x-ibeseech-profile-catalog'] === '2',
      );
    });
  }

  @Post('onboarding')
  @HttpCode(200)
  saveDraft(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'onboarding',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('onboarding', 'identity', owner.accountId);
        if (!this.options.onboarding)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.onboarding.access(
          owner,
          parseDraftMutation(body),
          request.headers['x-ibeseech-profile-catalog'] === '2',
        );
      },
      true,
    );
  }

  @Get('onboarding/review')
  profileReview(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('onboarding', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('onboarding', 'identity', owner.accountId);
      if (!this.options.onboarding)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.onboarding.completion(
        owner,
        undefined,
        request.headers['x-ibeseech-profile-catalog'] === '2',
        request.headers['x-ibeseech-location-management'] === '2',
        request.headers['accept-language'],
      );
    });
  }

  @Post('onboarding/review')
  @HttpCode(200)
  completeProfile(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'onboarding',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('onboarding', 'identity', owner.accountId);
        if (!this.options.onboarding)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.onboarding.completion(
          owner,
          parseProfileCompletion(body),
          request.headers['x-ibeseech-profile-catalog'] === '2',
          request.headers['x-ibeseech-location-management'] === '2',
          request.headers['accept-language'],
        );
      },
      true,
    );
  }

  @Get(['onboarding/location', 'member/location'])
  memberLocation(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.locationRead(request, reply, 'state');
  }

  @Get('member/location/export')
  memberLocationExport(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.locationRead(request, reply, 'export');
  }

  private locationRead(
    request: FastifyRequest,
    reply: FastifyReply,
    action: 'state' | 'export',
  ) {
    return this.execute('onboarding', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('onboarding', 'identity', owner.accountId);
      if (!this.options.onboarding)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.onboarding.location(owner, {
        action,
        operationId: null,
        payload: '{}',
      });
    });
  }

  @Post(['onboarding/location', 'member/location'])
  @HttpCode(200)
  writeMemberLocation(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'onboarding',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('onboarding', 'identity', owner.accountId);
        if (!this.options.onboarding)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.onboarding.location(
          owner,
          parseLocationCommand(body),
        );
      },
      true,
    );
  }

  @Get('onboarding/preferences')
  datingPreferences(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('onboarding', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('onboarding', 'identity', owner.accountId);
      if (!this.options.onboarding)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.onboarding.datingPreferences(
        owner,
        undefined,
        request.headers['accept-language'],
      );
    });
  }

  @Post('onboarding/preferences')
  @HttpCode(200)
  saveDatingPreferences(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'onboarding',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('onboarding', 'identity', owner.accountId);
        if (!this.options.onboarding)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.onboarding.datingPreferences(
          owner,
          parseDatingPreferenceMutation(body),
          request.headers['accept-language'],
        );
      },
      true,
    );
  }

  @Get('onboarding/media')
  media(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('onboarding', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('onboarding', 'identity', owner.accountId);
      if (!this.options.profileMedia)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.profileMedia.access(owner);
    });
  }

  @Get('onboarding/privacy')
  profilePrivacy(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('onboarding', request, reply, async () => {
      const owner = await this.sessions().onboardingOwner(bearer(request));
      this.options.limits?.consume('onboarding', 'identity', owner.accountId);
      if (!this.options.onboarding)
        throw new ApplicationError('RESOURCE_NOT_FOUND');
      return this.options.onboarding.privacy(
        owner,
        undefined,
        request.headers['x-ibeseech-profile-catalog'] === '2',
        request.headers['x-ibeseech-activity-privacy'] === '1',
      );
    });
  }

  @Post('onboarding/privacy')
  @HttpCode(200)
  saveProfilePrivacy(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'onboarding',
      request,
      reply,
      async () => {
        if (!isRecord(body))
          throw new ApplicationError('VALIDATION_FAILED', {
            validationSection: 'body',
          });
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('onboarding', 'identity', owner.accountId);
        if (!this.options.onboarding)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.onboarding.privacy(
          owner,
          body,
          request.headers['x-ibeseech-profile-catalog'] === '2',
          request.headers['x-ibeseech-activity-privacy'] === '1',
        );
      },
      true,
    );
  }

  @Post('onboarding/media')
  @HttpCode(200)
  commandMedia(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute(
      'onboarding',
      request,
      reply,
      async () => {
        const owner = await this.sessions().onboardingOwner(bearer(request));
        this.options.limits?.consume('onboarding', 'identity', owner.accountId);
        if (!this.options.profileMedia)
          throw new ApplicationError('RESOURCE_NOT_FOUND');
        return this.options.profileMedia.access(owner, parseMediaCommand(body));
      },
      true,
    );
  }

  @Post('session/sign-out')
  @HttpCode(204)
  signout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('signout', request, reply, () =>
      this.sessions().signOut(bearer(request), false),
    );
  }

  @Post('session/sign-out-all')
  @HttpCode(204)
  revoke(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.execute('revoke', request, reply, () =>
      this.sessions().signOut(bearer(request), true),
    );
  }
}
