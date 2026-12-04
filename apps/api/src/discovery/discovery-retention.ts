import { httpResourceDefaults } from '@ibeseech/configuration/server';
import type { DatabaseConnection } from '@ibeseech/database';
import type { BackendLogger } from '../common/logging/backend-logger.js';
import {
  discoveryRetentionCategories,
  type DiscoveryRetentionCategory,
} from '../common/logging/log-events.js';
import { drainMaintenance } from '../common/maintenance-drain.js';

export const DISCOVERY_RETENTION = Symbol('DISCOVERY_RETENTION');

interface SweepResult {
  outcome: 'ok' | 'busy';
  oldest_eligible_age_seconds: number | null;
  batch_saturated: boolean | null;
}

export class DiscoveryRetention {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly failed = new Set<DiscoveryRetentionCategory>();
  private readonly contended = new Map<DiscoveryRetentionCategory, number>();
  private running?: Promise<void>;
  private shutdown?: Promise<void>;
  private drainTimedOut = false;

  constructor(
    private readonly client: () => DatabaseConnection['client'],
    private readonly logger?: BackendLogger,
    private readonly drainMs = httpResourceDefaults.HTTP_HANDLER_TIMEOUT_MS,
  ) {
    this.timer = setInterval(() => {
      if (this.running || this.shutdown) return;
      this.running = this.sweep().finally(() => {
        this.running = undefined;
      });
    }, 60_000);
    this.timer.unref();
  }

  private async sweep() {
    for (const category of discoveryRetentionCategories) {
      if (this.shutdown) return;
      try {
        const [row] = await this.client().$queryRaw<SweepResult[]>`
          SELECT * FROM ibeseech.discovery_retention_sweep(${category}::text)
        `;
        if (this.drainTimedOut) return;
        if (row?.outcome === 'busy') {
          const consecutiveBusySweeps = (this.contended.get(category) ?? 0) + 1;
          this.contended.set(category, consecutiveBusySweeps);
          if (Number.isInteger(Math.log2(consecutiveBusySweeps))) {
            this.logger?.discoveryRetention(
              'discovery.retention.contended',
              category,
              { consecutiveBusySweeps },
            );
          }
          continue;
        }
        if (row?.outcome !== 'ok') throw new Error('Invalid retention outcome');
        this.contended.delete(category);
        if (this.failed.delete(category))
          this.logger?.discoveryRetention(
            'discovery.retention.recovered',
            category,
          );
        if (row.batch_saturated || row.oldest_eligible_age_seconds !== null)
          this.logger?.discoveryRetention(
            'discovery.retention.backlog',
            category,
            {
              ageSeconds: row.oldest_eligible_age_seconds,
              saturated: row.batch_saturated === true,
            },
          );
      } catch {
        if (this.drainTimedOut || this.failed.has(category)) continue;
        this.failed.add(category);
        this.logger?.discoveryRetention('discovery.retention.failed', category);
      }
    }
  }

  beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    return (this.shutdown ??= this.drain());
  }

  async waitForPendingMaintenance(): Promise<void> {
    await this.running;
  }

  private async drain() {
    if (!(await drainMaintenance([this.running], this.drainMs))) {
      this.drainTimedOut = true;
      this.logger?.lifecycle('discovery.retention.drain_timed_out');
    }
  }
}
