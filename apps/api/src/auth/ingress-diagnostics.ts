import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import { parseServerConfiguration } from '@ibeseech/configuration/server';
import { Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  AuthRequestLimits,
  authClientResolver,
  headerFieldCount,
  isRenderAuthHost,
} from './auth-request-limits.js';

const maxWindowMs = 15 * 60_000;
const maxRequests = 18;
const proofFormat = /^[A-Za-z0-9_-]{43}$/;
export const INGRESS_DIAGNOSTICS = Symbol('INGRESS_DIAGNOSTICS');

export function createIngressDiagnostics(
  input: EnvironmentInput,
  now = Date.now,
  monotonic = () => performance.now(),
) {
  const config = parseServerConfiguration(input);
  if (
    config.status !== 'ready' ||
    input.RENDER_SERVICE_TYPE !== 'web' ||
    input.RENDER_EXTERNAL_HOSTNAME !== 'ibeseech-api-dev.onrender.com'
  )
    return;
  const diagnostic = config.readIngressDiagnostics();
  if (!diagnostic) return;
  const remaining = diagnostic.expiresAt - now();
  if (remaining <= 0 || remaining > maxWindowMs) return;

  const keys = config.readAuthenticationKeyring();
  if (keys.status === 'configured') {
    const { active, previous, bindingKey } = keys.value;
    const memberKeys = [active, ...previous].flatMap(
      ({ digestKey, custodyKey }) => [digestKey, custodyKey],
    );
    if ([...memberKeys, bindingKey].includes(diagnostic.operatorKey)) return;
  }

  const deadline = monotonic() + remaining;
  const expectedAuthorization = Buffer.from('Bearer ' + diagnostic.operatorKey);
  const proofKey = Buffer.from(diagnostic.operatorKey, 'base64url');
  const resolve = authClientResolver({ kind: 'render-free-edge' });
  const limits = new AuthRequestLimits(randomBytes(32), monotonic);
  const processMarker = randomBytes(16).toString('hex');
  let used = 0;

  return (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('cache-control', 'no-store');
    const authorization = request.headers.authorization;
    if (
      now() >= diagnostic.expiresAt ||
      monotonic() >= deadline ||
      !isRenderAuthHost(request.headers.host) ||
      headerFieldCount(request, 'host') !== 1 ||
      request.url.includes('?') ||
      typeof authorization !== 'string' ||
      authorization.length !== expectedAuthorization.length ||
      headerFieldCount(request, 'authorization') !== 1 ||
      !timingSafeEqual(
        Buffer.from(authorization, 'latin1'),
        expectedAuthorization,
      )
    )
      throw new ApplicationError('RESOURCE_NOT_FOUND');

    if (used >= maxRequests) throw new ApplicationError('RESOURCE_NOT_FOUND');
    used++;
    const body = request.body;
    if (
      !body ||
      typeof body !== 'object' ||
      !('operation' in body) ||
      !('expectedClientProof' in body) ||
      Object.keys(body).length !== 2 ||
      (body.operation !== 'attribution' && body.operation !== 'rate') ||
      typeof body.expectedClientProof !== 'string' ||
      !proofFormat.test(body.expectedClientProof)
    )
      throw new ApplicationError('VALIDATION_FAILED');

    reply.header('x-ibeseech-diagnostic-process', processMarker);
    const client = resolve(request);
    const expectedAddressMatched =
      client !== undefined &&
      timingSafeEqual(
        Buffer.from(body.expectedClientProof),
        Buffer.from(
          createHmac('sha256', proofKey)
            .update('ibeseech.ingress-diagnostics.v1\0' + client)
            .digest('base64url'),
        ),
      );
    if (body.operation === 'rate' && client && expectedAddressMatched)
      limits.consume('password', 'client', client);

    return {
      edgeFieldCount: headerFieldCount(request, 'cf-connecting-ip'),
      attributionAccepted: client !== undefined,
      expectedAddressMatched,
    };
  };
}

@Controller('operations/ingress-diagnostics')
export class IngressDiagnosticsController {
  constructor(
    @Inject(INGRESS_DIAGNOSTICS)
    private readonly probe: NonNullable<
      ReturnType<typeof createIngressDiagnostics>
    >,
  ) {}

  @Post()
  @HttpCode(200)
  verify(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    return this.probe(request, reply);
  }
}
