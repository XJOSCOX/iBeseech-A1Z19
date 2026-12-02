import {
  staffApiPath,
  verifyStaffRequest,
  type StaffSigningKey,
} from '@ibeseech/configuration/server';
import { StaffGateway } from '@ibeseech/database/staff';
import type { FastifyRequest } from 'fastify';
import {
  Body,
  Controller,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Req,
  type RawBodyRequest,
  ServiceUnavailableException,
} from '@nestjs/common';

export const STAFF_API = Symbol('STAFF_API');

export class HostedStaffApi {
  constructor(
    readonly gateway: StaffGateway,
    private readonly signingKeys: readonly StaffSigningKey[],
    origin: string,
  ) {
    this.host = new URL(origin).host;
  }

  private readonly host: string;

  async permits(request: RawBodyRequest<FastifyRequest>) {
    const { authorization, origin, cookie, host } = request.headers;
    const target = request.raw.url;
    if (
      origin !== undefined ||
      cookie !== undefined ||
      host !== this.host ||
      request.headers['x-forwarded-proto'] !== 'https' ||
      typeof authorization !== 'string' ||
      request.raw.rawHeaders.filter(
        (name, index) =>
          index % 2 === 0 && name.toLowerCase() === 'authorization',
      ).length !== 1 ||
      !request.rawBody ||
      !target ||
      target.split('?', 1)[0] !== staffApiPath
    )
      return false;
    const claim = verifyStaffRequest(
      { method: request.method, target, body: request.rawBody },
      authorization,
      this.signingKeys,
    );
    return (
      claim !== undefined && (await this.gateway.claimSignedRequest(claim))
    );
  }

  onApplicationShutdown() {
    return this.gateway.close();
  }
}

const denied = { ok: false };
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

async function dispatch(service: StaffGateway, body: unknown) {
  if (
    !record(body) ||
    Object.keys(body).length !== 2 ||
    !Array.isArray(body.args)
  )
    return denied;
  const args: unknown[] = body.args;
  if (body.method === 'registrationMode' && args.length === 0)
    return { ok: true, mode: await service.registrationMode() };
  const [a, b, c, d, e] = args;
  if (typeof a !== 'string') return denied;
  if (body.method === 'session' && args.length === 2 && typeof b === 'boolean')
    return service.session(a, b);
  if (body.method === 'signOut' && args.length === 2 && typeof b === 'boolean')
    return service.signOut(a, b);
  if (typeof b !== 'string') return denied;
  if (args.length === 2) {
    if (body.method === 'renewMfa') return service.renewMfa(a, b);
    if (body.method === 'applyForStaff') return service.applyForStaff(a, b);
    if (body.method === 'redeem') return service.redeem(a, b);
    if (body.method === 'disable') return service.disable(a, b);
    if (body.method === 'revokeInvitation')
      return service.revokeInvitation(a, b);
  }
  if (body.method === 'admin' && args.length === 3 && record(c))
    return service.admin(a, b, c);
  if (body.method === 'redeem' && args.length === 3 && typeof c === 'boolean')
    return service.redeem(a, b, c);
  if (typeof c !== 'string') return denied;
  if (args.length === 3) {
    if (body.method === 'password') return service.password(a, b, c);
    if (body.method === 'verify') return service.verify(a, b, c);
    if (body.method === 'recover') return service.recover(a, b, c);
  }
  if (args.length === 4) {
    if (body.method === 'enroll' && typeof d === 'string')
      return service.enroll(a, b, c, d);
    if (body.method === 'completeProfile' && typeof d === 'string')
      return service.completeProfile(a, b, c, d);
    if (body.method === 'invite' && (d === null || typeof d === 'string'))
      return service.invite(a, b, c, d ?? undefined);
  }
  if (
    body.method === 'invite' &&
    args.length === 5 &&
    (d === null || typeof d === 'string') &&
    (e === null || typeof e === 'number')
  )
    return service.invite(a, b, c, d ?? undefined, e ?? undefined);
  return denied;
}

@Controller(staffApiPath)
export class StaffController {
  constructor(
    @Inject(STAFF_API) private readonly staff: HostedStaffApi | undefined,
  ) {}

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store, private')
  @Header('Referrer-Policy', 'no-referrer')
  async command(
    @Req() request: RawBodyRequest<FastifyRequest>,
    @Body() body: unknown,
  ) {
    let authenticated: boolean | undefined;
    try {
      authenticated = await this.staff?.permits(request);
    } catch {
      throw new ServiceUnavailableException();
    }
    if (!authenticated || !this.staff) throw new NotFoundException();
    try {
      return await dispatch(this.staff.gateway, body);
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
