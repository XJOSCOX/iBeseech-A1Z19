import { NextRequest, NextResponse } from 'next/server';
import { staffToken } from '@ibeseech/database/staff';
import { founderLoopbackOrigin } from '@/config/founder';
import { localStaffRuntime, staffCookies } from '@/features/access/server';

const opaque = /^[A-Za-z0-9_-]{43}$/;
const noStore = {
  'Cache-Control': 'no-store, private',
  'Referrer-Policy': 'no-referrer',
};
const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: noStore });
const denied = () => reply({ ok: false }, 403);

function cookie(
  response: NextResponse,
  name: string,
  value: string,
  maxAge: number,
) {
  response.cookies.set(name, value, {
    maxAge,
    secure: true,
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
  });
}

async function readInput(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 12_288) return undefined;
      text += decoder.decode(part.value, { stream: true });
    }
    const result: unknown = JSON.parse(text + decoder.decode());
    const input =
      result !== null && typeof result === 'object' && !Array.isArray(result)
        ? (result as Record<string, unknown>)
        : undefined;
    return bytes <= 4096 || input?.action === 'admin' ? input : undefined;
  } catch {
    return undefined;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export async function POST(request: NextRequest) {
  const local = localStaffRuntime();
  const origin = founderLoopbackOrigin(request.headers.get('host'));
  if (!local || !origin) return reply({ ok: false }, 404);
  if (
    request.headers.get('origin') !== origin ||
    request.headers.get('content-type') !== 'application/json'
  )
    return denied();
  const payload = await readInput(request);
  if (!payload) return reply({ ok: false }, 400);
  const field = (key: string) =>
    typeof payload[key] === 'string' ? payload[key] : '';
  const stored = (key: keyof typeof staffCookies) =>
    request.cookies.get(staffCookies[key])?.value ?? '';
  const session = stored('session');
  const { service } = local;
  try {
    if (payload.action === 'prepare') {
      if (field('entry') !== local.path) {
        const status = await service.session(session);
        if (!status.ok)
          return status.locked
            ? reply({ ok: false, locked: true }, 401)
            : denied();
      }
      const existing = stored('browser');
      const browser = opaque.test(existing) ? existing : staffToken();
      const response = reply({
        ok: true,
        csrf: service.crypto.digest('csrf', browser),
      });
      cookie(response, staffCookies.browser, browser, 900);
      return response;
    }
    const browser = stored('browser');
    if (
      !opaque.test(browser) ||
      !service.crypto.csrfMatches(
        browser,
        request.headers.get('x-staff-csrf') ?? '',
      )
    )
      return denied();
    if (payload.action === 'activity' || payload.action === 'session-status') {
      const status = await service.session(
        session,
        payload.action === 'activity',
      );
      return status.ok
        ? reply({ ok: true, lockRemainingMs: status.lockRemainingMs })
        : reply({ ok: false, locked: status.locked }, 401);
    }
    if (payload.action === 'renew-mfa') {
      const result = await service.renewMfa(session, field('code'));
      return result.ok ? reply({ ok: true }) : denied();
    }
    if (payload.action === 'password' || payload.action === 'enroll') {
      if (field('entry') !== local.path) return denied();
      const result =
        payload.action === 'password'
          ? await service.password(field('email'), field('password'), browser)
          : await service.enroll(
              field('email'),
              field('password'),
              field('invitation'),
              browser,
            );
      if (!result.ok) return denied();
      const response = reply({ ok: true, setupKey: result.setupKey });
      cookie(response, staffCookies.challenge, result.token, 300);
      cookie(response, staffCookies.gateway, '', 0);
      return response;
    }
    if (payload.action === 'registration-mode' || payload.action === 'apply') {
      if (field('entry') !== local.path) return denied();
      if (payload.action === 'registration-mode')
        return reply({ ok: true, mode: await service.registrationMode() });
      const result = await service.applyForStaff(field('name'), field('email'));
      return result.ok ? reply({ ok: true }) : denied();
    }
    if (payload.action === 'verify') {
      const result = await service.verify(
        stored('challenge'),
        browser,
        field('code'),
      );
      if (!result.ok) return denied();
      const response = reply({ ok: true, codes: result.codes });
      cookie(response, staffCookies.challenge, '', 0);
      cookie(response, staffCookies.gateway, result.gateway, 300);
      return response;
    }
    if (payload.action === 'recover') {
      const result = await service.recover(
        stored('challenge'),
        browser,
        field('code'),
      );
      if (!result.ok) return denied();
      const response = reply({ ok: true, setupKey: result.setupKey });
      cookie(response, staffCookies.challenge, result.token, 300);
      return response;
    }
    if (payload.action === 'redeem' || payload.action === 'profile') {
      if (field('entry') !== local.path) return denied();
      const gateway = stored('gateway');
      const result =
        payload.action === 'profile'
          ? await service.completeProfile(
              gateway,
              browser,
              field('name'),
              field('email'),
            )
          : await service.redeem(
              gateway,
              browser,
              payload.acknowledged === true,
            );
      if (!result.ok)
        return 'profileRequired' in result && result.profileRequired
          ? reply({ ok: false, profileRequired: true })
          : denied();
      const response = reply({ ok: true });
      cookie(response, staffCookies.gateway, '', 0);
      cookie(response, staffCookies.session, result.session, result.lifetime);
      return response;
    }
    if (payload.action === 'invite') {
      const result = await service.invite(
        session,
        field('email'),
        field('role'),
        field('department') || undefined,
        field('expiresHours') ? Number(field('expiresHours')) : undefined,
      );
      return result.ok ? reply(result) : denied();
    }
    if (payload.action === 'admin') {
      const args = payload.input;
      if (
        !args ||
        typeof args !== 'object' ||
        Array.isArray(args) ||
        !field('operation')
      )
        return reply({ ok: false }, 400);
      const result = await service.admin(
        session,
        field('operation'),
        args as Record<string, unknown>,
      );
      if (!result.ok) {
        if (
          field('operation') === 'member.identity' &&
          result.error === 'recent_mfa_required'
        )
          return reply({ ok: false, error: 'recent_mfa_required' }, 403);
        if (
          ['onboarding.', 'location.', 'market.'].some((prefix) =>
            field('operation').startsWith(prefix),
          )
        ) {
          if (result.error === 'recent_mfa_required')
            return reply({ ok: false, error: result.error }, 403);
          if (result.error === 'conflict')
            return reply({ ok: false, error: 'conflict' }, 409);
          if (Array.isArray(result.errors))
            return reply({ ok: false, errors: result.errors }, 422);
        }
        return denied();
      }
      const response = reply(result);
      if (
        field('operation') === 'account.password.change' ||
        (field('operation') === 'account.session.revoke' &&
          result.current === true)
      )
        cookie(response, staffCookies.session, '', 0);
      return response;
    }
    if (payload.action === 'disable') {
      const result = await service.disable(session, field('target'));
      return result.ok ? reply({ ok: true }) : denied();
    }
    if (payload.action === 'revoke-invitation') {
      const result = await service.revokeInvitation(
        session,
        field('invitation'),
      );
      return result.ok ? reply({ ok: true }) : denied();
    }
    if (payload.action === 'signout' || payload.action === 'signout-all') {
      const result = await service.signOut(
        session,
        payload.action === 'signout-all',
      );
      const response = result.ok ? reply({ ok: true }) : denied();
      cookie(response, staffCookies.session, '', 0);
      cookie(response, staffCookies.browser, '', 0);
      return response;
    }
    return denied();
  } catch {
    return reply({ ok: false }, 503);
  }
}
