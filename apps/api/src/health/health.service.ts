import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

const responseTimeoutMs = 1_000;
const resultTtlMs = 1_000;

@Injectable()
export class HealthService implements OnModuleDestroy {
  private stopping = false;
  private cache?: { ready: boolean; expiresAt: number };
  private pending?: Promise<boolean>;
  private finishPending?: (ready: boolean) => void;

  constructor(private readonly database: DatabaseService) {}

  async isReady(): Promise<boolean> {
    if (this.stopping) return false;
    if (this.cache && performance.now() < this.cache.expiresAt) {
      return this.cache.ready;
    }
    const ready = await (this.pending ?? this.startProbe());
    return ready && !this.stopping;
  }

  beginShutdown(): void {
    this.stopping = true;
    this.finishPending?.(false);
    this.cache = undefined;
  }

  onModuleDestroy(): void {
    this.beginShutdown();
  }

  private startProbe(): Promise<boolean> {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const timer = setTimeout(() => finish(false), responseTimeoutMs);
    const finish = (ready: boolean) => {
      if (!this.finishPending) return;
      this.finishPending = undefined;
      clearTimeout(timer);
      this.cache = { ready, expiresAt: performance.now() + resultTtlMs };
      resolve(ready);
    };
    this.pending = promise;
    this.finishPending = finish;
    void this.probe().then((ready) => {
      finish(ready);
      // Only query settlement frees the slot. The HTTP deadline does not cancel Prisma.
      this.pending = undefined;
    });
    return promise;
  }

  private async probe(): Promise<boolean> {
    try {
      const rows = await this.database.client.$queryRaw<{ ready: number }[]>`
        SELECT ${1}::integer AS ready
      `;
      return rows[0]?.ready === 1;
    } catch {
      return false;
    }
  }
}
