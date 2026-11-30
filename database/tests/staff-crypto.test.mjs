import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';
import {
  hashStaffPassword,
  StaffCrypto,
  staffToken,
  staffTotp,
  verifyStaffPassword,
} from '../dist/src/staff-crypto.js';

test('TOTP matches the six-digit RFC 6238 SHA-1 vector and sealed secrets reject corruption', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(staffTotp(secret, 1), '287082');
  const crypto = new StaffCrypto(staffToken());
  const factor = crypto.factor();
  assert.equal(crypto.setupKey(factor.sealed), factor.setupKey);
  const bytes = Buffer.from(factor.sealed, 'base64url');
  bytes[20] ^= 1;
  assert.throws(() => crypto.setupKey(bytes.toString('base64url')));
  assert.notEqual(
    crypto.digest('session', 'sample'),
    crypto.digest('challenge', 'sample'),
  );
});

test('staff passwords use unique salts and a constant-length verification comparison', async () => {
  const sample = staffToken();
  const [one, two] = await Promise.all([
    hashStaffPassword(sample),
    hashStaffPassword(sample),
  ]);
  assert.notEqual(one, two);
  assert.equal(await verifyStaffPassword(sample, one), true);
  assert.equal(await verifyStaffPassword(staffToken(), one), false);
});
