import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { clearTimeout } from 'node:timers';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { parseServerConfiguration } from '@ibeseech/configuration/server';
import { authClientResolver } from '../dist/auth/auth-request-limits.js';
import { RealtimeGateway } from '../dist/realtime/gateway.js';
import { ApplicationError } from '../dist/common/errors/application-error.js';

const { fetch } = globalThis;

async function harness(
  context,
  {
    enabled = true,
    limit = 24,
    hosted = false,
    mode = 'local-direct',
    resolver,
    explicit = true,
  } = {},
) {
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
    claimed: [],
    blocks: new Map(),
    counts: new Map(),
  };
  let occupied = 0;
  async function work(name, operation) {
    occupied++;
    state.maxDb = Math.max(state.maxDb, occupied);
    try {
      state.counts.set(name, (state.counts.get(name) ?? 0) + 1);
      if (state.blocks.has(name)) await state.blocks.get(name);
      if (state.unavailable) throw new Error('Database unavailable');
      return await operation();
    } finally {
      occupied--;
    }
  }
  const store = {
    connect: (actor, shared) =>
      work('connect', () => {
        assert.equal(shared, mode === 'development-shared');
        if (state.admission) return state.admission;
        if (owners.has(actor.sid)) return { retry: 15 };
        owners.set(actor.sid, actor.generation);
        return { until: Date.now() + 60_000, lease: Date.now() + 15_000 };
      }),
    disconnect: (actor) =>
      work('disconnect', () => {
        if (owners.get(actor.sid) === actor.generation)
          owners.delete(actor.sid);
      }),
    scan: (actors) =>
      work('scan', () =>
        actors.flatMap((actor) =>
          state.active && owners.get(actor.sid) === actor.generation
            ? [
                {
                  fence: actor.generation,
                  lease: BigInt(Date.now() + 15_000),
                  hints: state.hints,
                  overflow: null,
                  published:
                    state.published ?? state.events.at(-1)?.revision ?? '0',
                  events: state.events
                    .filter(
                      ({ revision }) =>
                        actor.after_revision !== undefined &&
                        BigInt(revision) > BigInt(actor.after_revision),
                    )
                    .slice(0, 4),
                },
              ]
            : [],
        ),
      ),
    claim: () => work('claim', () => state.claimed.splice(0)),
    finish: () => work('finish', () => 1),
    sweep: () => work('sweep', () => undefined),
  };
  const sessions = {
    realtimeAdmissionOwner: (token) =>
      work('auth', () => {
        if (!['good', 'other', 'third'].includes(token))
          throw new ApplicationError('AUTHENTICATION_REQUIRED');
        return { id: token, accountId: token, accessDigest: 'fixture' };
      }),
  };
  const transport =
    enabled &&
    new RealtimeGateway(
      server,
      {
        sessions,
        realtimeAdmissionMode: explicit ? mode : undefined,
        sharedDevelopmentBudget:
          mode === 'development-shared' ? true : undefined,
        clientAddress: hosted
          ? resolver
          : authClientResolver({ kind: 'local' }),
      },
      store,
      limit,
      hosted,
      {
        wait: () => 30,
      },
    );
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
        headers: {
          ...(hosted
            ? { Host: 'api-dev.ibeseech.com', 'X-Forwarded-Proto': 'https' }
            : {}),
          Authorization: 'Bearer ' + (options.token ?? 'good'),
          ...options.headers,
        },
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
function block(state, operation) {
  const before = state.counts.get(operation) ?? 0;
  let release;
  state.blocks.set(
    operation,
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  return {
    entered: () => until(() => state.counts.get(operation) > before),
    release: () => {
      state.blocks.delete(operation);
      release();
    },
  };
}

const waitFor = (client, predicate) =>
  until(() => client.messages.find(predicate));
function complete(ws, boundary) {
  command(ws, 'sync.complete', {
    stream: boundary.stream,
    epoch: boundary.epoch,
    revision: boundary.revision,
  });
}
function event(revision) {
  return {
    event_id: 'event-' + revision,
    revision: String(revision),
    created_at: new Date().toISOString(),
  };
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
  const boundary = await until(() =>
    messages.find((m) => m.type === 'resync.required' && m.revision === '0'),
  );
  complete(ws, boundary);
  fixture.state.hints = [{ scope: 'sync', epoch: 'q', revision: '1' }];
  fixture.state.events = [
    { event_id: 'opaque', created_at: new Date().toISOString(), revision: '1' },
  ];
  const hint = await until(() =>
    messages.find(
      (m) => m.type === 'resync.required' && m.revision === undefined,
    ),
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

for (const operation of ['scan', 'claim', 'finish', 'sweep']) {
  test('simultaneous admissions queue during ' + operation, async (context) => {
    const fixture = await harness(context);
    const pause = block(fixture.state, operation);
    if (operation === 'scan') {
      const current = fixture.connect();
      await once(current.ws, 'open');
      command(current.ws, 'subscribe', { scope: 'sync' });
    } else if (operation === 'sweep') {
      clearTimeout(fixture.transport.cleanupTimer);
      fixture.transport.scheduleCleanup(0);
    } else {
      if (operation === 'finish') fixture.state.claimed.push('fixture');
      clearTimeout(fixture.transport.workerTimer);
      fixture.transport.scheduleWorker(0);
    }
    await pause.entered();
    const a = fixture.connect({ token: 'other' });
    const b = fixture.connect({ token: 'third' });
    const opened = Promise.all([once(a.ws, 'open'), once(b.ws, 'open')]);
    try {
      await until(() => fixture.transport.upgrades.size === 2);
      assert.equal(await (await fetch(fixture.origin)).text(), 'rest');
    } finally {
      pause.release();
    }
    await opened;
    assert.equal(fixture.state.maxDb, 1);
  });
}

test('expired admission result is rejected and released', async (context) => {
  const fixture = await harness(context);
  fixture.state.admission = {
    until: Date.now() + 60_000,
    lease: Date.now() - 1,
  };
  await rejected(fixture.connect(), 503);
  assert.equal(fixture.transport.peers.size, 0);
  assert.equal(fixture.state.counts.get('disconnect'), 1);
});

test('a delayed scan cannot restore an expired connection or emit a queued signal', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'sync' });
  await waitFor(client, (frame) => frame.type === 'subscribed');
  const pause = block(fixture.state, 'scan');
  await pause.entered();
  const [peer] = fixture.transport.peers.values();
  peer.lease = Date.now() + 30;
  fixture.transport.armExpiry(peer);
  const closed = once(client.ws, 'close');
  try {
    assert.equal((await closed)[0], 4401);
    fixture.state.hints = [{ scope: 'sync', epoch: 'late', revision: '1' }];
  } finally {
    pause.release();
  }
  assert.equal(
    client.messages.filter((m) => m.type === 'resync.required').length,
    0,
  );
});

test('missing revision after partial replay establishes a fresh boundary and advances', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'account' });
  complete(
    client.ws,
    await waitFor(
      client,
      (m) => m.type === 'resync.required' && m.revision === '0',
    ),
  );
  await waitFor(client, (m) => m.type === 'ack');
  fixture.state.events = [event(1), event(1), event(3)];
  const first = await waitFor(
    client,
    (m) => m.type === 'account.changed' && m.revision === '1',
  );
  const boundary = await waitFor(
    client,
    (m) => m.type === 'resync.required' && m.revision === '3',
  );
  command(client.ws, 'ack', {
    stream: first.stream,
    epoch: first.epoch,
    revision: '1',
  });
  complete(client.ws, boundary);
  fixture.state.events.push(event(4));
  await waitFor(
    client,
    (m) => m.type === 'account.changed' && m.revision === '4',
  );
  assert.deepEqual(
    client.messages
      .filter((m) => m.type === 'account.changed')
      .map((m) => m.revision),
    ['1', '4'],
  );
});

test('cursor from a previous process and entirely expired history recover through a REST boundary', async (context) => {
  const fixture = await harness(context);
  fixture.state.published = '20';
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', {
    scope: 'account',
    cursor: '11111111-1111-4111-8111-111111111111',
  });
  const boundary = await waitFor(client, (m) => m.type === 'resync.required');
  assert.equal(boundary.revision, '20');
  assert.equal(await (await fetch(fixture.origin)).text(), 'rest');
  complete(client.ws, boundary);
  const ack = await waitFor(client, (m) => m.type === 'ack');
  assert.equal(ack.revision, '20');
  fixture.state.published = '21';
  fixture.state.events = [event(21)];
  await waitFor(
    client,
    (m) => m.type === 'account.changed' && m.revision === '21',
  );
  assert.equal(
    client.messages.filter((m) => m.type === 'resync.required').length,
    1,
  );
});

test('shutdown forcibly terminates a slow unresponsive peer and cancels queued admission', async (context) => {
  const fixture = await harness(context);
  const client = fixture.connect();
  await once(client.ws, 'open');
  command(client.ws, 'subscribe', { scope: 'sync' });
  await waitFor(client, (m) => m.type === 'subscribed');
  const [peer] = fixture.transport.peers.values();
  client.ws._socket.pause();
  Object.defineProperty(peer.ws, 'bufferedAmount', { get: () => 64 * 1024 });
  const pending = block(fixture.state, 'connect');
  const inFlight = fixture.connect({ token: 'other' });
  await pending.entered();
  const queued = fixture.connect({ token: 'third' });
  await until(() => fixture.transport.upgrades.size === 2);
  const start = performance.now();
  const terminated = once(peer.ws, 'close').then(
    () => performance.now() - start,
  );
  try {
    await fixture.transport.close();
    const elapsed = performance.now() - start;
    const transportMs = await terminated;
    assert.ok(elapsed >= 950 && elapsed < 1_400, String(elapsed));
    assert.ok(transportMs >= 700 && transportMs < 950, String(transportMs));
    assert.equal(fixture.transport.wss.clients.size, 0);
    assert.equal(fixture.transport.peers.size, 0);
    assert.equal(fixture.state.counts.get('connect'), 2);
    context.diagnostic(
      'Transport terminated in ' +
        transportMs.toFixed(1) +
        ' ms; full drain returned in ' +
        elapsed.toFixed(1) +
        ' ms',
    );
  } finally {
    pending.release();
    for (const socket of [inFlight.ws, queued.ws, client.ws])
      socket.terminate();
    await fixture.transport.work.pending;
    assert.equal(fixture.transport.peers.size, 0);
  }
});

test('a queued upgrade times out without starting authentication', async (context) => {
  const fixture = await harness(context);
  const pending = block(fixture.state, 'connect');
  const stalled = fixture.connect();
  await pending.entered();
  const queued = fixture.connect({ token: 'other' });
  const start = performance.now();
  try {
    await rejected(queued, 503);
    const elapsed = performance.now() - start;
    assert.ok(elapsed >= 4_800 && elapsed < 6_000, String(elapsed));
    assert.equal(fixture.state.counts.get('auth'), 1);
    context.diagnostic(
      'Queued admission refused after ' +
        elapsed.toFixed(1) +
        ' ms without authenticating',
    );
  } finally {
    pending.release();
    stalled.ws.terminate();
    await fixture.transport.work.pending;
  }
  assert.equal(fixture.transport.peers.size, 0);
  assert.equal(fixture.state.counts.get('auth'), 1);
});

test('a valid acknowledged cursor replays retained tail in bounded batches', async (context) => {
  const fixture = await harness(context);
  const first = fixture.connect();
  await once(first.ws, 'open');
  command(first.ws, 'subscribe', { scope: 'account' });
  complete(first.ws, await waitFor(first, (m) => m.type === 'resync.required'));
  const checkpoint = await waitFor(first, (m) => m.type === 'ack');
  const closed = once(first.ws, 'close');
  first.ws.close();
  await closed;
  fixture.state.events = Array.from({ length: 7 }, (_, index) =>
    event(index + 1),
  );
  const next = fixture.connect();
  await once(next.ws, 'open');
  command(next.ws, 'subscribe', {
    scope: 'account',
    cursor: checkpoint.cursor,
  });
  await waitFor(
    next,
    (m) => m.type === 'account.changed' && m.revision === '7',
  );
  assert.deepEqual(
    next.messages
      .filter((m) => m.type === 'account.changed')
      .map((m) => m.revision),
    ['1', '2', '3', '4', '5', '6', '7'],
  );
  assert.ok(next.messages.every((m) => m.type !== 'resync.required'));
});

function response(client) {
  return new Promise((resolve) => {
    client.ws.once('open', () => resolve({ status: 101 }));
    client.ws.once('unexpected-response', (request, res) => {
      res.resume();
      request.destroy();
      resolve({ status: res.statusCode, retry: res.headers['retry-after'] });
    });
  });
}

test('approved shared ingress requires the exact native protocol, TLS and host', async (t) => {
  const { connect, state } = await harness(t, {
    hosted: true,
    mode: 'development-shared',
  });
  for (const options of [
    { headers: { Host: 'unapproved.example' } },
    { headers: { 'X-Forwarded-Proto': 'http' } },
    { headers: { 'X-Forwarded-Proto': ['https', 'http'] } },
    { headers: { Origin: 'https://api-dev.ibeseech.com' } },
    { protocol: 'ibeseech.rt.v2' },
    { protocol: ['ibeseech.rt.v1', 'foreign.v1'] },
  ])
    assert.equal((await response(connect(options))).status, 403);
  for (const Authorization of [
    '',
    'Basic fixture',
    ['Bearer good', 'Bearer other'],
  ])
    assert.equal(
      (await response(connect({ headers: { Authorization } }))).status,
      401,
    );
  assert.equal(state.counts.get('auth'), undefined);

  const valid = await Promise.all([
    response(connect()),
    response(
      connect({
        headers: { Host: 'ibeseech-api-dev.onrender.com' },
        token: 'other',
      }),
    ),
  ]);
  assert.deepEqual(
    valid.map(({ status }) => status),
    [101, 101],
  );
  assert.equal((await response(connect({ token: 'expired' }))).status, 401);
});

test('shared ingress ignores spoofed client attribution and keeps REST available during a handshake flood', async (t) => {
  const { origin, connect, state } = await harness(t, {
    hosted: true,
    mode: 'development-shared',
  });
  const auth = block(state, 'auth');
  try {
    const burst = Array.from({ length: 4 }, (_, index) =>
      response(
        connect({
          token: 'revoked',
          headers: {
            'CF-Connecting-IP': '203.0.113.' + index,
            'X-Forwarded-For': '198.51.100.' + index,
          },
        }),
      ),
    );
    await auth.entered();
    assert.deepEqual(
      await response(
        connect({ headers: { 'CF-Connecting-IP': '203.0.113.55' } }),
      ),
      { status: 503, retry: '1' },
    );
    assert.equal(await (await fetch(origin)).text(), 'rest');
    assert.equal(state.counts.get('auth'), 1);
    auth.release();
    assert.deepEqual(
      (await Promise.all(burst)).map(({ status }) => status),
      [401, 401, 401, 401],
    );
    assert.deepEqual(await response(connect()), { status: 429, retry: '5' });
    assert.equal(state.maxDb, 1);
    assert.equal(state.counts.get('connect'), undefined);
  } finally {
    auth.release();
  }
});

test('a missing resolver or an implicit mode cannot fall back to shared ingress', async (t) => {
  for (const options of [
    { hosted: true, mode: 'hosted-trusted' },
    { hosted: true, mode: 'development-shared', explicit: false },
    { hosted: true, mode: 'local-direct' },
    { hosted: false, mode: 'development-shared' },
  ]) {
    const { connect, state } = await harness(t, options);
    assert.equal(
      (
        await response(
          connect({ headers: { 'CF-Connecting-IP': '203.0.113.3' } }),
        )
      ).status,
      403,
    );
    assert.equal(state.counts.get('auth'), undefined);
  }
});

test('trusted admission requires a resolver that authenticates the immediate peer', async (t) => {
  const trusted = await harness(t, {
    hosted: true,
    mode: 'hosted-trusted',
    resolver: authClientResolver({ kind: 'proxy', networks: ['127.0.0.1/32'] }),
  });
  const foreign = await harness(t, {
    hosted: true,
    mode: 'hosted-trusted',
    resolver: authClientResolver({
      kind: 'proxy',
      networks: ['198.51.100.0/24'],
    }),
  });
  for (const [fixture, headers] of [
    [trusted, {}],
    [trusted, { 'CF-Connecting-IP': ['203.0.113.2', '203.0.113.3'] }],
    [foreign, { 'CF-Connecting-IP': '203.0.113.2' }],
  ])
    assert.equal((await response(fixture.connect({ headers }))).status, 403);
  assert.equal(
    (
      await response(
        trusted.connect({ headers: { 'CF-Connecting-IP': '203.0.113.2' } }),
      )
    ).status,
    101,
  );
  assert.equal(foreign.state.counts.get('auth'), undefined);
});
