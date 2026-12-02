import process from 'node:process';
import { headers, cookies } from 'next/headers';
import {
  parseServerConfiguration,
  readFounderApi,
  readStaffCapacity,
  readStaffRegistration,
} from '@ibeseech/configuration/server';
import { StaffGateway } from '@ibeseech/database/staff';
import { founderConfig, founderLoopbackOrigin } from '@/config/founder';
import { remoteStaff, type FounderStaff } from './remote-staff';

const { port } = founderConfig.address;
export const staffCookies = {
  browser: '__Host-ib-staff-browser',
  challenge: '__Host-ib-staff-challenge',
  gateway: '__Host-ib-staff-gateway',
  session: '__Host-ib-staff-session',
} as const;

let runtime: { service: FounderStaff; path: string } | undefined;
export function localStaffRuntime() {
  if (runtime) return runtime;
  const config = parseServerConfiguration({
    APP_NAME: 'iBeseech',
    APP_ENV: process.env.APP_ENV ?? 'local',
    PORT: String(port),
    LIMIT_USER: process.env.LIMIT_USER,
    PUBLIC_REGISTRATION_ALLOWED: process.env.PUBLIC_REGISTRATION_ALLOWED,
    ADMIN_GATEWAY_ENABLED: process.env.ADMIN_GATEWAY_ENABLED,
    ADMIN_GATEWAY_PATH: process.env.ADMIN_GATEWAY_PATH,
    ADMIN_STAFF_DATABASE_URL: process.env.ADMIN_STAFF_DATABASE_URL,
    ADMIN_STAFF_CRYPTO_KEY: process.env.ADMIN_STAFF_CRYPTO_KEY,
    ADMIN_ACCESS_TOKEN_TTL_SECONDS: process.env.ADMIN_ACCESS_TOKEN_TTL_SECONDS,
    ADMIN_SESSION_IDLE_TIMEOUT_SECONDS:
      process.env.ADMIN_SESSION_IDLE_TIMEOUT_SECONDS,
    ADMIN_SESSION_MAX_DURATION_SECONDS:
      process.env.ADMIN_SESSION_MAX_DURATION_SECONDS,
  });
  if (process.env.STAFF_API_BACKEND_URL !== undefined) {
    const remote = readFounderApi(process.env);
    const entry = config.status === 'ready' && config.readPrivateGatewayPath();
    if (remote && entry && entry.status === 'configured') {
      runtime = {
        service: remoteStaff(remote.origin, remote.signingKey),
        path: entry.value,
      };
    }
    return runtime;
  }
  const staff = config.status === 'ready' && config.readStaffGateway();
  if (staff && config.status === 'ready') {
    runtime = {
      path: staff.path,
      service: new StaffGateway({
        ...staff,
        staffRegistration: readStaffRegistration(process.env),
        staffCapacity: readStaffCapacity(process.env),
        registration: {
          maximum: config.registration.environmentMaximum,
          available: config.registration.publicRegistrationAvailable,
        },
      }),
    };
  }
  return runtime;
}

export async function hasLocalOrigin() {
  return founderLoopbackOrigin((await headers()).get('host')) !== undefined;
}

export async function protectedStaff() {
  const local = localStaffRuntime();
  const request = await headers();
  if (!local || !founderLoopbackOrigin(request.get('host'))) return undefined;
  const token = (await cookies()).get(staffCookies.session)?.value;
  if (!token) return undefined;
  try {
    const prefetch =
      request.has('next-router-prefetch') ||
      /prefetch/.test(
        request.get('sec-purpose') ?? request.get('purpose') ?? '',
      );
    const result = await local.service.session(token, !prefetch);
    if (!result.ok)
      return result.locked ? { locked: true as const } : undefined;
    const [navigation, profile] = await Promise.all([
      local.service.admin(token, 'navigation'),
      local.service.admin(token, 'account.profile').catch(() => undefined),
    ]);
    const contact = profile?.ok ? profile.contact : undefined;
    const name =
      contact &&
      typeof contact === 'object' &&
      'name' in contact &&
      typeof contact.name === 'string'
        ? contact.name.trim()
        : undefined;
    const areas =
      navigation.ok && Array.isArray(navigation.areas)
        ? navigation.areas.filter(
            (area): area is string => typeof area === 'string',
          )
        : ['', 'account', 'system-status', 'settings'];
    return { ...result, areas, name, locked: false as const };
  } catch {
    return undefined;
  }
}

export async function developmentStatus(): Promise<{
  status: 'ready' | 'not-ready' | 'fixture' | 'unavailable';
  responseMs?: number;
}> {
  const remote = readFounderApi(process.env);
  if (!remote) return { status: 'fixture' };
  try {
    const start = performance.now();
    const result = await fetch(new URL('/health/ready', remote.origin), {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    const responseMs = Math.round(performance.now() - start);
    if (result.status === 503) return { status: 'not-ready', responseMs };
    const payload: unknown = result.ok ? await result.json() : undefined;
    return typeof payload === 'object' &&
      payload &&
      'status' in payload &&
      payload.status === 'ready'
      ? { status: 'ready', responseMs }
      : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}
