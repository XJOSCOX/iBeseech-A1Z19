import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { staffApiPath } from '@ibeseech/configuration/server';
import {
  HostedStaffApi,
  STAFF_API,
  StaffController,
} from '../dist/staff/staff-controller.js';

test('only the Founder server transport reaches scoped staff methods', async () => {
  const key = randomBytes(32).toString('base64url');
  const calls = [];
  const gateway = {
    async admin(...args) {
      calls.push(args);
      return { ok: false };
    },
    async close() {},
  };
  const app = await NestFactory.create(
    {
      module: class StaffFixture {},
      controllers: [StaffController],
      providers: [
        { provide: STAFF_API, useValue: new HostedStaffApi(gateway, key) },
      ],
    },
    new FastifyAdapter(),
    { logger: false },
  );
  try {
    await app.init();
    const server = app.getHttpAdapter().getInstance();
    const authorization = `Staff ${key}`;
    const payload = {
      method: 'admin',
      args: ['synthetic-staff-session', 'onboarding.read', {}],
    };
    const request = (headers, data = payload) =>
      server.inject({
        method: 'POST',
        url: staffApiPath,
        headers,
        payload: data,
      });
    assert.equal((await request({})).statusCode, 404);
    assert.equal(
      (await request({ authorization: `Bearer ${key}` })).statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization, origin: 'http://127.0.0.1:3200' }))
        .statusCode,
      404,
    );
    assert.equal(
      (await request({ authorization, cookie: 'session=member' })).statusCode,
      404,
    );
    assert.deepEqual(
      (
        await request(
          { authorization },
          { method: 'constructor', args: ['data'] },
        )
      ).json(),
      { ok: false },
    );
    assert.deepEqual(calls, []);
    const response = await request({ authorization });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['cache-control'], 'no-store, private');
    assert.deepEqual(response.json(), { ok: false });
    assert.deepEqual(calls, [payload.args]);
  } finally {
    await app.close();
  }
});
