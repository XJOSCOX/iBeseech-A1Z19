import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { STATUS_CODES, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { AuthenticationOptions } from '../auth/auth-controller.js';
import { startPerformanceStage } from '@ibeseech/database';
import type { BackendPerformanceCapture } from '../common/logging/performance-capture.js';
import { createRequestId } from '../common/request-correlation.js';
import type { BackendLogger } from '../common/logging/backend-logger.js';
import { drainMaintenance } from '../common/maintenance-drain.js';
import { isRenderAuthHost } from '../auth/auth-request-limits.js';
import {
  DatabaseDistribution,
  PollWake,
  type Actor,
  type Authorization,
  type RealtimeStore,
  type Scope,
  type WakeSignals,
} from './store.js';
import { RealtimeWork } from './work.js';

const protocol = 'ibeseech.rt.v1';
const path = '/auth/realtime';
const maxFrame = 16 * 1024;
const maxBuffer = 64 * 1024;
const handshakeDeadlineMs = 5_000;

interface AdmissionBudget {
  tokens: number;
  at: number;
}

type Ingress = { shared: true } | { shared: false; address: string };

function refill(
  budget: AdmissionBudget,
  now: number,
  capacity: number,
  interval: number,
) {
  budget.tokens = Math.min(
    capacity,
    budget.tokens + (now - budget.at) / interval,
  );
  budget.at = now;
  return budget.tokens >= 1;
}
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
  awaitingSnapshot?: bigint;
  needsBoundary: boolean;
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
      requested.size === 1 && requested.has(protocol) ? protocol : false,
  });
  private readonly peers = new Map<string, Peer>();
  private readonly upgrades = new Set<Duplex>();
  private readonly releases = new Map<string, Actor>();
  private readonly ip = new Map<string, AdmissionBudget>();
  private readonly sharedIngressBudget = { tokens: 4, at: performance.now() };
  private readonly upgradeBudget = { tokens: 16, at: performance.now() };
  private readonly cursors = new Map<string, Cursor>();
  private readonly delivery: TransportDelivery = new SocketDelivery();
  private readonly commands = new BoundedCommands();
  private readonly temporary: TemporaryEvents = new LocalTemporaryEvents();
  private readonly distribution: DatabaseDistribution;
  private readonly work = new RealtimeWork();
  private scanTimer?: ReturnType<typeof setTimeout>;
  private workerTimer?: ReturnType<typeof setTimeout>;
  private cleanupTimer?: ReturnType<typeof setTimeout>;
  private releasePending = false;
  private workerDelay = 5_000;
  private shuttingDown = false;
  private closing?: Promise<void>;
  private degraded = false;

  constructor(
    private readonly server: Server,
    private readonly auth: AuthenticationOptions,
    private readonly store: RealtimeStore,
    private readonly limit: number,
    private readonly hosted: boolean,
    private readonly wake: WakeSignals = new PollWake(),
    private readonly logger?: BackendLogger,
    private readonly capture?: BackendPerformanceCapture,
  ) {
    this.distribution = new DatabaseDistribution(store);
    server.on('upgrade', this.upgrade);
    this.scheduleWorker(this.workerDelay);
    this.scheduleCleanup();
  }

  private admission(request: IncomingMessage): Ingress | undefined {
    const headers = request.headersDistinct;
    if (
      this.hosted &&
      (headers.host?.length !== 1 ||
        !isRenderAuthHost(request.headers.host) ||
        headers['x-forwarded-proto']?.length !== 1 ||
        request.headers['x-forwarded-proto'] !== 'https')
    )
      return;

    const mode = this.auth.realtimeAdmissionMode;
    if (mode === 'development-shared') {
      if (
        this.hosted &&
        this.auth.sharedDevelopmentBudget &&
        !this.auth.clientAddress
      )
        return { shared: true };
      return;
    }
    if (
      this.auth.sharedDevelopmentBudget ||
      mode !== (this.hosted ? 'hosted-trusted' : 'local-direct')
    )
      return;
    const address = this.auth.clientAddress?.({
      raw: request,
      headers: request.headers,
    });
    if (address) return { shared: false, address };
  }

  private addressBudget(address: string, now: number) {
    if (this.ip.size >= 1_024) {
      for (const [key, state] of this.ip)
        if (now - state.at >= 60_000) this.ip.delete(key);
      if (this.ip.size >= 1_024 && !this.ip.has(address)) return;
    }
    const state = this.ip.get(address) ?? { tokens: 4, at: now };
    this.ip.set(address, state);
    return state;
  }

  private allowUpgrade(ingress: Ingress) {
    const now = performance.now();
    if (!refill(this.upgradeBudget, now, 16, 500)) return false;
    const budget = ingress.shared
      ? this.sharedIngressBudget
      : this.addressBudget(ingress.address, now);
    if (!budget || !refill(budget, now, 4, 5_000)) return false;
    budget.tokens--;
    this.upgradeBudget.tokens--;
    return true;
  }

  private reject(socket: Duplex, status: number, retry?: number) {
    if (socket.destroyed || socket.writableEnded) return;
    socket.end(
      'HTTP/1.1 ' +
        status +
        ' ' +
        STATUS_CODES[status] +
        '\r\nConnection: close\r\nContent-Length: 0\r\n' +
        (retry === undefined ? '' : 'Retry-After: ' + retry + '\r\n') +
        '\r\n',
      () => socket.destroy(),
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
    const ingress = this.admission(req);
    const authorization = req.headers.authorization;
    if (
      !ingress ||
      req.headers.origin !== undefined ||
      req.headersDistinct['sec-websocket-protocol']?.length !== 1 ||
      req.headers['sec-websocket-protocol'] !== protocol
    ) {
      this.reject(socket, 403);
      return;
    }
    if (
      typeof authorization !== 'string' ||
      req.headersDistinct.authorization?.length !== 1 ||
      !/^Bearer [A-Za-z0-9._~-]{1,512}$/.test(authorization) ||
      !this.auth.sessions
    ) {
      this.reject(socket, 401);
      return;
    }
    if (
      this.shuttingDown ||
      this.peers.size + this.upgrades.size >= this.limit ||
      this.upgrades.size >= (ingress.shared ? 4 : 16)
    ) {
      this.reject(socket, 503, 1);
      return;
    }
    if (!this.allowUpgrade(ingress)) {
      this.reject(socket, 429, 5);
      return;
    }
    this.upgrades.add(socket);
    socket.pause();
    const expires = performance.now() + handshakeDeadlineMs;
    let finish:
      | ((outcome: 'complete' | 'interrupted', status?: number) => void)
      | undefined;
    let status: number | undefined;
    const timeout = setTimeout(() => {
      finish?.('interrupted', 503);
      this.reject(socket, 503, 1);
    }, handshakeDeadlineMs);
    const live = () =>
      !this.shuttingDown &&
      !socket.destroyed &&
      !socket.writableEnded &&
      performance.now() < expires;
    const auth = this.auth.sessions;
    const admit = async () => {
      if (!live()) return;
      let owner: Awaited<ReturnType<typeof auth.realtimeAdmissionOwner>>;
      try {
        owner = await auth.realtimeAdmissionOwner(authorization.slice(7));
      } catch (error) {
        const denied =
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'AUTHENTICATION_REQUIRED';
        startPerformanceStage('dependency')?.(error);
        status = denied ? 401 : 503;
        this.reject(socket, status, denied ? undefined : 1);
        return;
      }
      if (!live()) return;
      const previous = this.releases.get(owner.id);
      if (previous) {
        await this.store.disconnect(previous);
        if (this.releases.get(owner.id) === previous)
          this.releases.delete(owner.id);
      }
      if (!live()) return;
      const actor: Actor = {
        sid: owner.id,
        aid: owner.accountId,
        digest: owner.accessDigest,
        generation: randomUUID(),
      };
      const admission = await this.store.connect(actor, ingress.shared);
      const { until, lease } = admission ?? {};
      if (!until || !lease) {
        status = admission?.retry ? 429 : 401;
        this.reject(socket, status, admission?.retry);
        return;
      }
      if (!live() || Date.now() >= Math.min(until, lease)) {
        if (!this.shuttingDown) await this.store.disconnect(actor);
        if (live()) this.reject(socket, 503, 1);
        return;
      }
      let attached = false;
      try {
        this.wss.handleUpgrade(req, socket, head, (ws) => {
          attached = true;
          status = 101;
          this.attach(ws, actor, until, lease);
        });
      } finally {
        if (!attached) await this.store.disconnect(actor);
      }
    };
    const job = this.capture
      ? this.capture.run(
          'websocket-admission',
          createRequestId(),
          req.headersDistinct['x-ibeseech-android-build']?.length === 1
            ? req.headers['x-ibeseech-android-build']
            : undefined,
          (complete) => {
            finish = complete;
          },
          () => AsyncLocalStorage.bind(admit),
        )
      : admit;
    void this.work
      .submit('admission', job)
      .catch(() => {
        status = 503;
        this.reject(socket, 503, 1);
      })
      .finally(() => {
        clearTimeout(timeout);
        finish?.(status === undefined ? 'interrupted' : 'complete', status);
        this.upgrades.delete(socket);
        if (!socket.destroyed && !socket.writableEnded) socket.resume();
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
      initial: setTimeout(() => ws.close(1008, 'subscription required'), 5_000),
    };
    this.peers.set(actor.generation, peer);
    this.armExpiry(peer);
    this.scheduleScan();
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(peer.initial);
      clearTimeout(peer.expires);
      this.peers.delete(actor.generation);
      if (!this.shuttingDown && this.releases.size < 24) {
        this.releases.set(actor.sid, actor);
        this.releaseClosed();
      }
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
        case 'sync.complete':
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
            if (cmd.type === 'sync.complete') {
              if (sub.awaitingSnapshot !== value) throw new Error();
              sub.awaitingSnapshot = undefined;
              sub.observed = value;
            } else {
              if (sub.needsBoundary || value > sub.observed) throw new Error();
              // A client can acknowledge a previously sent frame while a gap
              // boundary is already in flight. That ACK cannot move the
              // synchronization point or create a resume cursor.
              if (sub.awaitingSnapshot !== undefined || value < sub.ack) return;
            }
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
      needsBoundary: scope === 'account' && !resumed,
    };
    peer.subscriptions.set(sub.handle, sub);
    clearTimeout(peer.initial);
    this.delivery.send(peer, 'control', 'subscribed', {
      scope,
      stream: sub.handle,
      epoch: sub.epoch,
    });
    if (cursor && !resumed && scope === 'sync') this.resync(peer, sub);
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

  private scheduleScan() {
    if (this.shuttingDown || !this.peers.size || this.scanTimer) return;
    this.scanTimer = setTimeout(() => {
      void this.work
        .submit('maintenance', () => this.reconcile())
        .catch(() => {
          this.pollFailed();
          for (const peer of this.peers.values())
            peer.ws.close(1011, 'temporarily unavailable');
        })
        .finally(() => {
          this.scanTimer = undefined;
          this.scheduleScan();
        });
    }, this.wake.wait());
    this.scanTimer.unref();
  }

  private scheduleWorker(delay: number) {
    if (this.shuttingDown) return;
    this.workerTimer = setTimeout(() => {
      const fence = randomUUID();
      void this.work
        .submit('maintenance', () => this.store.claim(fence))
        .then(async (ids) => {
          if (this.shuttingDown) return;
          this.workerDelay = ids?.length
            ? 1_000
            : Math.min(30_000, Math.max(5_000, this.workerDelay * 2));
          if (ids?.length) {
            try {
              await this.work.submit('maintenance', () =>
                this.distribution.publish(fence, ids),
              );
            } catch {
              await this.work.submit('maintenance', () =>
                this.store.finish(fence, ids, false),
              );
              this.pollFailed();
              return;
            }
          }
          if (this.degraded && !this.shuttingDown) {
            this.degraded = false;
            this.logger?.lifecycle('realtime.poll.recovered');
          }
        })
        .catch(() => {
          this.workerDelay = Math.min(
            30_000,
            Math.max(5_000, this.workerDelay * 2),
          );
          this.pollFailed();
        })
        .finally(() => this.scheduleWorker(this.workerDelay));
    }, delay);
    this.workerTimer.unref();
  }

  private scheduleCleanup(delay = 60_000) {
    if (this.shuttingDown) return;
    this.cleanupTimer = setTimeout(() => {
      for (const [key, state] of this.cursors)
        if (state.until <= Date.now()) this.cursors.delete(key);
      void this.work
        .submit('maintenance', () => this.store.sweep())
        .catch(() => this.pollFailed())
        .finally(() => this.scheduleCleanup());
    }, delay);
    this.cleanupTimer.unref();
  }

  private releaseClosed() {
    if (this.shuttingDown || this.releasePending || !this.releases.size) return;
    this.releasePending = true;
    void this.work
      .submit('maintenance', async () => {
        const next = this.releases.entries().next().value;
        if (!next) return;
        const [sid, actor] = next;
        this.releases.delete(sid);
        await this.store.disconnect(actor);
      })
      .catch(() => this.pollFailed())
      .finally(() => {
        this.releasePending = false;
        this.releaseClosed();
      });
  }

  private pollFailed() {
    if (this.shuttingDown || this.degraded) return;
    this.degraded = true;
    this.logger?.lifecycle('realtime.poll.failed');
  }

  private async reconcile() {
    const selected = [...this.peers.values()]
      .filter((peer) => peer.ws.readyState === WebSocket.OPEN)
      .map((peer) => {
        const account = [...peer.subscriptions.values()].find(
          ({ scope }) => scope === 'account',
        );
        return {
          peer,
          account,
          observed: account?.observed,
          awaiting: account?.awaitingSnapshot,
        };
      });
    if (!selected.length) return;
    const states = await this.store.scan(
      selected.map(({ peer, account }) => ({
        ...peer.actor,
        discovery: [...peer.subscriptions.values()].some(
          ({ scope }) => scope === 'sync',
        ),
        after_revision:
          account &&
          !account.needsBoundary &&
          account.awaitingSnapshot === undefined
            ? account.observed.toString()
            : undefined,
      })),
    );
    if (this.shuttingDown) return;
    const grants = new Map(states.map((state) => [state.fence, state]));
    const now = Date.now();
    for (const { peer, account, observed, awaiting } of selected) {
      if (peer.ws.readyState !== WebSocket.OPEN) continue;
      const state = grants.get(peer.actor.generation);
      if (
        !state ||
        now >= Math.min(peer.deadline, peer.lease, Number(state.lease))
      ) {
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
        if (
          (mark && mark !== sub.hint) ||
          (sub.scope === 'sync' &&
            state.overflow &&
            state.overflow !== peer.overflow)
        )
          this.resync(peer, sub);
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
        if (
          sub === account &&
          sub.observed === observed &&
          sub.awaitingSnapshot === awaiting
        )
          this.deliverDurable(peer, sub, state);
      }
      peer.overflow = state.overflow ?? undefined;
    }
  }

  private beginSnapshot(peer: Peer, sub: Subscription, published: bigint) {
    sub.needsBoundary = false;
    sub.awaitingSnapshot = published;
    this.delivery.send(peer, 'control', 'resync.required', {
      stream: sub.handle,
      epoch: sub.epoch,
      revision: published.toString(),
    });
  }

  private deliverDurable(peer: Peer, sub: Subscription, state: Authorization) {
    if (sub.awaitingSnapshot !== undefined) return;
    const published = BigInt(state.published);
    if (
      sub.needsBoundary ||
      (state.events.length === 0 && published !== sub.observed)
    ) {
      this.beginSnapshot(peer, sub, published);
      return;
    }
    for (const frame of state.events) {
      if (peer.ws.readyState !== WebSocket.OPEN || Date.now() >= peer.lease)
        return;
      const next = BigInt(frame.revision);
      if (next <= sub.observed) continue;
      if (next !== sub.observed + 1n) {
        this.beginSnapshot(peer, sub, published);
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
    clearTimeout(this.scanTimer);
    clearTimeout(this.workerTimer);
    clearTimeout(this.cleanupTimer);
    const pending = this.work.stop();
    for (const socket of this.upgrades) socket.destroy();
    for (const peer of this.peers.values()) peer.ws.close(1001, 'draining');
    this.releases.clear();
    this.cursors.clear();
    this.temporary.clear();
    // Enforce transport shutdown even if the peer is unresponsive.
    // Pending SQL retains its existing driver and process deadlines.
    const terminate = setTimeout(() => {
      for (const socket of this.wss.clients) socket.terminate();
    }, 750);
    try {
      const [drained] = await Promise.all([
        drainMaintenance([pending], 1_000),
        new Promise<void>((resolve) => this.wss.close(() => resolve())),
      ]);
      if (!drained) this.logger?.lifecycle('realtime.shutdown.drain_timed_out');
    } finally {
      clearTimeout(terminate);
    }
  }
}
