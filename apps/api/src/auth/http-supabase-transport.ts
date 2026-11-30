import { Buffer } from 'node:buffer';
import { isRecord, ProviderFailure, uuidPattern } from './provider-contract.js';
import type {
  SupabaseGrant,
  SupabaseTransport,
} from './supabase-password-adapter.js';

const maximumResponseBytes = 32_768;
const deniedGrantCodes = new Set([
  'invalid_credentials',
  'email_not_confirmed',
  'user_banned',
  'session_not_found',
  'refresh_token_not_found',
  'refresh_token_already_used',
]);
const duplicateCodes = new Set(['email_exists', 'user_already_exists']);

type Operation = 'grant' | 'keys' | 'provision' | 'revoke';

interface Settings {
  readonly origin: string;
  readonly publishableKey: string;
  readonly secretKey?: string;
  readonly allowLoopback: boolean;
}

export class HttpSupabaseTransport implements SupabaseTransport {
  private readonly origin: string;

  constructor(
    private readonly settings: Settings,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const url = new URL(settings.origin);
    const managed =
      url.protocol === 'https:' &&
      !url.port &&
      /^[a-z0-9]+\.supabase\.co$/.test(url.hostname);
    const local =
      settings.allowLoopback &&
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if (
      (!managed && !local) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error('Authentication provider origin is invalid.');
    }
    this.origin = url.origin;
  }

  async grant(input: SupabaseGrant, signal: AbortSignal): Promise<unknown> {
    const { grant_type: kind, ...body } = input;
    const url = new URL('/auth/v1/token', this.origin);
    url.searchParams.set('grant_type', kind);
    return this.request(url, 'grant', signal, body);
  }

  jwks(signal: AbortSignal): Promise<unknown> {
    return this.request(
      new URL('/auth/v1/.well-known/jwks.json', this.origin),
      'keys',
      signal,
    );
  }

  async provisionPassword(
    input: { email: string; password: string },
    signal: AbortSignal,
    reference: string,
    onPasswordGrant?: () => void,
  ): Promise<unknown> {
    if (!uuidPattern.test(reference) || !this.settings.secretKey) {
      throw new ProviderFailure('unavailable');
    }
    const result = await this.request(
      new URL('/auth/v1/admin/users', this.origin),
      'provision',
      signal,
      {
        email: input.email,
        password: input.password,
        email_confirm: true,
        app_metadata: { ibeseech_registration_reference: reference },
      },
    );
    if (isRecord(result) && result.outcome === 'duplicate') return result;
    if (
      !isRecord(result) ||
      typeof result.id !== 'string' ||
      !uuidPattern.test(result.id) ||
      result.is_anonymous !== false ||
      typeof result.email !== 'string' ||
      result.email.toLowerCase() !== input.email.toLowerCase() ||
      !isRecord(result.app_metadata) ||
      result.app_metadata.ibeseech_registration_reference !== reference
    ) {
      throw new ProviderFailure('unavailable', true);
    }
    try {
      onPasswordGrant?.();
      const grant = await this.grant(
        { grant_type: 'password', ...input },
        signal,
      );
      if (!isRecord(grant) || typeof grant.access_token !== 'string') {
        throw new ProviderFailure('unavailable', true);
      }
      return {
        outcome: 'candidate',
        subject: result.id,
        access_token: grant.access_token,
        revokeAfterVerification: true,
      };
    } catch (error) {
      throw new ProviderFailure(
        error instanceof ProviderFailure && error.category === 'timeout'
          ? 'timeout'
          : 'unavailable',
        true,
        error instanceof ProviderFailure && error.category === 'denied'
          ? 'provider-http'
          : error instanceof ProviderFailure
            ? error.diagnosticCategory
            : undefined,
      );
    }
  }

  async revokeLocal(accessToken: string, signal: AbortSignal): Promise<void> {
    if (
      accessToken.length > 8192 ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken)
    ) {
      throw new ProviderFailure('unavailable', true);
    }
    const url = new URL('/auth/v1/logout', this.origin);
    url.searchParams.set('scope', 'local');
    await this.request(url, 'revoke', signal, undefined, accessToken);
  }

  private async request(
    url: URL,
    operation: Operation,
    signal: AbortSignal,
    body?: object,
    userToken?: string,
  ): Promise<unknown> {
    const apikey =
      operation === 'provision'
        ? this.settings.secretKey
        : this.settings.publishableKey;
    if (!apikey) throw new ProviderFailure('unavailable');
    const headers = new Headers({ apikey, accept: 'application/json' });
    if (body) headers.set('content-type', 'application/json');
    if (userToken) headers.set('authorization', 'Bearer ' + userToken);
    let reply: Response | undefined;
    try {
      reply = await this.fetcher(url, {
        method: operation === 'keys' ? 'GET' : 'POST',
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal,
        redirect: 'error',
        cache: 'no-store',
      });
      if (operation === 'revoke' && reply.status === 204) {
        await reply.body?.cancel();
        return;
      }
      const parsed = await this.readJson(reply);
      if (reply.ok && operation !== 'revoke') return parsed;
      const code = isRecord(parsed) ? parsed.error_code : undefined;
      if (
        typeof code === 'string' &&
        [400, 401, 403, 409, 422].includes(reply.status)
      ) {
        if (operation === 'grant' && deniedGrantCodes.has(code))
          throw new ProviderFailure('denied');
        if (operation === 'provision' && duplicateCodes.has(code))
          return { outcome: 'duplicate' };
      }
      throw new ProviderFailure(
        'unavailable',
        operation !== 'keys',
        'provider-http',
      );
    } catch (error) {
      if (error instanceof ProviderFailure) throw error;
      throw new ProviderFailure(
        signal.aborted ? 'timeout' : 'unavailable',
        operation !== 'keys',
        signal.aborted
          ? undefined
          : !reply
            ? 'connection'
            : !reply.ok
              ? 'provider-http'
              : undefined,
      );
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    const type = response.headers.get('content-type')?.split(';')[0]?.trim();
    if (
      type !== 'application/json' ||
      !response.body ||
      Number(response.headers.get('content-length')) > maximumResponseBytes
    ) {
      await response.body?.cancel();
      throw new Error('Provider payload is unavailable.');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maximumResponseBytes)
          throw new Error('Provider payload exceeded its bound.');
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } finally {
      void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
}
