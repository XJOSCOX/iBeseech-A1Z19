import { Buffer } from 'node:buffer';
import { createHmac } from 'node:crypto';
import {
  staffApiPath,
  signStaffRequest,
  type StaffSigningKey,
} from '@ibeseech/configuration/server';
import { StaffCrypto, type StaffGateway } from '@ibeseech/database/staff';

type StaffMethods = Pick<
  StaffGateway,
  | 'session'
  | 'renewMfa'
  | 'signOut'
  | 'password'
  | 'enroll'
  | 'verify'
  | 'recover'
  | 'redeem'
  | 'completeProfile'
  | 'registrationMode'
  | 'invite'
  | 'disable'
  | 'revokeInvitation'
  | 'admin'
  | 'applyForStaff'
>;

export type FounderStaff = StaffMethods & {
  crypto: Pick<StaffCrypto, 'digest' | 'csrfMatches'>;
};

export function remoteStaff(
  origin: string,
  key: StaffSigningKey,
): FounderStaff {
  type RemoteMethods = Omit<StaffMethods, 'registrationMode'> & {
    registrationMode: () => Promise<{
      mode: Awaited<ReturnType<StaffGateway['registrationMode']>>;
    }>;
  };
  async function send<Method extends keyof RemoteMethods>(
    method: Method,
    ...args: Parameters<RemoteMethods[Method]>
  ): Promise<Awaited<ReturnType<RemoteMethods[Method]>>> {
    const url = new URL(staffApiPath, origin);
    if (url.protocol !== 'https:')
      throw new Error('Hosted staff API requires HTTPS.');
    const body = Buffer.from(JSON.stringify({ method, args }));
    const authorization = signStaffRequest(
      { method: 'POST', target: url.pathname + url.search, body },
      key,
    );
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json',
      },
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (
      !response.ok ||
      !response.headers.get('content-type')?.startsWith('application/json')
    )
      throw new Error('Hosted staff API is unavailable.');
    return (await response.json()) as Awaited<
      ReturnType<RemoteMethods[Method]>
    >;
  }
  return {
    // CSRF is checked on the loopback web origin. The hosted custody key stays on Render.
    crypto: new StaffCrypto(
      createHmac('sha256', Buffer.from(key.secret, 'base64url'))
        .update('ibeseech-founder-loopback-csrf-v1')
        .digest('base64url'),
    ),
    session: (token, touch = false) => send('session', token, touch),
    renewMfa: (...args) => send('renewMfa', ...args),
    signOut: (...args) => send('signOut', ...args),
    password: (...args) => send('password', ...args),
    enroll: (...args) => send('enroll', ...args),
    applyForStaff: (...args) => send('applyForStaff', ...args),
    registrationMode: async () => (await send('registrationMode')).mode,
    verify: (...args) => send('verify', ...args),
    recover: (...args) => send('recover', ...args),
    redeem: (...args) => send('redeem', ...args),
    completeProfile: (...args) => send('completeProfile', ...args),
    invite: (...args) => send('invite', ...args),
    disable: (...args) => send('disable', ...args),
    revokeInvitation: (...args) => send('revokeInvitation', ...args),
    admin: (token, operation, input = {}) =>
      send('admin', token, operation, input),
  };
}
