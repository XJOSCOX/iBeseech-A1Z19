import { Buffer } from 'node:buffer';
import type { ServerResponse } from 'node:http';
import {
  diagnosticFailure,
  performanceCapture,
  type PerformanceStage,
} from '@ibeseech/database';
import type { BackendLogger } from './backend-logger.js';
import { isRequestId } from '../request-correlation.js';

const operationNames: Readonly<Record<string, string>> = Object.freeze({
  '/auth/password': 'password_sign_in',
  '/auth/session/restore': 'session_restore',
  '/auth/session/refresh': 'session_refresh',
  '/auth/startup/v1': 'startup_context',
  '/auth/member/location': 'location',
  '/auth/onboarding/location': 'location',
  '/auth/discovery/capabilities': 'capabilities',
  '/auth/discovery/query': 'discovery_query',
  '/auth/discovery/media': 'media_grant',
  '/auth/discovery/content/:leaseId': 'media_content',
  'websocket-admission': 'websocket_admission',
});

type StageSample = {
  stage: PerformanceStage;
  offsetMs: number;
  durationMs?: number;
  failure?: ReturnType<typeof diagnosticFailure>;
};

const burst = 12;
const maxSamples = 180;
const maxActive = 8;
const maxStages = 36;
const maxEventBytes = 4096;

export class BackendPerformanceCapture {
  private tokens = burst;
  private refilledAt = performance.now();
  private active = 0;
  private accepted = 0;
  private dropped = 0;
  private truncated = 0;
  private closed = false;
  private readonly timer: ReturnType<typeof setTimeout>;

  constructor(
    private readonly options: { expiresAt: number; androidBuild: string },
    private readonly runtime: {
      version: number;
      build: number;
      gitRevision?: string;
    },
    private readonly logger: BackendLogger,
  ) {
    this.timer = setTimeout(
      () => this.close(),
      Math.max(0, options.expiresAt - Date.now()),
    );
    this.timer.unref();
  }

  response<T>(
    route: string,
    requestId: string,
    androidBuild: string | string[] | undefined,
    reply: ServerResponse,
    handler: () => T,
  ): T {
    return this.run(
      route,
      requestId,
      androidBuild,
      (finish) => {
        reply.once('close', () =>
          finish(
            reply.writableFinished ? 'complete' : 'interrupted',
            reply.headersSent ? reply.statusCode : undefined,
          ),
        );
      },
      handler,
    );
  }

  run<T>(
    route: string,
    requestId: string,
    androidBuild: string | string[] | undefined,
    onCompletion: (
      finish: (outcome: 'complete' | 'interrupted', status?: number) => void,
    ) => void,
    handler: () => T,
  ): T {
    if (
      this.closed ||
      Date.now() >= this.options.expiresAt ||
      !Object.hasOwn(operationNames, route) ||
      !isRequestId(requestId)
    )
      return handler();
    const now = performance.now();
    this.tokens = Math.min(burst, this.tokens + (now - this.refilledAt) / 2000);
    this.refilledAt = now;
    if (
      this.tokens < 1 ||
      this.active >= maxActive ||
      this.accepted >= maxSamples
    ) {
      this.dropped++;
      return handler();
    }
    this.tokens--;
    this.active++;
    this.accepted++;
    const stages: StageSample[] = [];
    let finished = false;
    const finish = (outcome: 'complete' | 'interrupted', status?: number) => {
      if (finished) return;
      finished = true;
      this.active--;
      if (this.closed || Date.now() >= this.options.expiresAt) {
        this.dropped++;
        return;
      }
      const durationMs = Math.round(performance.now() - now);
      this.write('performance.request', {
        requestId,
        operation: operationNames[route],
        androidBuild:
          androidBuild === this.options.androidBuild
            ? this.options.androidBuild
            : 'unverified',
        outcome,
        ...(status !== undefined && { status }),
        durationMs,
        stages,
      });
    };
    onCompletion(finish);
    const ignored = () => undefined;
    return performanceCapture.run((stage, started) => {
      if (finished || this.closed || Date.now() >= this.options.expiresAt)
        return ignored;
      if (stages.length >= maxStages) {
        this.truncated++;
        return ignored;
      }
      const entry: StageSample = { stage, offsetMs: Math.round(started - now) };
      stages.push(entry);
      return (error) => {
        if (
          finished ||
          entry.durationMs !== undefined ||
          this.closed ||
          Date.now() >= this.options.expiresAt
        )
          return;
        entry.durationMs = Math.round(performance.now() - started);
        if (error != null) {
          try {
            entry.failure = diagnosticFailure(error);
          } catch {
            // Observing an opaque provider error must not change its handling.
            entry.failure = { category: 'unexpected' };
          }
        }
      };
    }, handler);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.write('performance.capture.finished', {
      accepted: this.accepted,
      dropped: this.dropped + this.active,
      truncatedStages: this.truncated,
    });
  }

  private write(
    event: 'performance.request' | 'performance.capture.finished',
    attributes: Record<string, unknown>,
  ) {
    const sample = {
      ...attributes,
      backendVersion: this.runtime.version,
      backendBuild: this.runtime.build,
      ...(this.runtime.gitRevision && {
        backendRevision: this.runtime.gitRevision,
      }),
    };
    if (Buffer.byteLength(JSON.stringify(sample)) <= maxEventBytes)
      this.logger.performance(event, sample);
    else this.dropped++;
  }
}
