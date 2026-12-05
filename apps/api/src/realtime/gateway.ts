import { randomUUID } from 'node:crypto';
import { STATUS_CODES, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { FastifyRequest } from 'fastify';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { AuthenticationOptions } from '../auth/auth-controller.js';
import type { BackendLogger } from '../common/logging/backend-logger.js';
import { drainMaintenance } from '../common/maintenance-drain.js';
import { isRenderAuthHost } from '../auth/auth-request-limits.js';
import {
  DatabaseDistribution,
  PollWake,
  dispatch,
  type Actor,
  type Authorization,
  type RealtimeStore,
  type Scope,
  type WakeSignals,
} from './store.js';

const protocol = 'ibeseech.rt.v1';
const path = '/auth/realtime';
const maxFrame = 16 * 1024;
const maxBuffer = 64 * 1024;
const allowed = new Set<Scope>(['account', 'sync']);
const revision = /^(0|[1-9][0-9]{0,18})$/;

interface Subscription {
  readonly handle: string;
  readonly scope: Scope;
  readonly epoch: string;
  hint?: string;
  temporary?: string;
  observed: bigint;
  ack: bigint;
}
interface Peer {
  readonly ws: WebSocket;
  readonly actor: Actor;
  readonly deadline: number;
  readonly subscriptions: Map<string, Subscription>;
  lease: number;
  nextPing: number;
  missedPongs: number;
  tokens: number;
  commandAt: number;
  pendingFrames: number;
  subscribed: boolean;
  overflow?: string;
  initial: ReturnType<typeof setTimeout>;
  expires?: ReturnType<typeof setTimeout>;
}
interface Cursor {
  sid: string;
  scope: Scope;
  after: bigint;
  until: number;
}

interface TransportDelivery {
  send(
    peer: Peer,
    kind: string,
    type: string,
    data?: Record<string, unknown>,
  ): void;
}

class SocketDelivery implements TransportDelivery {
  send(
    peer: Peer,
    kind: string,
    type: string,
    data: Record<string, unknown> = {},
  ) {
    if (peer.ws.readyState !== WebSocket.OPEN) return;
    const payload = JSON.stringify({ v: 1, kind, type, ...data });
    const size = Buffer.byteLength(payload);
    if (
      peer.pendingFrames >= 32 ||
      size > maxFrame ||
      peer.ws.bufferedAmount + size > maxBuffer
    ) {
      peer.ws.close(4409, 'resync');
      return;
    }
    peer.pendingFrames++;
    peer.ws.send(payload, (error) => {
      peer.pendingFrames--;
      if (error) peer.ws.terminate();
    });
  }
}

class BoundedCommands {
  allow(peer: Peer, now: number) {
    peer.tokens = Math.min(
      6,
      peer.tokens + Math.max(0, now - peer.commandAt) / 2_000,
    );
    peer.commandAt = now;
    if (peer.tokens < 1) return false;
    peer.tokens--;
    return true;
  }
}

interface TemporaryEvent {
  id: string;
  at: number;
  expires: number;
}
interface TemporaryEvents {
  set(account: string, scope: Scope): boolean;
  read(account: string, scope: Scope): TemporaryEvent | undefined;
  clear(): void;
}
class LocalTemporaryEvents implements TemporaryEvents {
  private readonly events = new Map<string, TemporaryEvent>();

  set(account: string, scope: Scope) {
    const now = Date.now();
    const key = account + ':' + scope;
    const prior = this.events.get(key);
    if (prior && prior.expires > now) return true;
    if (this.events.size >= 96) {
      for (const [id, event] of this.events)
        if (event.expires <= now) this.events.delete(id);
      if (this.events.size >= 96) return false;
    }
    this.events.set(key, { id: randomUUID(), at: now, expires: now + 5_000 });
    return true;
  }

  read(account: string, scope: Scope) {
    const key = account + ':' + scope;
    const event = this.events.get(key);
    if (event && event.expires > Date.now()) return event;
    this.events.delete(key);
  }

  clear() {
    this.events.clear();
  }
}

export class RealtimeGateway {
  private readonly wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 8 * 1024,
    maxFragments: 16,
    maxBufferedChunks: 32,
    ...{ maxPendingAutoPongs: 4, closeTimeout: 1_000 },
    handleProtocols: (requested) =>
      requested.has(protocol) ? protocol : false,
  });
  private readonly peers = new Map<string, Peer>();
  private readonly upgrades = new Set<Duplex>();
  private readonly releases = new Map<string, Actor>();
  private readonly ip = new Map<string, { tokens: number; at: number }>();
  private readonly upgradeBudget = { tokens: 16, at: performance.now() };
  private readonly cursors = new Map<string, Cursor>();
  private readonly delivery: TransportDelivery = new SocketDelivery();
  private readonly commands = new BoundedCommands();
  private readonly temporary: TemporaryEvents = new LocalTemporaryEvents();
  private readonly distribution: DatabaseDistribution;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<unknown>;
  private shuttingDown = false;
  private closing?: Promise<void>;
  private degraded = false;
  private swept = 0;

  constructor(
    private readonly server: Server,
    private readonly auth: AuthenticationOptions,
    private readonly store: RealtimeStore,
    private readonly limit: number,
    private readonly hosted: boolean,
    private readonly wake: WakeSignals = new PollWake(),
    private readonly logger?: BackendLogger,
  ) {
    this.distribution = new DatabaseDistribution(store);
    server.on('upgrade', this.upgrade);
    this.schedule();
  }

  private run<T>(operation: () => Promise<T>): Promise<T> | undefined {
    if (this.pending || this.shuttingDown) return;
    const pending = operation();
    this.pending = pending;
    void pending
      .finally(() => {
        if (this.pending === pending) this.pending = undefined;
      })
      .catch(() => undefined);
    return pending;
  }

  private address(request: IncomingMessage) {
    if (!this.hosted) return request.socket.remoteAddress;
    if (!isRenderAuthHost(request.headers.host)) return;
    return this.auth.clientAddress?.({
      raw: request,
      headers: request.headers,
    } as FastifyRequest);
  }

  private allowAddress(address: string) {
    const now = performance.now();
    const budget = this.upgradeBudget;
    budget.tokens = Math.min(16, budget.tokens + (now - budget.at) / 500);
    budget.at = now;
    if (budget.tokens < 1) return false;
    if (this.ip.size >= 1_024) {
      for (const [key, state] of this.ip) {
        if (now - state.at >= 60_000) this.ip.delete(key);
      }
      if (this.ip.size >= 1_024 && !this.ip.has(address)) return false;
    }
    const state = this.ip.get(address) ?? { tokens: 4, at: now };
    state.tokens = Math.min(4, state.tokens + (now - state.at) / 5_000);
    state.at = now;
    this.ip.set(address, state);
    if (state.tokens < 1) return false;
    state.tokens--;
    budget.tokens--;
    return true;
  }

  private reject(socket: Duplex, status: number, retry?: number) {
    if (socket.destroyed) return;
    socket.end(
      'HTTP/1.1 ' +
        status +
        ' ' +
        STATUS_CODES[status] +
        '\r\nConnection: close\r\nContent-Length: 0\r\n' +
        (retry === undefined ? '' : 'Retry-After: ' + retry + '\r\n') +
        '\r\n',
    );
  }

  private readonly upgrade = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => {
    socket.on('error', () => socket.destroy());
    if (req.url !== path || req.method !== 'GET') {
      this.reject(socket, 404);
      return;
    }
    if (
      req.headers.upgrade?.toLowerCase() !== 'websocket' ||
      req.headers['sec-websocket-version'] !== '13' ||
      typeof req.headers['sec-websocket-key'] !== 'string' ||
      !/^[A-Za-z0-9+/]{22}==$/.test(req.headers['sec-websocket-key'])
    ) {
      this.reject(socket, 400);
      return;
    }
    const address = this.address(req);
    const protocols = req.headers['sec-websocket-protocol']
      ?.split(',')
      .map((value) => value.trim());
    const authorization = req.headers.authorization;
    const authFields = req.rawHeaders.filter(
      (item, index) =>
        index % 2 === 0 && item.toLowerCase() === 'authorization',
    );
    if (
      !address ||
      req.headers.origin !== undefined ||
      !protocols?.includes(protocol) ||
      (this.hosted && req.headers['x-forwarded-proto'] !== 'https')
    ) {
      this.reject(socket, 403);
      return;
    }
    if (
      typeof authorization !== 'string' ||
      authFields.length !== 1 ||
      !/^Bearer [A-Za-z0-9._~-]{1,512}$/.test(authorization) ||
      !this.auth.sessions
    ) {
      this.reject(socket, 401);
      return;
    }
    if (
      this.shuttingDown ||
      this.peers.size + this.upgrades.size >= this.limit ||
      this.upgrades.size >= 16 ||
      this.pending
    ) {
      this.reject(socket, 503, 1);
      return;
    }
    if (!this.allowAddress(address)) {
      this.reject(socket, 429, 5);
      return;
    }
    this.upgrades.add(socket);
    socket.pause();
    const timeout = setTimeout(() => socket.destroy(), 5_000);
    const auth = this.auth.sessions;
    const task = this.run(async () => {
      let owner: Awaited<ReturnType<typeof auth.onboardingOwner>>;
      try {
        owner = await auth.onboardingOwner(authorization.slice(7));
      } catch (error) {
        const denied =
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'AUTHENTICATION_REQUIRED';
        this.reject(socket, denied ? 401 : 503, denied ? undefined : 1);
        return;
      }
      if (this.shuttingDown || socket.destroyed) return;
      const actor: Actor = {
        sid: owner.id,
        aid: owner.accountId,
        digest: owner.accessDigest,
        generation: randomUUID(),
      };
      const admission = await this.store.connect(actor);
      const { until, lease } = admission ?? {};
      if (!until || !lease) {
        this.reject(socket, admission?.retry ? 429 : 401, admission?.retry);
        return;
      }
      if (this.shuttingDown || socket.destroyed) {
        if (!this.shuttingDown) await this.store.disconnect(actor);
        return;
      }
      let attached = false;
      try {
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          attached = true;
          this.attach(ws, actor, until, lease);
        });
      } finally {
        if (!attached) await this.store.disconnect(actor);
      }
    });
    void task
      ?.catch(() => this.reject(socket, 503, 1))
      .finally(() => {
        clearTimeout(timeout);
        this.upgrades.delete(socket);
        if (!socket.destroyed) socket.resume();
        if (this.peers.size === 1 && !this.shuttingDown) this.schedule();
      });
  };

  private attach(ws: WebSocket, actor: Actor, deadline: number, lease: number) {
    const peer: Peer = {
      ws,
      actor,
      deadline,
      lease,
      subscriptions: new Map(),
      nextPing: Date.now() + 30_000,
      missedPongs: 0,
      tokens: 6,
      commandAt: performance.now(),
      pendingFrames: 0,
      subscribed: false,
      initial: setTimeout(() => ws.close(1008, 'subscription required'), 5_000),
    };
    this.peers.set(actor.generation, peer);
    this.armExpiry(peer);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(peer.initial);
      clearTimeout(peer.expires);
      this.peers.delete(actor.generation);
      if (!this.shuttingDown && this.releases.size < 24)
        this.releases.set(actor.generation, actor);
    });
    ws.on('pong', () => {
      peer.missedPongs = 0;
    });
    ws.on('message', (data, binary) => this.command(peer, data, binary));
    this.delivery.send(peer, 'control', 'welcome', {
      at: new Date().toISOString(),
    });
  }

  private armExpiry(peer: Peer) {
    clearTimeout(peer.expires);
    peer.expires = setTimeout(
      () => peer.ws.close(4401, 'session unavailable'),
      Math.max(0, Math.min(peer.lease, peer.deadline) - Date.now()),
    );
    peer.expires.unref();
  }

  private command(peer: Peer, bytes: RawData, binary: boolean) {
    if (
      this.shuttingDown ||
      Date.now() >= Math.min(peer.deadline, peer.lease)
    ) {
      peer.ws.close(4401, 'session unavailable');
      return;
    }
    if (!this.commands.allow(peer, performance.now())) {
      this.delivery.send(peer, 'control', 'retry', { afterSeconds: 2 });
      peer.ws.close(4429, 'retry');
      return;
    }
    try {
      if (binary || !Buffer.isBuffer(bytes)) throw new Error();
      const cmd = JSON.parse(bytes.toString());
      if (!cmd || Array.isArray(cmd) || cmd.v !== 1 || cmd.kind !== 'control')
        throw new Error();
      switch (cmd.type) {
        case 'subscribe': {
          if (
            !Object.keys(cmd).every((key) =>
              ['v', 'kind', 'type', 'scope', 'cursor'].includes(key),
            ) ||
            !allowed.has(cmd.scope) ||
            (cmd.cursor !== undefined &&
              (typeof cmd.cursor !== 'string' ||
                !/^[a-f0-9-]{36}$/.test(cmd.cursor)))
          )
            throw new Error();
          if (peer.subscriptions.size >= 6) throw new Error();
          if (
            [...peer.subscriptions.values()].some(
              (sub) => sub.scope === cmd.scope,
            )
          )
            throw new Error();
          this.subscribe(peer, cmd.scope, cmd.cursor);
          return;
        }
        case 'unsubscribe':
        case 'ack': {
          if (
            !Object.keys(cmd).every((key) =>
              ['v', 'kind', 'type', 'stream', 'revision', 'epoch'].includes(
                key,
              ),
            ) ||
            typeof cmd.stream !== 'string'
          )
            throw new Error();
          const sub = peer.subscriptions.get(cmd.stream);
          if (!sub) throw new Error();
          if (cmd.type === 'unsubscribe') {
            peer.subscriptions.delete(cmd.stream);
          } else {
            if (
              cmd.epoch !== sub.epoch ||
              typeof cmd.revision !== 'string' ||
              !revision.test(cmd.revision)
            )
              throw new Error();
            const value = BigInt(cmd.revision);
            if (value < sub.ack || value > sub.observed) throw new Error();
            sub.ack = value;
            this.checkpoint(peer, sub);
          }
          return;
        }
        default:
          throw new Error();
      }
    } catch {
      this.delivery.send(peer, 'control', 'error', { code: 'invalid-command' });
      peer.ws.close(1002, 'invalid command');
    }
  }

  private subscribe(peer: Peer, scope: Scope, cursor?: string) {
    const checkpoint = cursor ? this.cursors.get(cursor) : undefined;
    const resumed =
      checkpoint &&
      checkpoint.sid === peer.actor.sid &&
      checkpoint.scope === scope &&
      checkpoint.until > Date.now();
    const start = resumed ? checkpoint.after : 0n;
    const sub: Subscription = {
      handle: randomUUID(),
      scope,
      epoch: randomUUID(),
      observed: start,
      ack: start,
    };
    peer.subscriptions.set(sub.handle, sub);
    clearTimeout(peer.initial);
    peer.subscribed = true;
    this.delivery.send(peer, 'control', 'subscribed', {
      scope,
      stream: sub.handle,
      epoch: sub.epoch,
    });
    if (cursor && !resumed) {
      this.resync(peer, sub);
      peer.subscriptions.delete(sub.handle);
    }
  }

  private resync(peer: Peer, sub: Subscription) {
    this.delivery.send(peer, 'control', 'resync.required', {
      stream: sub.handle,
      epoch: sub.epoch,
    });
  }

  // Internal best-effort adapter. Feature code owns scope authorization before
  // signaling. Delivery still waits for a fresh recipient authorization scan.
  signalTemporary(account: string, scope: Scope) {
    return !this.shuttingDown && this.temporary.set(account, scope);
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.shuttingDown) return;
    this.timer = setTimeout(() => {
      const task = this.run(async () => {
        await this.tick();
        if (this.degraded && !this.shuttingDown) {
          this.degraded = false;
          this.logger?.lifecycle('realtime.poll.recovered');
        }
      });
      void (task ?? Promise.resolve())
        .catch(() => {
          if (!this.degraded && !this.shuttingDown)
            this.logger?.lifecycle('realtime.poll.failed');
          this.degraded = true;
          // Uncertain authority cannot extend existing connections.
          for (const peer of this.peers.values())
            peer.ws.close(1011, 'temporarily unavailable');
        })
        .finally(() => this.schedule());
    }, this.wake.wait(!!this.peers.size));
    this.timer.unref();
  }

  private async tick() {
    const selected = [...this.peers.values()].filter(
      (peer) => peer.ws.readyState === WebSocket.OPEN,
    );
    const states = await this.store.scan(
      selected.map((peer) => ({
        ...peer.actor,
        after_revision: [...peer.subscriptions.values()]
          .find(({ scope }) => scope === 'account')
          ?.observed.toString(),
      })),
    );
    if (this.shuttingDown) return;
    const grants = new Map(states.map((state) => [state.fence, state]));
    const now = Date.now();
    for (const peer of selected) {
      const state = grants.get(peer.actor.generation);
      if (!state || now >= peer.deadline || now >= peer.lease) {
        peer.ws.close(4401, 'session unavailable');
        continue;
      }
      peer.lease = Number(state.lease);
      this.armExpiry(peer);
      if (now >= peer.nextPing) {
        if (peer.missedPongs >= 2) {
          peer.ws.terminate();
          continue;
        }
        peer.missedPongs++;
        peer.nextPing = now + 30_000;
        peer.ws.ping();
      }
      for (const sub of peer.subscriptions.values()) {
        const hint = state.hints.find((item) => item.scope === sub.scope);
        const mark = hint ? hint.epoch + ':' + hint.revision : undefined;
        if (mark && mark !== sub.hint) this.resync(peer, sub);
        if (state.overflow && !peer.overflow) this.resync(peer, sub);
        sub.hint = mark;
        const temporary = this.temporary.read(peer.actor.aid, sub.scope);
        if (temporary && temporary.id !== sub.temporary) {
          this.delivery.send(peer, 'event', 'scope.temporary', {
            id: temporary.id,
            stream: sub.handle,
            epoch: sub.epoch,
            at: new Date(temporary.at).toISOString(),
            expiresAt: new Date(temporary.expires).toISOString(),
            payload: {},
          });
          sub.temporary = temporary.id;
        }
        if (sub.scope === 'account')
          this.deliverDurable(peer, sub, state.events);
      }
      peer.overflow = state.overflow ?? undefined;
    }
    if (this.shuttingDown) return;
    // At most one database borrower, and only one bounded deferred action
    // per sweep where lookup work would otherwise delay REST acquisition.
    const release = this.releases.entries().next().value;
    if (release) {
      this.releases.delete(release[0]);
      await this.store.disconnect(release[1]);
    }
    if (this.shuttingDown) return;
    if (now - this.swept >= 60_000) {
      this.swept = now;
      await this.store.sweep();
      for (const [key, state] of this.cursors)
        if (state.until <= now) this.cursors.delete(key);
    }
    if (!this.shuttingDown)
      await dispatch(this.store, this.distribution, () => this.shuttingDown);
  }

  private deliverDurable(
    peer: Peer,
    sub: Subscription,
    frames: Authorization['events'],
  ) {
    for (const frame of frames) {
      if (peer.ws.readyState !== WebSocket.OPEN || Date.now() >= peer.lease)
        return;
      const next = BigInt(frame.revision);
      if (next <= sub.observed) continue;
      if (next !== sub.observed + 1n) {
        this.resync(peer, sub);
        peer.subscriptions.delete(sub.handle);
        return;
      }
      this.delivery.send(peer, 'event', 'account.changed', {
        id: frame.event_id,
        at: new Date(frame.created_at).toISOString(),
        stream: sub.handle,
        epoch: sub.epoch,
        revision: frame.revision,
        payload: {},
      });
      sub.observed = next;
    }
  }

  private checkpoint(peer: Peer, sub: Subscription) {
    const cursor = randomUUID();
    if (this.cursors.size >= 256) {
      const oldest = this.cursors.keys().next().value;
      if (oldest) this.cursors.delete(oldest);
    }
    this.cursors.set(cursor, {
      sid: peer.actor.sid,
      scope: sub.scope,
      after: sub.ack,
      until: Date.now() + 900_000,
    });
    this.delivery.send(peer, 'control', 'ack', {
      stream: sub.handle,
      epoch: sub.epoch,
      revision: sub.ack.toString(),
      cursor,
    });
  }

  close() {
    return (this.closing ??= this.drain());
  }

  private async drain() {
    this.shuttingDown = true;
    this.server.off('upgrade', this.upgrade);
    clearTimeout(this.timer);
    for (const socket of this.upgrades) socket.destroy();
    for (const peer of this.peers.values()) peer.ws.close(1001, 'draining');
    this.releases.clear();
    this.cursors.clear();
    this.temporary.clear();
    // Close-frame transmission and maintenance draining are bounded
    // independently. A pending DB call retains its existing runtime deadline.
    const [drained] = await Promise.all([
      drainMaintenance([this.pending?.then(() => undefined)], 1_000),
      new Promise<void>((resolve) => this.wss.close(() => resolve())),
    ]);
    if (!drained) this.logger?.lifecycle('realtime.shutdown.drain_timed_out');
  }
}
