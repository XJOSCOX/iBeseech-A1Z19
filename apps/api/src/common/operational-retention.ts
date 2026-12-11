import { httpResourceDefaults } from '@ibeseech/configuration/server';
import type { DatabaseConnection } from '@ibeseech/database';
import type { BackendLogger } from './logging/backend-logger.js';
import {
  operationalRetentionCategories,
  type OperationalRetentionCategory,
} from './logging/log-events.js';
import { drainMaintenance } from './maintenance-drain.js';

export const OPERATIONAL_RETENTION = Symbol('OPERATIONAL_RETENTION');

interface SweepResult {
  outcome: 'ok' | 'busy';
  oldest_eligible_age_seconds: number | null;
  batch_saturated: boolean | null;
}

export class OperationalRetention {
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly failed = new Set<OperationalRetentionCategory>();
  private readonly contended = new Map<OperationalRetentionCategory, number>();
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
    for (const category of operationalRetentionCategories) {
      if (this.shutdown) return;
      try {
        const client = this.client();
        const [row] =
          category === 'credential_attempts'
            ? await client.$queryRaw<
                SweepResult[]
              >`SELECT * FROM ibeseech.auth_credential_attempt_sweep()`
            : category === 'discovery_startup'
              ? await client.$queryRaw<
                  SweepResult[]
                >`SELECT * FROM ibeseech.prune_discovery_startup_recovery()`
              : await client.$queryRaw<SweepResult[]>`
              SELECT * FROM ibeseech.discovery_retention_sweep(${category}::text)
            `;
        if (this.drainTimedOut) return;
        if (row?.outcome === 'busy') {
          const consecutiveBusySweeps = (this.contended.get(category) ?? 0) + 1;
          this.contended.set(category, consecutiveBusySweeps);
          if (Number.isInteger(Math.log2(consecutiveBusySweeps))) {
            this.logger?.operationalRetention('contended', category, {
              consecutiveBusySweeps,
            });
          }
          continue;
        }
        if (row?.outcome !== 'ok') throw new Error('Invalid retention outcome');
        this.contended.delete(category);
        if (this.failed.delete(category))
          this.logger?.operationalRetention('recovered', category);
        if (row.batch_saturated || row.oldest_eligible_age_seconds !== null)
          this.logger?.operationalRetention('backlog', category, {
            ageSeconds: row.oldest_eligible_age_seconds,
            saturated: row.batch_saturated === true,
          });
      } catch {
        if (this.drainTimedOut || this.failed.has(category)) continue;
        this.failed.add(category);
        this.logger?.operationalRetention('failed', category);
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
      this.logger?.lifecycle('operational.retention.drain_timed_out');
    }
  }
}
