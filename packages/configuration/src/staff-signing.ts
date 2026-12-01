import { Buffer } from 'node:buffer';
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

export const staffClientId = 'founder-center';
export const staffKeyIdPattern = /^[a-z0-9][a-z0-9_-]{0,31}(?![\s\S])/;
const headerPattern =
  /^Staff-HMAC-v1 (founder-center)\.([a-z0-9][a-z0-9_-]{0,31})\.([0-9]{10})\.([a-f0-9]{32})\.([a-f0-9]{64})(?![\s\S])/;
const freshnessSeconds = 60;

export interface StaffSigningKey {
  readonly id: string;
  readonly secret: string;
}

interface StaffRequest {
  readonly method: string;
  readonly target: string;
  readonly body: Uint8Array;
}

function signature(
  request: StaffRequest,
  key: StaffSigningKey,
  time: string,
  nonce: string,
) {
  const queryAt = request.target.indexOf('?');
  const path = queryAt < 0 ? request.target : request.target.slice(0, queryAt);
  // Keep the query delimiter, order and encoding. Do not normalize duplicate parameters.
  const query = queryAt < 0 ? '' : request.target.slice(queryAt);
  const digest = createHash('sha256').update(request.body).digest('hex');
  return createHmac('sha256', Buffer.from(key.secret, 'base64url'))
    .update(
      [
        'ibeseech-staff-hmac-v1',
        staffClientId,
        key.id,
        request.method,
        path,
        query,
        digest,
        time,
        nonce,
      ].join('\n'),
    )
    .digest();
}

export function signStaffRequest(
  request: StaffRequest,
  key: StaffSigningKey,
  now = Date.now(),
) {
  const time = String(Math.floor(now / 1000));
  const nonce = randomBytes(16).toString('hex');
  return `Staff-HMAC-v1 ${staffClientId}.${key.id}.${time}.${nonce}.${signature(request, key, time, nonce).toString('hex')}`;
}

export function verifyStaffRequest(
  request: StaffRequest,
  authorization: string,
  keys: readonly StaffSigningKey[],
  now = Date.now(),
) {
  const match = headerPattern.exec(authorization);
  if (!match) return undefined;
  const [, client, keyId, time, nonce, digest] = match;
  if (!client || !keyId || !time || !nonce || !digest) return undefined;
  const signedAt = Number(time);
  if (Math.abs(Math.floor(now / 1000) - signedAt) > freshnessSeconds)
    return undefined;
  const key = keys.find(({ id }) => id === keyId);
  if (
    !key ||
    !timingSafeEqual(
      signature(request, key, time, nonce),
      Buffer.from(digest, 'hex'),
    )
  )
    return undefined;
  return { client, keyId, nonce, signedAt };
}
