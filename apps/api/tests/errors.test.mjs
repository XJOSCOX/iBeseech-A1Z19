import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Controller, Get, HttpException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import { Prisma } from '../../../database/dist/generated/client/client.js';
import { ApplicationError } from '../dist/common/errors/application-error.js';
import { registrationCapacityCode } from '../dist/common/errors/error-contract.js';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { HttpErrorFilter } from '../dist/common/errors/http-error-handler.js';
import { normalizeError } from '../dist/common/errors/normalize-error.js';

const fixtureValue = 'synthetic-private-value';
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function fixture(t) {
  class ErrorController {
    auth() {
      throw new HttpException(
        { message: fixtureValue, code: fixtureValue },
        401,
      );
    }

    unexpected() {
      throw Object.assign(new Error(fixtureValue), {
        code: 'FST_ERR_VALIDATION',
        statusCode: 400,
      });
    }

    throttled() {
      throw new ApplicationError('RATE_LIMIT_EXCEEDED', {
        retryAfterSeconds: 2,
      });
    }

    ping() {
      return { ok: true };
    }
  }

  Controller('fixture')(ErrorController);
  for (const method of ['auth', 'unexpected', 'throttled', 'ping']) {
    Get(method)(
      ErrorController.prototype,
      method,
      Object.getOwnPropertyDescriptor(ErrorController.prototype, method),
    );
  }
  const module = await Test.createTestingModule({
    controllers: [ErrorController],
  }).compile();
  const adapter = new FoundationAdapter();
  const app = module.createNestApplication(adapter, { logger: false });
  app.useGlobalFilters(new HttpErrorFilter());
  const fastify = adapter.getInstance();
  fastify.post(
    '/validate/:id',
    {
      bodyLimit: 256,
      schema: {
        body: {
          type: 'object',
          required: ['allowed'],
          properties: { allowed: { type: 'integer' } },
        },
      },
    },
    () => ({ ok: true }),
  );
  t.after(() => app.close());
  await app.init();
  return fastify;
}

function check(response, status, code) {
  const error = response.json();
  assert.equal(response.statusCode, status);
  assert.equal(error.code, code);
  assert.equal(error.statusCode, status);
  assert.equal(error.requestId, response.headers['x-request-id']);
  assert.match(error.requestId, uuid);
  assert.match(error.messageKey, /^error\.[a-z_]+$/);
  assert.equal(typeof error.retryable, 'boolean');
  assert.ok(!response.payload.includes(fixtureValue));
  return error;
}

test('correlates concurrent missing routes and ignores caller identifiers', async (t) => {
  const app = await fixture(t);
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      app.inject({
        url: '/unmapped?anything=' + fixtureValue,
        headers: {
          'x-request-id': fixtureValue.repeat(60),
          'request-id': fixtureValue,
        },
      }),
    ),
  );
  assert.equal(
    new Set(results.map((r) => check(r, 404, 'RESOURCE_NOT_FOUND').requestId))
      .size,
    8,
  );
  const ok = await app.inject('/fixture/ping');
  assert.equal(ok.statusCode, 200);
  assert.match(ok.headers['x-request-id'], uuid);
});

test('normalizes Nest exceptions, preserves safe headers and rejects spoofed exception data', async (t) => {
  const app = await fixture(t);
  const auth = await app.inject('/fixture/auth');
  check(auth, 401, 'AUTHENTICATION_REQUIRED');
  assert.equal(auth.headers['www-authenticate'], 'Bearer');
  const throttled = await app.inject('/fixture/throttled');
  const body = check(throttled, 429, 'RATE_LIMIT_EXCEEDED');
  assert.equal(throttled.headers['retry-after'], '2');
  assert.equal(body.retryAfterSeconds, 2);
  assert.equal(body.retryable, true);
  check(await app.inject('/fixture/unexpected'), 500, 'INTERNAL_SERVER_ERROR');
});

test('normalizes malformed URLs, JSON, schema validation, body size and media errors at the transport', async (t) => {
  const app = await fixture(t);
  const url = '/validate/id';
  const send = (payload, type = 'application/json') =>
    app.inject({
      url,
      method: 'POST',
      payload,
      headers: { 'content-type': type },
    });
  check(
    await app.inject({ url: '/validate/%' + fixtureValue, method: 'POST' }),
    400,
    'INVALID_REQUEST',
  );
  check(await send('{"' + fixtureValue), 400, 'INVALID_REQUEST');
  const validation = check(
    await send({ allowed: fixtureValue }),
    400,
    'VALIDATION_FAILED',
  );
  assert.deepEqual(validation.fields, [{ field: 'body', code: 'INVALID' }]);
  check(
    await send(JSON.stringify({ allowed: fixtureValue.repeat(40) })),
    413,
    'PAYLOAD_TOO_LARGE',
  );
  check(
    await send(fixtureValue, 'application/x-unsupported'),
    415,
    'UNSUPPORTED_MEDIA_TYPE',
  );
});

test('classifies actual Prisma and PostgreSQL exception types without exposing their contents', () => {
  const examples = [
    ['P1001', 'DEPENDENCY_UNAVAILABLE', 503],
    ['P2024', 'DEPENDENCY_TIMEOUT', 503],
    ['P2002', 'CONSTRAINT_CONFLICT', 409],
    ['P2034', 'TRANSACTION_CONFLICT', 409],
    ['P9999', 'INTERNAL_SERVER_ERROR', 500],
  ];
  for (const [code, expected, status] of examples) {
    const error = new Prisma.PrismaClientKnownRequestError(fixtureValue, {
      code,
      clientVersion: 'fixture',
      meta: { target: fixtureValue },
    });
    const response = normalizeError(error, 'fixture-id');
    assert.equal(response.code, expected);
    assert.equal(response.statusCode, status);
    assert.ok(!JSON.stringify(response).includes(fixtureValue));
  }
  for (const [code, expected] of [
    ['08006', 'DEPENDENCY_UNAVAILABLE'],
    ['57014', 'DEPENDENCY_TIMEOUT'],
    ['23505', 'CONSTRAINT_CONFLICT'],
    ['40P01', 'TRANSACTION_CONFLICT'],
    ['42601', 'INTERNAL_SERVER_ERROR'],
  ]) {
    const error = Object.assign(
      new pg.DatabaseError(fixtureValue, 0, 'error'),
      { code, detail: fixtureValue },
    );
    assert.equal(normalizeError(error, 'fixture-id').code, expected);
  }
});

test('preserves allowed HTTP status and normalizes the registration capacity error', () => {
  for (const [status, code] of [
    [403, 'FORBIDDEN_OPERATION'],
    [405, 'INVALID_REQUEST'],
    [409, 'CONFLICT'],
    [422, 'VALIDATION_FAILED'],
    [503, 'SERVICE_UNAVAILABLE'],
  ]) {
    const response = normalizeError(
      new HttpException(fixtureValue, status),
      'fixture-id',
    );
    assert.equal(response.statusCode, status);
    assert.equal(response.code, code);
  }
  const validation = normalizeError(
    new ApplicationError('VALIDATION_FAILED', {
      validationSection: fixtureValue,
    }),
    'fixture-id',
  );
  assert.equal(validation.fields, undefined);
  const delay = normalizeError(
    new ApplicationError('RATE_LIMIT_EXCEEDED', {
      retryAfterSeconds: Infinity,
    }),
    'fixture-id',
  );
  assert.equal(delay.retryAfterSeconds, undefined);
  assert.equal(registrationCapacityCode, 'REGISTRATION_CAPACITY_REACHED');
  const capacity = normalizeError(
    new ApplicationError(registrationCapacityCode),
    'fixture-id',
  );
  assert.equal(capacity.statusCode, 409);
  assert.equal(capacity.messageKey, 'error.registration_capacity_reached');
});
