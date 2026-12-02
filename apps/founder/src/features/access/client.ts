'use client';

export const staffMfaRenewed = 'ibeseech:staff-mfa-renewed';

export interface StaffResponse {
  ok: boolean;
  locked?: boolean;
  lockRemainingMs?: number;
  csrf?: string;
  setupKey?: string;
  codes?: string[];
  invitation?: string;
  [key: string]: unknown;
}

export async function staffRequest(
  action: string,
  values: Record<string, unknown>,
  entry?: string,
): Promise<StaffResponse> {
  const send = async (body: Record<string, unknown>, csrf?: string) => {
    const response = await fetch('/api/staff', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'X-Staff-CSRF': csrf } : {}),
      },
      cache: 'no-store',
      body: JSON.stringify(body),
    });
    return (await response.json()) as StaffResponse;
  };
  try {
    // MFA continuations already have a browser-bound challenge. The private
    // entry stays available in memory for preflight without being put in a URL.
    const prepared = await send({
      action: 'prepare',
      ...(entry ? { entry } : {}),
    });
    return prepared.ok && prepared.csrf
      ? await send(
          { action, ...values, ...(entry ? { entry } : {}) },
          prepared.csrf,
        )
      : prepared.locked
        ? { ok: false, locked: true }
        : { ok: false };
  } catch {
    return { ok: false };
  }
}
