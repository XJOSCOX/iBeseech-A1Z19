import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { EnvironmentInput } from './validation.js';

export type StaffRegistrationMode = 'closed' | 'invite_only' | 'open';
export type StaffRegistrationRole =
  'founder' | 'administrator' | 'moderator' | 'reviewer';
const codeVariable = /^(FOUNDER|ADMINISTRATOR|MODERATOR|REVIEWER)_[1-9][0-9]*$/;
const capacityDefaults = {
  STAFF_MAX_ACCOUNTS: 100,
  STAFF_MAX_FOUNDERS: 1,
  STAFF_MAX_ADMINISTRATORS: 5,
  STAFF_MAX_MODERATORS: 20,
  STAFF_MAX_REVIEWERS: 30,
} as const;

export function readStaffCapacity(input: EnvironmentInput) {
  function read(name: keyof typeof capacityDefaults) {
    const value = input[name];
    if (value === undefined) return capacityDefaults[name];
    if (!/^\d+$/.test(value) || Number(value) > 2_147_483_647) return 0;
    return Number(value);
  }
  return {
    total: read('STAFF_MAX_ACCOUNTS'),
    founder: read('STAFF_MAX_FOUNDERS'),
    administrator: read('STAFF_MAX_ADMINISTRATORS'),
    moderator: read('STAFF_MAX_MODERATORS'),
    reviewer: read('STAFF_MAX_REVIEWERS'),
  };
}

export function staffRegistrationInputs(
  input: EnvironmentInput,
): EnvironmentInput {
  return Object.fromEntries(
    Object.entries(input).filter(
      ([name]) =>
        name === 'STAFF_REGISTRATION_MODE' ||
        Object.hasOwn(capacityDefaults, name) ||
        codeVariable.test(name),
    ),
  );
}

export function staffAuthorizationCodeDigest(input: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(input)) return undefined;
  const bytes = Buffer.from(input, 'base64url');
  if (
    bytes.length !== 32 ||
    bytes.toString('base64url') !== input ||
    bytes.every((byte) => byte === 0)
  )
    return undefined;
  return createHash('sha256')
    .update('ibeseech-staff-registration-code-v1\0')
    .update(bytes)
    .digest('hex');
}

export interface StaffRegistrationPolicy {
  readonly mode: StaffRegistrationMode;
  roleForCode(digest: string): StaffRegistrationRole | undefined;
}

export function readStaffRegistration(
  input: EnvironmentInput,
): StaffRegistrationPolicy {
  const mode = input.STAFF_REGISTRATION_MODE ?? 'invite_only';
  const closed: StaffRegistrationPolicy = {
    mode: 'closed',
    roleForCode: () => undefined,
  };
  if (mode !== 'invite_only' && mode !== 'open') return closed;
  const codes = new Map<string, StaffRegistrationRole>();
  for (const [name, value] of Object.entries(input)) {
    const role = codeVariable.exec(name)?.[1]?.toLowerCase() as
      StaffRegistrationRole | undefined;
    if (!role || !value) continue;
    const digest = staffAuthorizationCodeDigest(value);
    if (!digest || codes.has(digest)) return closed;
    codes.set(digest, role);
  }
  return { mode, roleForCode: (digest) => codes.get(digest) };
}
