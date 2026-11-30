import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import {
  isRecord,
  ProviderFailure,
  uuidPattern,
  type AuthenticationEnvironment,
  type ProviderIdentity,
} from './provider-contract.js';

type Algorithm = 'ES256' | 'RS256';

export interface LocalTokenPolicy {
  readonly issuer: string;
  readonly audience: string;
  readonly algorithms: readonly Algorithm[];
  readonly clockSkewSeconds: number;
  readonly environment?: AuthenticationEnvironment;
  readonly environmentClaim?: string;
  readonly requiredRole?: 'authenticated';
}

const encoded = /^[A-Za-z0-9_-]+$/;
const keyId = /^[A-Za-z0-9._-]{1,128}$/;
const jwksTtlMs = 300_000;
const minRefreshMs = 3_000;

function invalid(): never {
  throw new ProviderFailure('denied');
}

function decodeObject(segment: string): Record<string, unknown> {
  try {
    const bytes = Buffer.from(segment, 'base64url');
    if (bytes.toString('base64url') !== segment) invalid();
    const decoded: unknown = JSON.parse(bytes.toString('utf8'));
    if (isRecord(decoded)) return decoded;
  } catch {
    invalid();
  }
  return invalid();
}

function buildKey(
  jwk: Record<string, unknown>,
  algorithm: Algorithm,
): KeyObject {
  try {
    if (
      (jwk.alg !== undefined && jwk.alg !== algorithm) ||
      (jwk.use !== undefined && jwk.use !== 'sig') ||
      (jwk.key_ops !== undefined &&
        (!Array.isArray(jwk.key_ops) || !jwk.key_ops.includes('verify')))
    )
      invalid();
    if (
      algorithm === 'ES256' &&
      jwk.kty === 'EC' &&
      jwk.crv === 'P-256' &&
      typeof jwk.x === 'string' &&
      typeof jwk.y === 'string' &&
      jwk.x.length === 43 &&
      jwk.y.length === 43 &&
      encoded.test(jwk.x) &&
      encoded.test(jwk.y)
    ) {
      return createPublicKey({
        key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y },
        format: 'jwk',
      });
    }
    if (
      algorithm === 'RS256' &&
      jwk.kty === 'RSA' &&
      typeof jwk.n === 'string' &&
      typeof jwk.e === 'string' &&
      jwk.n.length <= 684 &&
      jwk.e.length <= 8 &&
      encoded.test(jwk.n) &&
      encoded.test(jwk.e)
    ) {
      const key = createPublicKey({
        key: { kty: 'RSA', n: jwk.n, e: jwk.e },
        format: 'jwk',
      });
      const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
      if (bits >= 2048 && bits <= 4096) return key;
    }
  } catch {
    invalid();
  }
  return invalid();
}

export class LocalProviderTokenVerifier {
  private keys: readonly Record<string, unknown>[] = [];
  private expires = 0;
  private retryAt = 0;
  private loading?: Promise<void>;
  private readonly policy: LocalTokenPolicy;

  constructor(
    policy: LocalTokenPolicy,
    private readonly fetchKeys: () => Promise<unknown>,
    private readonly now = Date.now,
  ) {
    if (
      !policy.issuer ||
      !policy.audience ||
      policy.algorithms.length === 0 ||
      policy.algorithms.some(
        (value) => value !== 'ES256' && value !== 'RS256',
      ) ||
      !Number.isSafeInteger(policy.clockSkewSeconds) ||
      policy.clockSkewSeconds < 0 ||
      policy.clockSkewSeconds > 60
    )
      throw new Error('Invalid local token policy.');
    this.policy = { ...policy, algorithms: [...policy.algorithms] };
  }

  private refresh(): Promise<void> {
    if (this.loading) return this.loading;
    const now = this.now();
    if (now < this.retryAt) return Promise.resolve();
    this.retryAt = now + minRefreshMs;
    this.loading = this.fetchKeys()
      .then((document) => {
        if (
          !isRecord(document) ||
          !Array.isArray(document.keys) ||
          document.keys.length === 0 ||
          document.keys.length > 8 ||
          !document.keys.every(
            (key) =>
              isRecord(key) &&
              typeof key.kid === 'string' &&
              keyId.test(key.kid),
          ) ||
          new Set(document.keys.map((key) => key.kid)).size !==
            document.keys.length
        )
          throw new ProviderFailure('unavailable');
        this.keys = document.keys;
        this.expires = this.now() + jwksTtlMs;
      })
      .finally(() => {
        this.loading = undefined;
      });
    return this.loading;
  }

  async verify(token: string): Promise<ProviderIdentity> {
    if (token.length > 8192) invalid();
    const [headerPart, payloadPart, signaturePart, ...extra] = token.split('.');
    if (
      !headerPart ||
      !payloadPart ||
      !signaturePart ||
      extra.length ||
      ![headerPart, payloadPart, signaturePart].every((part) =>
        encoded.test(part),
      )
    )
      invalid();
    const header = decodeObject(headerPart);
    const { alg, kid } = header;
    if (
      (alg !== 'ES256' && alg !== 'RS256') ||
      !this.policy.algorithms.includes(alg) ||
      typeof kid !== 'string' ||
      !keyId.test(kid) ||
      header.crit !== undefined ||
      header.jku !== undefined ||
      header.jwk !== undefined ||
      header.x5u !== undefined ||
      (header.typ !== undefined && header.typ !== 'JWT')
    )
      invalid();

    let key = this.keys.find((candidate) => candidate.kid === kid);
    if (!key || this.expires <= this.now()) {
      await this.refresh();
      key = this.keys.find((candidate) => candidate.kid === kid);
    }
    if (!key || this.expires <= this.now()) invalid();
    const publicKey = buildKey(key, alg);
    const signature = Buffer.from(signaturePart, 'base64url');
    if (
      signature.toString('base64url') !== signaturePart ||
      !verify(
        'sha256',
        Buffer.from(`${headerPart}.${payloadPart}`),
        alg === 'ES256'
          ? { key: publicKey, dsaEncoding: 'ieee-p1363' }
          : publicKey,
        signature,
      )
    )
      invalid();
    return this.claims(decodeObject(payloadPart));
  }

  private claims(claims: Record<string, unknown>): ProviderIdentity {
    const { iss, aud, exp, nbf, sub, session_id, amr } = claims;
    const now = this.now() / 1000;
    const audience = Array.isArray(aud) && aud.length === 1 ? aud[0] : aud;
    if (
      iss !== this.policy.issuer ||
      audience !== this.policy.audience ||
      (this.policy.environmentClaim !== undefined &&
        claims[this.policy.environmentClaim] !==
          (this.policy.environment ?? 'local')) ||
      claims.is_anonymous !== false ||
      (this.policy.requiredRole !== undefined &&
        claims.role !== this.policy.requiredRole) ||
      typeof exp !== 'number' ||
      !Number.isSafeInteger(exp) ||
      exp <= now ||
      (nbf !== undefined &&
        (typeof nbf !== 'number' ||
          !Number.isSafeInteger(nbf) ||
          nbf >= exp ||
          nbf > now + this.policy.clockSkewSeconds)) ||
      typeof sub !== 'string' ||
      !uuidPattern.test(sub) ||
      typeof session_id !== 'string' ||
      !uuidPattern.test(session_id) ||
      !Array.isArray(amr) ||
      amr.length === 0 ||
      amr.length > 4 ||
      !amr.every(
        (entry) =>
          isRecord(entry) &&
          (entry.method === 'password' || entry.method === 'token_refresh'),
      ) ||
      !amr.some((entry) => isRecord(entry) && entry.method === 'password')
    )
      invalid();
    return {
      issuer: this.policy.issuer,
      subject: sub,
      providerSessionId: session_id,
      environment: this.policy.environment ?? 'local',
      method: 'PASSWORD',
      expiresAt: exp * 1000,
    };
  }
}
