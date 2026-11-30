import 'reflect-metadata';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL, URL } from 'node:url';
import { Controller, Get, Inject } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { AppModule } from '../dist/app.module.js';
import { createApiApplication } from '../dist/bootstrap.js';
import {
  API_CONFIGURATION,
  loadApiEnvironment,
  readApiConfiguration,
} from '../dist/config/api-configuration.js';
import { openFixtureDatabase } from './fixtures/database.mjs';

const valid = {
  APP_NAME: 'iBeseech',
  APP_ENV: 'local',
  PORT: '3000',
  LOG_LEVEL: 'info',
};

test('accepts the four authorized environment identifiers', () => {
  for (const APP_ENV of ['local', 'development', 'staging', 'production']) {
    assert.equal(
      readApiConfiguration({ ...valid, APP_ENV }).environment,
      APP_ENV,
    );
  }
});

test('rejects missing required fields and invalid core values without echoing them', () => {
  for (const input of [
    { ...valid, APP_NAME: undefined },
    { ...valid, APP_ENV: 'unknown-environment-fixture' },
    { ...valid, PORT: '70000' },
    { ...valid, LOG_LEVEL: 'unknown-level-fixture' },
  ]) {
    assert.throws(() => readApiConfiguration(input), {
      message: 'API application configuration is invalid.',
    });
  }
});

test('loads local defaults, preserves explicit process values and discards unrelated fields', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'ibeseech-api-fixture-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, '.env');
  writeFileSync(
    file,
    'APP_NAME=iBeseech\nAPP_ENV=local\nPORT=3000\nLOG_LEVEL=warn\nHTTP_MAX_URL_BYTES=1024\nEXTRA=fixture\n',
  );
  const local = pathToFileURL(file);
  assert.deepEqual(
    loadApiEnvironment({ PORT: '4311', EXTRA: 'ignored' }, local),
    {
      ...valid,
      PORT: '4311',
      LOG_LEVEL: 'warn',
      HTTP_MAX_URL_BYTES: '1024',
      DATABASE_URL: undefined,
      HOSTED_LISTENER_ENABLED: undefined,
      RENDER: undefined,
    },
  );
  assert.equal(loadApiEnvironment({ PORT: '' }, local).PORT, '');
  assert.equal(
    readApiConfiguration(
      loadApiEnvironment({ HTTP_MAX_URL_BYTES: '256' }, local),
    ).httpResources.HTTP_MAX_URL_BYTES,
    256,
  );
  assert.equal(
    loadApiEnvironment({}, pathToFileURL(join(directory, 'absent'))).APP_NAME,
    undefined,
  );
});

test('explicit hosted profiles do not read local fallback values', () => {
  // If read, the file URL would fail. Hosted values come only from the process.
  const unreadable = new URL('https://example.invalid/.env');
  for (const APP_ENV of ['development', 'staging', 'production']) {
    const injected = loadApiEnvironment({ APP_ENV, PORT: '4310' }, unreadable);
    assert.equal(injected.APP_NAME, undefined);
    assert.throws(
      () => readApiConfiguration(injected),
      /configuration is invalid/,
    );
    assert.equal(
      loadApiEnvironment({ ...valid, APP_ENV }, unreadable).PORT,
      '3000',
    );
  }
});

test('initializes the real Nest module with Fastify, no listener, and no provider connection', async (t) => {
  const outbound = t.mock.method(Socket.prototype, 'connect', () => {
    throw new Error('Network is disabled for this test.');
  });
  const configuration = readApiConfiguration({
    ...valid,
    DATABASE_URL: 'unrelated-driver-fixture',
    DIRECT_DATABASE_URL: 'unrelated-migration-fixture',
    SUPABASE_SECRET_KEY: 'unrelated-provider-fixture',
  });
  const app = await createApiApplication(configuration, openFixtureDatabase);
  t.after(() => app.close());
  assert.equal(app.getHttpAdapter().getType(), 'fastify');
  assert.equal(app.getHttpServer().listening, false);
  assert.equal(app.get(API_CONFIGURATION), configuration);
  assert.deepEqual(Object.keys(configuration).sort(), [
    'environment',
    'httpResources',
    'listenerHost',
    'logLevel',
    'name',
    'port',
  ]);

  const result = await app
    .getHttpAdapter()
    .getInstance()
    .inject({
      method: 'GET',
      url: '/unmapped?fixture=private-query-fixture',
      headers: { origin: 'https://example.invalid' },
    });
  assert.equal(result.statusCode, 404);
  assert.deepEqual(result.json(), {
    statusCode: 404,
    code: 'RESOURCE_NOT_FOUND',
    messageKey: 'error.resource_not_found',
    message: 'Resource not found.',
    requestId: result.headers['x-request-id'],
    retryable: false,
  });
  assert.equal(result.headers['access-control-allow-origin'], undefined);
  assert.equal(outbound.mock.callCount(), 0);
});

test('a test-only Nest controller can receive the configured provider and serve a request', async (t) => {
  class FixtureController {
    constructor(configuration) {
      this.configuration = configuration;
    }

    read() {
      return { application: this.configuration.name };
    }
  }

  Controller('fixture')(FixtureController);
  Inject(API_CONFIGURATION)(FixtureController, undefined, 0);
  Get()(
    FixtureController.prototype,
    'read',
    Object.getOwnPropertyDescriptor(FixtureController.prototype, 'read'),
  );
  const module = await Test.createTestingModule({
    imports: [
      AppModule.configure(readApiConfiguration(valid), openFixtureDatabase),
    ],
    controllers: [FixtureController],
  }).compile();
  const app = module.createNestApplication(
    new FastifyAdapter({ logger: false }),
    { logger: false },
  );
  t.after(() => app.close());
  await app.init();
  const response = await app
    .getHttpAdapter()
    .getInstance()
    .inject({ method: 'GET', url: '/fixture' });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { application: 'iBeseech' });
});
