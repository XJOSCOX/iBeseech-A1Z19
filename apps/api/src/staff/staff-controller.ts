import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import { staffApiPath } from '@ibeseech/configuration/server';
import { StaffGateway } from '@ibeseech/database/staff';
import {
  Body,
  Controller,
  Header,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';

export const STAFF_API = Symbol('STAFF_API');

export class HostedStaffApi {
  constructor(
    readonly gateway: StaffGateway,
    private readonly transportKey: string,
  ) {}

  permits(authorization?: string) {
    if (typeof authorization !== 'string') return false;
    const expected = Buffer.from(`Staff ${this.transportKey}`);
    const provided = Buffer.from(authorization);
    return (
      expected.length === provided.length && timingSafeEqual(expected, provided)
    );
  }

  onApplicationShutdown() {
    return this.gateway.close();
  }
}

const denied = { ok: false };
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function dispatch(service: StaffGateway, body: unknown) {
  if (
    !record(body) ||
    Object.keys(body).length !== 2 ||
    !Array.isArray(body.args)
  )
    return denied;
  const args: unknown[] = body.args;
  const [a, b, c, d] = args;
  if (typeof a !== 'string') return denied;
  if (body.method === 'session' && args.length === 2 && typeof b === 'boolean')
    return service.session(a, b);
  if (body.method === 'signOut' && args.length === 2 && typeof b === 'boolean')
    return service.signOut(a, b);
  if (typeof b !== 'string') return denied;
  if (args.length === 2) {
    if (body.method === 'redeem') return service.redeem(a, b);
    if (body.method === 'disable') return service.disable(a, b);
    if (body.method === 'revokeInvitation')
      return service.revokeInvitation(a, b);
  }
  if (body.method === 'admin' && args.length === 3 && record(c))
    return service.admin(a, b, c);
  if (typeof c !== 'string') return denied;
  if (args.length === 3) {
    if (body.method === 'password') return service.password(a, b, c);
    if (body.method === 'verify') return service.verify(a, b, c);
    if (body.method === 'recover') return service.recover(a, b, c);
  }
  if (args.length === 4) {
    if (body.method === 'enroll' && typeof d === 'string')
      return service.enroll(a, b, c, d);
    if (body.method === 'invite' && (d === null || typeof d === 'string'))
      return service.invite(a, b, c, d ?? undefined);
  }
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
    @Headers('authorization') authorization: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Body() body: unknown,
  ) {
    if (
      origin !== undefined ||
      cookie !== undefined ||
      !this.staff?.permits(authorization)
    )
      throw new NotFoundException();
    try {
      return await dispatch(this.staff.gateway, body);
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
