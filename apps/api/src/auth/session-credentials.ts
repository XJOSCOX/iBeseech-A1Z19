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
  type ProviderCredentials,
} from './provider-contract.js';

export type CredentialPurpose = 'access' | 'refresh';
const secretPattern = /^[A-Za-z0-9_-]{43}$/;

export class SessionCredentials {
  private readonly digestKey: Buffer;
  private readonly custodyKey: Buffer;

  constructor(digestKey: Uint8Array, custodyKey: Uint8Array) {
    if (
      digestKey.length !== 32 ||
      custodyKey.length !== 32 ||
      !digestKey.some((byte) => byte !== 0) ||
      !custodyKey.some((byte) => byte !== 0) ||
      timingSafeEqual(digestKey, custodyKey)
    )
      throw new Error('Local session security keys are unavailable.');
    this.digestKey = Buffer.from(digestKey);
    this.custodyKey = Buffer.from(custodyKey);
  }

  private digest(purpose: CredentialPurpose, credential: string): string {
    return createHmac('sha256', this.digestKey)
      .update(`ibeseech.local.${purpose}\0${credential}`)
      .digest('hex');
  }

  create(id: string, purpose: CredentialPurpose) {
    const token = `${id}.${randomBytes(32).toString('base64url')}`;
    return { token, digest: this.digest(purpose, token) };
  }

  identify(token: string): string | undefined {
    if (token.length !== 80) return;
    const [id, secret] = token.split('.');
    if (id && secret && uuidPattern.test(id) && secretPattern.test(secret))
      return id;
  }

  matches(token: string, digest: string, purpose: CredentialPurpose): boolean {
    return (
      /^[0-9a-f]{64}$/.test(digest) &&
      timingSafeEqual(
        Buffer.from(this.digest(purpose, token), 'hex'),
        Buffer.from(digest, 'hex'),
      )
    );
  }

  seal(id: string, data: ProviderCredentials): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.custodyKey, iv);
    cipher.setAAD(Buffer.from(`ibeseech.local.provider-v1:${id}`));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(data), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
      'base64url',
    );
  }

  open(id: string, envelope: string): ProviderCredentials {
    try {
      const bytes = Buffer.from(envelope, 'base64url');
      if (bytes.length <= 28 || bytes.length > 50_000) throw new Error();
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.custodyKey,
        bytes.subarray(0, 12),
      );
      decipher.setAAD(Buffer.from(`ibeseech.local.provider-v1:${id}`));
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
      throw new Error('Local provider custody could not be verified.');
    }
    throw new Error('Local provider custody could not be verified.');
  }
}
