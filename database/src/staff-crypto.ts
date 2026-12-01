import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const scryptOptions = { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const equal = (a: Buffer, b: Buffer) =>
  a.length === b.length && timingSafeEqual(a, b);
const derive = (value: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(value, salt, 64, scryptOptions, (error, bytes) =>
      error ? reject(error) : resolve(bytes),
    );
  });

export function staffToken() {
  return randomBytes(32).toString('base64url');
}

export function staffEmail(value: string) {
  const email = value.trim().toLowerCase();
  return email.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)
    ? email
    : undefined;
}

export function validStaffPassword(value: string) {
  return value.length >= 15 && Buffer.byteLength(value) <= 128;
}

export async function hashStaffPassword(password: string) {
  const salt = randomBytes(16);
  return `s1.${salt.toString('base64url')}.${(await derive(password, salt)).toString('base64url')}`;
}

export async function verifyStaffPassword(password: string, hash: string) {
  if (!/^s1\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]{86}$/.test(hash)) return false;
  const [, salt, expected] = hash.split('.');
  if (!salt || !expected) return false;
  return equal(
    await derive(password, Buffer.from(salt, 'base64url')),
    Buffer.from(expected, 'base64url'),
  );
}

function base32(bytes: Uint8Array) {
  let bits = 0;
  let buffer = 0;
  let encoded = '';
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      encoded += alphabet[(buffer >>> (bits -= 5)) & 31];
    }
  }
  if (bits) encoded += alphabet[(buffer << (5 - bits)) & 31];
  return encoded;
}

/** RFC 4226 dynamic truncation and RFC 6238's 30-second time step. */
export function staffTotp(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(
    6,
    '0',
  );
}

export class StaffCrypto {
  private readonly digestKey: Buffer;
  private readonly encryptionKey: Buffer;

  constructor(key: string) {
    const root = Buffer.from(key, 'base64url');
    if (
      root.length !== 32 ||
      root.toString('base64url') !== key ||
      root.every((byte) => byte === 0)
    )
      throw new Error('Staff cryptography is unavailable.');
    this.digestKey = Buffer.from(
      hkdfSync('sha256', root, '', 'ibeseech.staff.digest.v1', 32),
    );
    this.encryptionKey = Buffer.from(
      hkdfSync('sha256', root, '', 'ibeseech.staff.custody.v1', 32),
    );
  }

  digest(
    purpose:
      | 'email'
      | 'browser'
      | 'csrf'
      | 'invitation'
      | 'challenge'
      | 'session'
      | 'recovery',
    value: string,
  ) {
    return createHmac('sha256', this.digestKey)
      .update(purpose)
      .update('\0')
      .update(value)
      .digest('hex');
  }

  csrfMatches(browser: string, received: string) {
    return equal(
      Buffer.from(received),
      Buffer.from(this.digest('csrf', browser)),
    );
  }

  factor() {
    const secret = randomBytes(20);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    cipher.setAAD(Buffer.from('ibeseech.staff.totp.v1'));
    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    return {
      setupKey: base32(secret),
      sealed: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
        'base64url',
      ),
    };
  }

  private open(sealed: string) {
    const bytes = Buffer.from(sealed, 'base64url');
    if (bytes.length !== 48) throw new Error('Staff factor is unavailable.');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from('ibeseech.staff.totp.v1'));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([
      decipher.update(bytes.subarray(28)),
      decipher.final(),
    ]);
  }

  setupKey(sealed: string) {
    return base32(this.open(sealed));
  }

  verifyFactor(sealed: string, code: string, now = Date.now()) {
    if (!/^\d{6}$/.test(code)) return undefined;
    const step = Math.floor(now / 30_000);
    const secret = this.open(sealed);
    return [step, step - 1, step + 1].find((candidate) =>
      equal(Buffer.from(code), Buffer.from(staffTotp(secret, candidate))),
    );
  }

  sealContact(
    contact: { name: string; email: string },
    purpose: 'application' | 'profile',
  ) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    cipher.setAAD(Buffer.from(`ibeseech.staff.${purpose}.v1`));
    const bytes = Buffer.concat([
      cipher.update(JSON.stringify(contact), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString(
      'base64url',
    );
  }

  openContact(
    sealed: string,
    purpose: 'application' | 'profile',
  ): { name: string; email: string } {
    const bytes = Buffer.from(sealed, 'base64url');
    const cipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      bytes.subarray(0, 12),
    );
    cipher.setAAD(Buffer.from(`ibeseech.staff.${purpose}.v1`));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        cipher.update(bytes.subarray(28)),
        cipher.final(),
      ]).toString('utf8'),
    ) as { name: string; email: string };
  }

  recoveryCodes() {
    return Array.from({ length: 8 }, () =>
      randomBytes(16).toString('base64url'),
    );
  }
}
