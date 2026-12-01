import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import {
  readStaffRegistration,
  staffAuthorizationCodeDigest,
  staffRegistrationInputs,
} from '@ibeseech/configuration/server';

test('staff registration defaults to invitation only and strictly derives role from numbered private codes', () => {
  const founder = randomBytes(32).toString('base64url');
  const reviewer = randomBytes(32).toString('base64url');
  const policy = readStaffRegistration({
    FOUNDER_1: founder,
    REVIEWER_170: reviewer,
  });
  assert.equal(policy.mode, 'invite_only');
  assert.equal(
    policy.roleForCode(staffAuthorizationCodeDigest(founder)),
    'founder',
  );
  assert.equal(
    policy.roleForCode(staffAuthorizationCodeDigest(reviewer)),
    'reviewer',
  );
  assert.equal(
    readStaffRegistration({ STAFF_REGISTRATION_MODE: 'closed' }).mode,
    'closed',
  );
  assert.equal(
    readStaffRegistration({ STAFF_REGISTRATION_MODE: 'OPEN' }).mode,
    'closed',
  );
  assert.equal(
    readStaffRegistration({ FOUNDER_1: founder, ADMINISTRATOR_2: founder })
      .mode,
    'closed',
  );
  assert.equal(
    readStaffRegistration({ REVIEWER_100: 'invalid-code' }).mode,
    'closed',
  );
  assert.equal(
    staffAuthorizationCodeDigest(Buffer.alloc(32).toString('base64url')),
    undefined,
  );
  assert.deepEqual(
    staffRegistrationInputs({
      REVIEWER_170: reviewer,
      STAFF_REGISTRATION_MODE: 'open',
      PUBLIC_1: founder,
    }),
    { REVIEWER_170: reviewer, STAFF_REGISTRATION_MODE: 'open' },
  );
});
