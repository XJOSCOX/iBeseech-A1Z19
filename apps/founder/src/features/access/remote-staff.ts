import { staffApiPath } from '@ibeseech/configuration/server';
import { StaffCrypto, type StaffGateway } from '@ibeseech/database/staff';

type StaffMethods = Pick<
  StaffGateway,
  | 'session'
  | 'signOut'
  | 'password'
  | 'enroll'
  | 'verify'
  | 'recover'
  | 'redeem'
  | 'invite'
  | 'disable'
  | 'revokeInvitation'
  | 'admin'
>;

export type FounderStaff = StaffMethods & {
  crypto: Pick<StaffCrypto, 'digest' | 'csrfMatches'>;
};

export function remoteStaff(origin: string, key: string): FounderStaff {
  async function send<Method extends keyof StaffMethods>(
    method: Method,
    ...args: Parameters<StaffMethods[Method]>
  ): Promise<Awaited<ReturnType<StaffMethods[Method]>>> {
    const response = await fetch(`${origin}${staffApiPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Staff ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ method, args }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    });
    if (
      !response.ok ||
      !response.headers.get('content-type')?.startsWith('application/json')
    )
      throw new Error('Hosted staff API is unavailable.');
    return (await response.json()) as Awaited<ReturnType<StaffMethods[Method]>>;
  }
  return {
    // CSRF is checked on the loopback web origin. The hosted custody key stays on Render.
    crypto: new StaffCrypto(key),
    session: (token, touch = false) => send('session', token, touch),
    signOut: (...args) => send('signOut', ...args),
    password: (...args) => send('password', ...args),
    enroll: (...args) => send('enroll', ...args),
    verify: (...args) => send('verify', ...args),
    recover: (...args) => send('recover', ...args),
    redeem: (...args) => send('redeem', ...args),
    invite: (token, email, role, department) =>
      send('invite', token, email, role, department),
    disable: (...args) => send('disable', ...args),
    revokeInvitation: (...args) => send('revokeInvitation', ...args),
    admin: (token, operation, input = {}) =>
      send('admin', token, operation, input),
  };
}
