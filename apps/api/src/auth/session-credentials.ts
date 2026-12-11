import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import {
  isRecord,
  uuidPattern,
  type AuthenticationEnvironment,
  type ProviderCredentials,
} from './provider-contract.js';

export type CredentialPurpose = 'access' | 'refresh';
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const versionPattern = /^[A-Za-z0-9_-]{1,24}$/;

interface SessionKey {
  readonly version: string;
  readonly digestKey: Uint8Array;
  readonly custodyKey: Uint8Array;
}

export class SessionCredentials {
  private readonly keys = new Map<
    string,
    { digest: Buffer; custody: Buffer }
  >();
  private readonly active: string;
  private readonly environment: AuthenticationEnvironment;

  constructor(
    digestKey: Uint8Array,
    custodyKey: Uint8Array,
    options: {
      version?: string;
      environment?: AuthenticationEnvironment;
      previous?: readonly SessionKey[];
    } = {},
  ) {
    this.active = options.version ?? 'v1';
    this.environment = options.environment ?? 'local';
    const material = new Set<string>();
    for (const key of [
      { version: this.active, digestKey, custodyKey },
      ...(options.previous ?? []),
    ]) {
      if (!versionPattern.test(key.version) || this.keys.has(key.version))
        throw new Error('Session key version is invalid.');
      const digest = Buffer.from(key.digestKey);
      const custody = Buffer.from(key.custodyKey);
      for (const bytes of [digest, custody]) {
        const fingerprint = bytes.toString('hex');
        if (
          bytes.length !== 32 ||
          !bytes.some((byte) => byte !== 0) ||
          material.has(fingerprint)
        )
          throw new Error('Session security keys are unavailable or overlap.');
        material.add(fingerprint);
      }
      this.keys.set(key.version, { digest, custody });
    }
  }

  private hmac(key: Buffer, purpose: CredentialPurpose, credential: string) {
    return createHmac('sha256', key)
      .update(`ibeseech.${this.environment}.${purpose}\0${credential}`)
      .digest();
  }

  create(id: string, purpose: CredentialPurpose) {
    const token = `${id}.${randomBytes(32).toString('base64url')}`;
    const key = this.keys.get(this.active);
    if (!key) throw new Error('Session digest key is unavailable.');
    return {
      token,
      digest: `${this.active}.${this.hmac(key.digest, purpose, token).toString('hex')}`,
    };
  }

  identify(token: string): string | undefined {
    if (token.length !== 80) return;
    const [id, secret] = token.split('.');
    if (id && secret && uuidPattern.test(id) && secretPattern.test(secret))
      return id;
  }

  accessDigests(token: string): string[] {
    return Array.from(
      this.keys,
      ([version, key]) =>
        `${version}.${this.hmac(key.digest, 'access', token).toString('hex')}`,
    );
  }

  matches(token: string, digest: string, purpose: CredentialPurpose): boolean {
    const [version, hex, extra] = digest.split('.');
    if (!version || !hex || extra !== undefined || !/^[0-9a-f]{64}$/.test(hex))
      return false;
    const key = this.keys.get(version);
    return (
      !!key &&
      timingSafeEqual(
        this.hmac(key.digest, purpose, token),
        Buffer.from(hex, 'hex'),
      )
    );
  }

  seal(id: string, data: ProviderCredentials): string {
    const key = this.keys.get(this.active);
    if (!key) throw new Error('Provider custody key is unavailable.');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key.custody, iv);
    cipher.setAAD(this.aad(id, this.active));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(data), 'utf8'),
      cipher.final(),
    ]);
    return `${this.active}.${Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url')}`;
  }

  private aad(id: string, version: string) {
    return Buffer.from(
      `ibeseech.${this.environment}.provider:${version}:${id}`,
    );
  }

  open(id: string, envelope: string): ProviderCredentials {
    try {
      const [version, payload, extra] = envelope.split('.');
      if (
        !version ||
        !payload ||
        extra !== undefined ||
        payload.length > 49_900
      )
        throw new Error();
      const key = this.keys.get(version);
      const bytes = Buffer.from(payload, 'base64url');
      if (!key || bytes.length <= 28 || bytes.toString('base64url') !== payload)
        throw new Error();
      const decipher = createDecipheriv(
        'aes-256-gcm',
        key.custody,
        bytes.subarray(0, 12),
      );
      decipher.setAAD(this.aad(id, version));
      decipher.setAuthTag(bytes.subarray(12, 28));
      const value: unknown = JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(28)),
          decipher.final(),
        ]).toString('utf8'),
      );
      if (
        isRecord(value) &&
        typeof value.accessToken === 'string' &&
        typeof value.refreshToken === 'string' &&
        value.accessToken &&
        value.refreshToken
      ) {
        return {
          accessToken: value.accessToken,
          refreshToken: value.refreshToken,
        };
      }
    } catch {
      throw new Error('Provider custody could not be verified.');
    }
    throw new Error('Provider custody could not be verified.');
  }
}
