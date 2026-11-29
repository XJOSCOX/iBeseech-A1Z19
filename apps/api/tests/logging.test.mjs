import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Test } from '@nestjs/testing';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { BackendLogger } from '../dist/common/logging/backend-logger.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import { DatabaseService } from '../dist/database/database.service.js';

const sentinel = 'synthetic-private-value';
const id = 'd1dffd34-2b77-421b-abfd-3ab01cadee68';

function capture(level = 'info') {
  const records = [];
  const configuration = readApiConfiguration({
    APP_NAME: 'iBeseech',
    APP_ENV: 'local',
    PORT: '3100',
    LOG_LEVEL: level,
  });
  return {
    records,
    logger: new BackendLogger(configuration, (line, stream) => {
      assert.ok(!line.includes('\n'));
      records.push({ line, stream, record: JSON.parse(line) });
    }),
  };
}

async function fixture(t, logger) {
  const module = await Test.createTestingModule({}).compile();
  const adapter = new FoundationAdapter(logger);
  const app = module.createNestApplication(adapter, { logger: false });
  const fastify = adapter.getInstance();
  fastify.post('/fixture/:id', () => {
    throw Object.assign(new Error(sentinel), {
      details: { internal: sentinel },
    });
  });
  fastify.get('/example/:id', () => ({ neverLogged: sentinel }));
  t.after(() => app.close());
  await app.init();
  return fastify;
}

test('filters structured events at all configured log levels and selects the standard streams', () => {
  const expected = {
    trace: ['trace', 'debug', 'info', 'warn', 'error', 'fatal'],
    debug: ['debug', 'info', 'warn', 'error', 'fatal'],
    info: ['info', 'warn', 'error', 'fatal'],
    warn: ['warn', 'error', 'fatal'],
    error: ['error', 'fatal'],
    fatal: ['fatal'],
    silent: [],
  };
  for (const [threshold, levels] of Object.entries(expected)) {
    const { logger, records } = capture(threshold);
    logger.lifecycle('application.configuration.validated');
    logger.lifecycle('http.initialization.started');
    logger.lifecycle('application.started');
    logger.requestCompleted({
      requestId: id,
      method: 'GET',
      route: 'unmatched',
      statusCode: 404,
      durationMs: 1,
    });
    logger.lifecycle('http.listener.failed');
    logger.lifecycle('application.startup.failed');
    assert.deepEqual(
      records.map(({ record }) => record.level),
      levels,
    );
    for (const { record, stream } of records) {
      assert.match(record.timestamp, /^\d{4}-\d{2}-\d{2}T.*Z$/);
      assert.equal(record.application, 'iBeseech');
      assert.equal(record.environment, 'local');
      assert.equal(
        stream,
        ['trace', 'debug', 'info'].includes(record.level) ? 'stdout' : 'stderr',
      );
    }
  }
});

test('correlates concurrent request logs and excludes URLs, headers, payloads and serialized errors', async (t) => {
  const { logger, records } = capture();
  const app = await fixture(t, logger);
  const headers = {
    authorization: 'Bearer ' + sentinel,
    cookie: 'session=' + sentinel,
    'x-request-id': sentinel,
    'content-type': 'application/json',
  };
  const requests = [
    {
      url: '/fixture/' + sentinel + '?query=' + sentinel,
      method: 'POST',
      headers,
      payload: { nested: { submitted: sentinel } },
    },
    { url: '/example/' + sentinel + '?query=' + sentinel, headers },
    { url: '/missing/' + sentinel + '?query=' + sentinel, headers },
    { url: '/example/%' + sentinel, headers },
  ];
  const responses = await Promise.all(
    requests.map((request) => app.inject(request)),
  );
  assert.deepEqual(
    responses.map((response) => response.statusCode),
    [500, 200, 404, 400],
  );
  assert.equal(records.length, requests.length);
  const ids = responses.map((response) => response.headers['x-request-id']);
  assert.equal(new Set(ids).size, requests.length);
  for (const [index, requestId] of ids.entries()) {
    const rows = records.filter(({ record }) => record.requestId === requestId);
    assert.equal(rows.length, 1);
    const [{ record, line }] = rows;
    assert.equal(record.event, 'http.request.completed');
    assert.equal(record.statusCode, responses[index].statusCode);
    assert.equal(record.route, index < 2 ? 'unclassified' : 'unmatched');
    assert.ok(Number.isInteger(record.durationMs) && record.durationMs >= 0);
    if (record.statusCode >= 400) {
      assert.equal(responses[index].json().requestId, requestId);
      assert.equal(record.errorCode, responses[index].json().code);
    }
    assert.ok(!line.includes(sentinel));
    assert.ok(!line.includes('authorization'));
    assert.ok(!line.includes('cookie'));
  }
});

test('uses fixed labels and safely omits nested or unrecognized diagnostic data', () => {
  const { logger, records } = capture();
  logger.requestCompleted({
    requestId: id,
    method: sentinel + '\nINJECT',
    route: sentinel,
    statusCode: 500,
    durationMs: Infinity,
    errorCode: sentinel,
    extra: { secret: sentinel },
  });
  logger.requestCompleted({
    requestId: sentinel,
    method: 'GET',
    route: 'unmatched',
    statusCode: 404,
    durationMs: 1,
  });
  logger.lifecycle(sentinel);
  logger.lifecycle('database.connection.failed', sentinel);
  assert.equal(records.length, 2);
  const [{ record }, { record: lifecycle }] = records;
  assert.equal(record.method, 'OTHER');
  assert.equal(record.route, 'unclassified');
  assert.equal(record.durationMs, 0);
  assert.equal(record.errorCode, undefined);
  assert.equal(lifecycle.category, undefined);
  assert.ok(records.every(({ line }) => !line.includes(sentinel)));
});

test('logging sink failure does not change an HTTP error response or interrupt cleanup', async (t) => {
  const logger = new BackendLogger(undefined, () => {
    throw new Error(sentinel);
  });
  const app = await fixture(t, logger);
  const response = await app.inject('/missing');
  assert.equal(response.statusCode, 404);
  let closed = 0;
  const service = new DatabaseService(
    async () => ({
      client: {},
      close: async () => {
        closed++;
      },
    }),
    100,
    logger,
  );
  await service.onModuleInit();
  await service.onApplicationShutdown();
  assert.equal(closed, 1);
});

test('database cleanup failure emits only fixed events and still rejects shutdown', async () => {
  const { logger, records } = capture();
  const service = new DatabaseService(
    async () => ({
      client: {},
      close: async () => {
        throw new Error(sentinel);
      },
    }),
    100,
    logger,
  );
  await service.onModuleInit();
  await assert.rejects(service.onApplicationShutdown(), {
    message: 'API database shutdown failed.',
  });
  assert.deepEqual(
    records.map(({ record }) => record.event),
    [
      'database.initialization.started',
      'database.connection.established',
      'database.cleanup.failed',
    ],
  );
  assert.ok(records.every(({ line }) => !line.includes(sentinel)));
});
