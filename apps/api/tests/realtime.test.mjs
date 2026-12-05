import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { parseServerConfiguration } from '@ibeseech/configuration/server';
import { RealtimeGateway } from '../dist/realtime/gateway.js';
import { ApplicationError } from '../dist/common/errors/application-error.js';

const { fetch } = globalThis;

async function harness(context, { enabled = true, limit = 24 } = {}) {
  const server = createServer((_request, response) => response.end('rest'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const owners = new Map();
  const state = {
    active: true,
    unavailable: false,
    hints: [],
    events: [],
    maxDb: 0,
  };
  let occupied = 0;
  async function work(operation) {
    occupied++;
    state.maxDb = Math.max(state.maxDb, occupied);
    try {
      if (state.unavailable) throw new Error('Database unavailable');
      return await operation();
    } finally {
      occupied--;
    }
  }
  const store = {
    connect: (actor) =>
      work(() => {
        if (owners.has(actor.sid)) return { retry: 15 };
        owners.set(actor.sid, actor.generation);
        return { until: Date.now() + 60_000, lease: Date.now() + 15_000 };
      }),
    disconnect: (actor) =>
      work(() => {
        if (owners.get(actor.sid) === actor.generation)
          owners.delete(actor.sid);
      }),
    scan: (actors) =>
      work(() =>
        actors.flatMap((actor) =>
          state.active && owners.get(actor.sid) === actor.generation
            ? [
                {
                  fence: actor.generation,
                  lease: BigInt(Date.now() + 15_000),
                  hints: state.hints,
                  overflow: null,
                  events: state.events.filter(
                    ({ revision }) =>
                      actor.after_revision !== undefined &&
                      BigInt(revision) > BigInt(actor.after_revision),
                  ),
                },
              ]
            : [],
        ),
      ),
    claim: () => work(() => []),
    sweep: () => work(() => undefined),
  };
  const sessions = {
    onboardingOwner: (token) =>
      work(() => {
        if (!['good', 'other'].includes(token))
          throw new ApplicationError('AUTHENTICATION_REQUIRED');
        return { id: token, accountId: token, accessDigest: 'fixture' };
      }),
  };
  const transport =
    enabled &&
    new RealtimeGateway(server, { sessions }, store, limit, false, {
      wait: () => 30,
    });
  context.after(async () => {
    if (transport) await transport.close();
    await new Promise((resolve) => server.close(resolve));
  });
  const connect = (options = {}) => {
    const ws = new WebSocket(
      origin.replace('http', 'ws') + (options.path ?? '/auth/realtime'),
      options.protocol ?? 'ibeseech.rt.v1',
      {
        ...options,
        headers: { Authorization: 'Bearer ' + (options.token ?? 'good') },
      },
    );
    ws.on('error', () => undefined);
    const messages = [];
    ws.on('message', (data) => messages.push(JSON.parse(data)));
    return { ws, messages };
  };
  return { origin, connect, state, transport };
}
function command(ws, type, fields = {}) {
  ws.send(JSON.stringify({ v: 1, kind: 'control', type, ...fields }));
}
async function until(predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = predicate();
    if (result) return result;
    await delay(15);
  }
  assert.fail('Expected result was not observed');
}
async function rejected(client, status) {
  const [, response] = await once(client.ws, 'unexpected-response');
  response.resume();
  client.ws.terminate();
  assert.equal(response.statusCode, status);
}

test('RT process configuration defaults disabled and rejects unsafe limits and environments', () => {
  const parse = (inputs) =>
    parseServerConfiguration({
      APP_NAME: 'iBeseech',
      APP_ENV: 'local',
      PORT: '3100',
      ...inputs,
    }).realtime;
  assert.equal(parse({}).enabled, false);
  assert.equal(parse({ REALTIME_ENABLED: 'true' }).enabled, true);
  assert.equal(
    parse({ REALTIME_ENABLED: 'true', REALTIME_CONNECTION_LIMIT: '25' })
      .enabled,
    false,
  );
  assert.equal(
    parse({ APP_ENV: 'production', REALTIME_ENABLED: 'true' }).enabled,
    false,
  );
});

test('disabled mode keeps REST and refuses socket upgrades', async (context) => {
  const fixture = await harness(context, { enabled: false });
  assert.equal(await (await fetch(fixture.origin)).text(), 'rest');
  await assert.rejects(once(fixture.connect().ws, 'open'));
});

test('upgrade denies unknown bearer, browser origin and unknown protocol', async (context) => {
  const fixture = await harness(context);
  await rejected(fixture.connect({ token: 'wrong' }), 401);
  await rejected(fixture.connect({ origin: 'https://browser.invalid' }), 403);
  await rejected(fixture.connect({ protocol: 'other' }), 403);
  await rejected(
    fixture.connect({ path: '/auth/realtime?access_token=fixture' }),
    404,
  );
});

test('multiplexes empty projections, fences duplicate ownership and closes on revocation', async (context) => {
  const fixture = await harness(context);
  const { ws, messages } = fixture.connect();
  await once(ws, 'open');
  await rejected(fixture.connect(), 429);
  command(ws, 'subscribe', { scope: 'sync' });
  command(ws, 'subscribe', { scope: 'account' });
  await until(
    () => messages.filter((m) => m.type === 'subscribed').length === 2,
  );
  fixture.state.hints = [{ scope: 'sync', epoch: 'q', revision: '1' }];
  fixture.state.events = [
    { event_id: 'opaque', created_at: new Date().toISOString(), revision: '1' },
  ];
  const hint = await until(() =>
    messages.find((m) => m.type === 'resync.required'),
  );
  const event = await until(() =>
    messages.find((m) => m.type === 'account.changed'),
  );
  assert.equal(hint.stream, messages.find((m) => m.scope === 'sync').stream);
  assert.deepEqual(event.payload, {});
  command(ws, 'ack', {
    stream: event.stream,
    epoch: event.epoch,
    revision: '1',
  });
  fixture.state.active = false;
  const [code] = await once(ws, 'close');
  assert.equal(code, 4401);
});

test('scopes are server allowlisted and fragmented oversize input is rejected', async (context) => {
  const fixture = await harness(context);
  const first = fixture.connect();
  await once(first.ws, 'open');
  command(first.ws, 'subscribe', { scope: 'any-account' });
  assert.equal((await once(first.ws, 'close'))[0], 1002);
  const second = fixture.connect({ token: 'other' });
  await once(second.ws, 'open');
  second.ws.send('x'.repeat(5000), { fin: false });
  second.ws.send('x'.repeat(5000), { fin: true });
  assert.equal((await once(second.ws, 'close'))[0], 1009);
});

test('single borrower keeps REST available and database failure closes the socket', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'sync' });
  const timings = [];
  for (let i = 0; i < 8; i++) {
    const start = performance.now();
    assert.equal(await (await fetch(fixture.origin)).text(), 'rest');
    timings.push(performance.now() - start);
  }
  assert.equal(fixture.state.maxDb, 1);
  assert.ok(timings.every(Number.isFinite));
  const closed = once(client.ws, 'close');
  fixture.state.unavailable = true;
  assert.equal((await closed)[0], 1011);
});

test('shutdown closes a connected socket', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  const closed = once(client.ws, 'close');
  await fixture.transport.close();
  assert.equal((await closed)[0], 1001);
});

test('a slow consumer cannot queue more output and receives a resync close', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'sync' });
  await until(() => client.messages.find((m) => m.type === 'subscribed'));
  const [peer] = fixture.transport.peers.values();
  Object.defineProperty(peer.ws, 'bufferedAmount', { get: () => 64 * 1024 });
  const closed = once(client.ws, 'close');
  fixture.state.hints = [{ scope: 'sync', epoch: 'fixture', revision: '1' }];
  assert.equal((await closed)[0], 4409);
  assert.equal(
    client.messages.filter((m) => m.type === 'resync.required').length,
    0,
  );
});

test('session-owned temporary signals coalesce and application commands are rate limited', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'sync' });
  const subscription = await until(() =>
    client.messages.find((m) => m.type === 'subscribed'),
  );
  fixture.transport.signalTemporary('other', 'sync');
  await delay(80);
  assert.equal(
    client.messages.filter((m) => m.type === 'scope.temporary').length,
    0,
  );
  fixture.transport.signalTemporary('good', 'sync');
  fixture.transport.signalTemporary('good', 'sync');
  const signal = await until(() =>
    client.messages.find((m) => m.type === 'scope.temporary'),
  );
  assert.deepEqual(signal.payload, {});
  assert.ok(Date.parse(signal.expiresAt) > Date.parse(signal.at));
  assert.equal(
    client.messages.filter((m) => m.type === 'scope.temporary').length,
    1,
  );
  const closed = once(client.ws, 'close');
  for (let index = 0; index < 6; index++) {
    command(client.ws, 'ack', {
      stream: subscription.stream,
      epoch: subscription.epoch,
      revision: '0',
    });
  }
  assert.equal((await closed)[0], 4429);
});

test('gap returns resync and suppresses out-of-order durable delivery', async (context) => {
  const fixture = await harness(context);
  fixture.state.events = [
    { event_id: 'later', revision: '2', created_at: new Date().toISOString() },
    { event_id: 'latest', revision: '3', created_at: new Date().toISOString() },
  ];
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'account' });
  await until(() => client.messages.find((m) => m.type === 'resync.required'));
  assert.equal(
    client.messages.filter((m) => m.type === 'account.changed').length,
    0,
  );
});
