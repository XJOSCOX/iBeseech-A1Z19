import process from 'node:process';
import { cookies } from 'next/headers';
import { readFounderApi } from '@ibeseech/configuration/server';
import {
  developmentStatus,
  localStaffRuntime,
  staffCookies,
} from '@/features/access/server';

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

export async function overviewData(areas: readonly string[], role?: string) {
  const service = localStaffRuntime()?.service;
  const token = (await cookies()).get(staffCookies.session)?.value;
  async function read(operation: string, allowed = true) {
    if (!allowed || !service || !token) return undefined;
    try {
      const result = await service.admin(token, operation, {});
      return result.ok ? result : undefined;
    } catch {
      return undefined;
    }
  }

  const [registration, staff, onboarding, account, health] = await Promise.all([
    read('registration.status', areas.includes('configuration')),
    read('capacity.view', role === 'founder'),
    read('onboarding.state', areas.includes('onboarding')),
    read('account.sessions'),
    developmentStatus(),
  ]);
  const occupancy = staff?.occupancy;
  return {
    admitted: count(registration?.admitted),
    reserved: count(registration?.reserved),
    capacity: count(registration?.effectiveMaximum),
    slots: count(registration?.slots),
    staff: count(
      occupancy && typeof occupancy === 'object' && 'total' in occupancy
        ? occupancy.total
        : undefined,
    ),
    revision: count(onboarding?.revision),
    sessions: Array.isArray(account?.sessions)
      ? account.sessions.length
      : undefined,
    status: health.status,
  };
}

export type OverviewData = Awaited<ReturnType<typeof overviewData>>;

async function backendBuild() {
  const remote = readFounderApi(process.env);
  if (!remote) return undefined;
  try {
    const response = await fetch(new URL('/version', remote.origin), {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return undefined;
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object') return undefined;
    const version = count('version' in payload ? payload.version : undefined);
    const build = count('build' in payload ? payload.build : undefined);
    return version !== undefined && build !== undefined
      ? { version, build }
      : undefined;
  } catch {
    return undefined;
  }
}

export async function systemStatusData() {
  const [health, build] = await Promise.all([
    developmentStatus(),
    backendBuild(),
  ]);
  return { ...health, build };
}

export type SystemStatusData = Awaited<ReturnType<typeof systemStatusData>>;
