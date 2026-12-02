import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import {
  staffApiPath,
  signStaffRequest,
  verifyStaffRequest,
} from '@ibeseech/configuration/server';
import {
  HostedStaffApi,
  STAFF_API,
  StaffController,
} from '../dist/staff/staff-controller.js';

const signingKey = (id) => ({
  id,
  secret: randomBytes(32).toString('base64url'),
});

test('HMAC binds the client, key ID, method, raw target, body and timestamp', () => {
  const current = signingKey('current');
  const previous = signingKey('previous');
  const keys = [current, previous];
  const now = Date.now();
  const request = {
    method: 'POST',
    target: staffApiPath + '?page=1&page=%32',
    body: Buffer.from('{"test":1}'),
  };
  const signed = signStaffRequest(request, previous, now);
  assert.equal(
    verifyStaffRequest(request, signed, keys, now)?.keyId,
    'previous',
  );
  assert.equal(verifyStaffRequest(request, signed, [current], now), undefined);
  assert.equal(
    verifyStaffRequest(request, signed, keys, now + 61_000),
    undefined,
  );
  assert.equal(
    verifyStaffRequest(request, signed, keys, now - 61_000),
    undefined,
  );
  assert.equal(
    verifyStaffRequest(
      request,
      signed.replace('founder-center', 'other-client'),
      keys,
      now,
    ),
    undefined,
  );
  assert.equal(
    verifyStaffRequest(
      request,
      signed.replace('.previous.', '.current.'),
      keys,
      now,
    ),
    undefined,
  );
  for (const changed of [
    { ...request, method: 'PUT' },
    { ...request, target: request.target.replace('/v1', '/v2') },
    { ...request, target: request.target.replace('%32', '2') },
    {
      ...request,
      target: request.target.replace('page=1&page=%32', 'page=%32&page=1'),
    },
    { ...request, body: Buffer.from('{ "test":1}') },
  ])
    assert.equal(verifyStaffRequest(changed, signed, keys, now), undefined);
  assert.notEqual(signStaffRequest(request, previous, now), signed);
});

test('HTTPS staff transport rejects tampering, duplicate use and browser traffic before dispatch', async () => {
  const key = signingKey('active');
  const calls = [];
  const renewals = [];
  const nonces = new Set();
  let revoked = false;
  const gateway = {
    async claimSignedRequest({ nonce }) {
      if (revoked || nonces.has(nonce)) return false;
      nonces.add(nonce);
      return true;
    },
    async admin(...args) {
      calls.push(args);
      return { ok: false };
    },
    async renewMfa(...args) {
      renewals.push(args);
      return { ok: true };
    },
    async close() {},
  };
  const app = await NestFactory.create(
    {
      module: class StaffFixture {},
      controllers: [StaffController],
      providers: [
        {
          provide: STAFF_API,
          useValue: new HostedStaffApi(
            gateway,
            [key],
            'https://api-dev.ibeseech.com',
          ),
        },
      ],
    },
    new FastifyAdapter(),
    { logger: false, rawBody: true },
  );
  try {
    await app.init();
    const server = app.getHttpAdapter().getInstance();
    const payload = {
      method: 'admin',
      args: ['synthetic-member-session', 'onboarding.read', {}],
    };
    const body = JSON.stringify(payload);
    const authorization = signStaffRequest(
      { method: 'POST', target: staffApiPath, body: Buffer.from(body) },
      key,
    );
    const request = (headers, data = body, url = staffApiPath) =>
      server.inject({
        method: 'POST',
        url,
        headers: {
          host: 'api-dev.ibeseech.com',
          'x-forwarded-proto': 'https',
          'content-type': 'application/json',
          ...headers,
        },
        payload: data,
      });
    assert.equal((await request({})).statusCode, 404);
    assert.equal(
      (await request({ authorization: 'Bearer member' })).statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization, origin: 'http://localhost:3200' }))
        .statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization, cookie: 'session=member' })).statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization, 'x-forwarded-proto': 'http' }))
        .statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization, host: 'wrong.invalid' })).statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization }, body + ' ')).statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization }, body, staffApiPath + '?mode=changed'))
        .statusCode,
      404,
    );
    assert.equal(nonces.size, 0);
    const response = await request({ authorization });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store, private');
    assert.deepEqual(response.json(), { ok: false });
    assert.deepEqual(calls, [payload.args]);
    assert.equal((await request({ authorization })).statusCode, 404);
    const renewal = {
      method: 'renewMfa',
      args: ['synthetic-staff-session', '012345'],
    };
    const renewalBody = JSON.stringify(renewal);
    const renewalAuthorization = signStaffRequest(
      { method: 'POST', target: staffApiPath, body: Buffer.from(renewalBody) },
      key,
    );
    assert.equal((await request({}, renewalBody)).statusCode, 404);
    assert.equal(renewals.length, 0);
    const renewalResponse = await request(
      { authorization: renewalAuthorization },
      renewalBody,
    );
    assert.equal(renewalResponse.statusCode, 200);
    assert.deepEqual(renewalResponse.json(), { ok: true });
    assert.deepEqual(renewals, [renewal.args]);
    revoked = true;
    const next = signStaffRequest(
      { method: 'POST', target: staffApiPath, body: Buffer.from(body) },
      key,
    );
    assert.equal((await request({ authorization: next })).statusCode, 404);
    assert.equal(calls.length, 1);
  } finally {
    await app.close();
  }
});
