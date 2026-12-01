import process from 'node:process';
import { headers, cookies } from 'next/headers';
import {
  parseServerConfiguration,
  readFounderApi,
} from '@ibeseech/configuration/server';
import { StaffGateway } from '@ibeseech/database/staff';
import { founderConfig } from '@/config/founder';
import { remoteStaff, type FounderStaff } from './remote-staff';

const { host, port } = founderConfig.address;
export const authorityHost = `${host}:${port}`;
export const authorityOrigin = `http://${authorityHost}`;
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
    const remote = readFounderApi({
      STAFF_API_BACKEND_URL: process.env.STAFF_API_BACKEND_URL,
      STAFF_API_TRANSPORT_KEY: process.env.STAFF_API_TRANSPORT_KEY,
    });
    const entry = config.status === 'ready' && config.readPrivateGatewayPath();
    if (remote && entry && entry.status === 'configured') {
      runtime = {
        service: remoteStaff(remote.origin, remote.key),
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
  return (await headers()).get('host') === authorityHost;
}

export async function protectedStaff() {
  const local = localStaffRuntime();
  const request = await headers();
  if (!local || request.get('host') !== authorityHost) return undefined;
  const token = (await cookies()).get(staffCookies.session)?.value;
  if (!token) return undefined;
  try {
    const prefetch =
      request.has('next-router-prefetch') ||
      /prefetch/.test(
        request.get('sec-purpose') ?? request.get('purpose') ?? '',
      );
    const result = await local.service.session(token, !prefetch);
    return result.ok ? result : undefined;
  } catch {
    return undefined;
  }
}
