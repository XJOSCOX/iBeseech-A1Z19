import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { startApi } from '../dist/bootstrap.js';
import { readApiConfiguration } from '../dist/config/api-configuration.js';
import { openFixtureDatabase } from './fixtures/database.mjs';

const entry = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const fixture = fileURLToPath(
  new URL('./fixtures/process.mjs', import.meta.url),
);
const lifecycleBridge = `data:text/javascript,${encodeURIComponent(`
  import process from 'node:process';
  process.once('message', (signal) => {
    process.emit(signal);
    process.emit(signal);
    process.disconnect();
  });
`)}`;

function environment(port) {
  return {
    SystemRoot: process.env.SystemRoot,
    APP_NAME: 'iBeseech',
    APP_ENV: 'development',
    PORT: String(port),
    LOG_LEVEL: 'info',
  };
}

async function reserveLoopbackPort(port = 0) {
  const server = createServer();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function release(server) {
  const closed = once(server, 'close');
  server.close();
  await closed;
}

function expectStartupFailure(env, entrypoint = entry) {
  const result = spawnSync(process.execPath, [entrypoint], {
    cwd: tmpdir(),
    env,
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  const expected =
    entrypoint === entry
      ? 'application.configuration.failed'
      : 'http.listener.failed';
  assert.deepEqual(
    records(result.stderr).map(({ event }) => event),
    [expected],
  );
  assert.ok(
    !records(result.stdout).some(
      ({ event }) => event === 'http.listener.started',
    ),
  );
  assert.ok(!result.stderr.includes('private-invalid-port-fixture'));
}

function records(lines) {
  return lines.trim()
    ? lines
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line))
    : [];
}

test('compiled entrypoint safely rejects invalid process configuration', () => {
  expectStartupFailure({ ...environment(3000), APP_NAME: undefined });
  expectStartupFailure({
    ...environment(3000),
    APP_ENV: 'invalid-environment-fixture',
  });
  expectStartupFailure({
    ...environment(3000),
    PORT: 'private-invalid-port-fixture',
  });
});

test('compiled entrypoint rejects missing runtime configuration without using migration or provider credentials', () => {
  const result = spawnSync(process.execPath, [entry], {
    cwd: tmpdir(),
    env: {
      ...environment(3100),
      DIRECT_DATABASE_URL: 'unused-migration-fixture',
      SUPABASE_SECRET_KEY: 'unused-provider-fixture',
    },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  const [failure] = records(result.stderr);
  assert.equal(failure.event, 'database.connection.failed');
  assert.equal(failure.category, 'configuration');
  assert.ok(!result.stderr.includes('unused-provider-fixture'));
  assert.ok(!result.stderr.includes('unused-migration-fixture'));
  assert.ok(
    !records(result.stdout).some(
      ({ event }) => event === 'http.listener.started',
    ),
  );
});

test('a failed HTTP bind releases the already initialized database handle', async (t) => {
  const blocker = await reserveLoopbackPort();
  t.after(() => release(blocker));
  let closes = 0;
  await assert.rejects(
    startApi(
      readApiConfiguration(environment(blocker.address().port)),
      async () => ({
        client: {},
        async close() {
          closes++;
        },
      }),
    ),
    { message: 'API listener could not start.' },
  );
  assert.equal(closes, 1);
  assert.equal(blocker.listening, true);
});

test('compiled entrypoint exits cleanly on an occupied loopback port', async (t) => {
  const blocker = await reserveLoopbackPort();
  t.after(() => release(blocker));
  expectStartupFailure(environment(blocker.address().port), fixture);
  assert.equal(blocker.listening, true);
});

test('the configured application binds only to the IPv4 loopback interface', async () => {
  const reservation = await reserveLoopbackPort();
  const { port } = reservation.address();
  await release(reservation);
  const app = await startApi(
    readApiConfiguration(environment(port)),
    openFixtureDatabase,
  );
  const server = app.getHttpServer();
  try {
    assert.deepEqual(server.address(), {
      address: '127.0.0.1',
      family: 'IPv4',
      port,
    });
  } finally {
    await app.close();
  }
  assert.equal(server.listening, false);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`compiled API listens on a real socket and handles repeated ${signal} safely`, async (t) => {
    const reservation = await reserveLoopbackPort();
    const { port } = reservation.address();
    await release(reservation);

    // Test-only IPC delivers the signal event consistently on Windows.
    const child = fork(fixture, [], {
      cwd: tmpdir(),
      env: environment(port),
      execArgv: ['--import', lifecycleBridge],
      silent: true,
    });
    t.after(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    });
    const finished = once(child, 'close', {
      signal: globalThis.AbortSignal.timeout(12_000),
    });
    // Preserve the original result and prevent a detached rejection on failure.
    void finished.catch(() => undefined);
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    const stdout = [];
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => stdout.push(JSON.parse(line)));
    const ready = globalThis.AbortSignal.timeout(8_000);
    while (!stdout.some(({ event }) => event === 'http.listener.started')) {
      await once(lines, 'line', { signal: ready });
    }

    const response = await globalThis.fetch(
      `http://127.0.0.1:${port}/unregistered?probe=private-request-fixture`,
      {
        signal: globalThis.AbortSignal.timeout(4_000),
      },
    );
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      statusCode: 404,
      code: 'RESOURCE_NOT_FOUND',
      messageKey: 'error.resource_not_found',
      message: 'Resource not found.',
      requestId: response.headers.get('x-request-id'),
      retryable: false,
    });
    child.send(signal);
    assert.deepEqual(await finished, [0, null]);
    const [completion] = records(stderr);
    assert.equal(completion.event, 'http.request.completed');
    assert.equal(completion.requestId, response.headers.get('x-request-id'));
    assert.equal(completion.errorCode, 'RESOURCE_NOT_FOUND');
    assert.ok(!stderr.includes('private-request-fixture'));
    for (const event of [
      'database.initialization.started',
      'database.connection.established',
      'database.cleanup.completed',
      'application.shutdown.started',
      'application.shutdown.completed',
    ]) {
      assert.equal(stdout.filter((record) => record.event === event).length, 1);
    }
    const samePort = await reserveLoopbackPort(port);
    await release(samePort);
  });
}

for (const closeBehavior of [
  'stall',
  'reject',
  'maintenance',
  'maintenance-settles',
]) {
  test(`process bounds graceful shutdown with shutdown fixture ${closeBehavior}`, async (t) => {
    const reservation = await reserveLoopbackPort();
    const { port } = reservation.address();
    await release(reservation);
    const child = fork(fixture, [], {
      cwd: tmpdir(),
      env: {
        ...environment(port),
        HTTP_RECEIPT_TIMEOUT_MS: '500',
        HTTP_HANDLER_TIMEOUT_MS: '750',
        HTTP_CONNECTION_TIMEOUT_MS: '1000',
        IBESEECH_TEST_DATABASE_CLOSE_BEHAVIOR: closeBehavior,
      },
      execArgv: ['--import', lifecycleBridge],
      silent: true,
    });
    t.after(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    });
    const finished = once(child, 'close', {
      signal: globalThis.AbortSignal.timeout(8_000),
    });
    void finished.catch(() => undefined);
    const lines = createInterface({ input: child.stdout });
    const stdout = [];
    let stderr = '';
    lines.on('line', (line) => stdout.push(JSON.parse(line)));
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      stderr += chunk;
    });
    const ready = globalThis.AbortSignal.timeout(5_000);
    while (!stdout.some(({ event }) => event === 'http.listener.started'))
      await once(lines, 'line', { signal: ready });
    child.send('SIGTERM');
    const settles = closeBehavior === 'maintenance-settles';
    assert.deepEqual(await finished, [settles ? 0 : 1, null]);
    assert.equal(
      records(stderr).filter(
        ({ event }) => event === 'application.shutdown.deadline_exceeded',
      ).length,
      settles ? 0 : 1,
    );
    assert.equal(
      stdout.filter(({ event }) => event === 'application.shutdown.completed')
        .length,
      settles ? 1 : 0,
    );
    assert.ok(!stderr.includes('private dependency error'));
    if (closeBehavior.startsWith('maintenance')) {
      assert(
        stdout.some(({ event }) => event === 'database.cleanup.completed'),
      );
      assert.match(stderr, /"event":"location.cleanup.drain_timed_out"/);
    }
    const samePort = await reserveLoopbackPort(port);
    await release(samePort);
  });
}
