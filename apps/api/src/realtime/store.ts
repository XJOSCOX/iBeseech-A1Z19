import type { DatabaseService } from '../database/database.service.js';

export type Scope = 'account' | 'sync';
export interface Actor {
  sid: string;
  aid: string;
  digest: string;
  generation: string;
}
export interface Hint {
  scope: Scope;
  epoch: string;
  revision: string;
}
export interface Authorization {
  fence: string;
  lease: bigint;
  hints: Hint[];
  overflow: string | null;
  published: string;
  events: (Omit<ReplayEvent, 'created_at'> & { created_at: string })[];
}
interface Admission {
  until?: number;
  lease?: number;
  retry?: number;
}
export interface ReplayEvent {
  event_id: string;
  revision: string;
  created_at: Date;
}
export interface DurableEvents {
  claim(fence: string): Promise<string[]>;
  finish(
    fence: string,
    ids: readonly string[],
    success: boolean,
  ): Promise<number>;
  replay(actor: Actor, scope: Scope, after: bigint): Promise<ReplayEvent[]>;
}
export interface RecipientProjection {
  scan(
    actors: readonly (Actor & {
      after_revision?: string;
      discovery?: boolean;
    })[],
  ): Promise<Authorization[]>;
}
export interface ConnectionOwnership {
  connect(actor: Actor, sharedDevelopment: boolean): Promise<Admission | null>;
  disconnect(actor: Actor): Promise<void>;
}
export interface Distribution {
  publish(fence: string, ids: readonly string[]): Promise<number>;
}
export interface WakeSignals {
  wait(): number;
}

type EventTransaction = Pick<DatabaseService['client'], '$queryRaw'>;

export interface InvalidationCoalescing {
  mark(
    transaction: EventTransaction,
    environment: string,
    account: string,
    scope: Scope,
  ): Promise<boolean>;
}

export class PostgresInvalidation implements InvalidationCoalescing {
  async mark(
    tx: EventTransaction,
    environment: string,
    account: string,
    scope: Scope,
  ) {
    const [row] = await tx.$queryRaw<{ marked: boolean }[]>`
      SELECT ibeseech.rt_mark_dirty(${environment},${account}::uuid,${scope}) marked
    `;
    return row?.marked === true;
  }
}

// The caller owns the domain transaction and must wait for its commit before
// acknowledging acceptance. The port deliberately accepts no event payload.
export async function admitDurable(
  tx: EventTransaction,
  environment: string,
  account: string,
  operation: string,
  revision: bigint,
) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT ibeseech.rt_admit(${environment},${account}::uuid,'account',${operation}::uuid,${revision}::bigint) id
  `;
  if (!row?.id) throw new Error('Real-time event was not admitted.');
  return row.id;
}

export class PollWake implements WakeSignals {
  wait() {
    return 1_000;
  }
}

export class RealtimeStore
  implements DurableEvents, RecipientProjection, ConnectionOwnership
{
  constructor(
    private readonly database: DatabaseService,
    private readonly environment: string,
  ) {}

  async connect(a: Actor, sharedDevelopment: boolean) {
    if (sharedDevelopment && this.environment !== 'development') return null;
    const client = this.database.client;
    const rows = sharedDevelopment
      ? await client.$queryRaw<{ result: Admission | null }[]>`
          SELECT ibeseech.rt_connect_shared_development(${a.sid}::uuid,${a.aid}::uuid,${a.digest},${a.generation}::uuid) result
        `
      : await client.$queryRaw<{ result: Admission | null }[]>`
          SELECT ibeseech.rt_connect(${a.sid}::uuid,${a.aid}::uuid,${a.digest},${this.environment},${a.generation}::uuid) result
        `;
    return rows[0]?.result ?? null;
  }

  async scan(
    actors: readonly (Actor & {
      after_revision?: string;
      discovery?: boolean;
    })[],
  ) {
    if (!actors.length) return [];
    return this.database.client.$queryRaw<Authorization[]>`
      SELECT * FROM ibeseech.rt_scan_live_discovery(${this.environment},${JSON.stringify(actors)}::jsonb)
    `;
  }

  async disconnect(a: Actor) {
    await this.database.client
      .$queryRaw`SELECT ibeseech.rt_disconnect(${a.sid}::uuid,${a.generation}::uuid)::text`;
  }

  async claim(fence: string) {
    const rows = await this.database.client.$queryRaw<{ id: string | null }[]>`
      SELECT id FROM ibeseech.rt_claim(${this.environment},${fence}::uuid) id
    `;
    return rows.flatMap(({ id }) => (id ? [id] : []));
  }

  async finish(fence: string, ids: readonly string[], success: boolean) {
    const [row] = await this.database.client.$queryRaw<{ count: number }[]>`
      SELECT ibeseech.rt_finish(${this.environment},${fence}::uuid,
        ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)),
        ${success}) count
    `;
    return row?.count ?? 0;
  }

  replay(a: Actor, scope: Scope, after: bigint) {
    return this.database.client.$queryRaw<ReplayEvent[]>`
      SELECT * FROM ibeseech.rt_replay(${this.environment},${a.sid}::uuid,${a.aid}::uuid,
        ${a.digest},${a.generation}::uuid,${scope},${after}::bigint)
    `;
  }

  async sweep() {
    await this.database.client
      .$queryRaw`SELECT ibeseech.rt_sweep_live_discovery(${this.environment})::text`;
  }
}

export class DatabaseDistribution implements Distribution {
  constructor(private readonly events: DurableEvents) {}

  publish(fence: string, ids: readonly string[]) {
    return this.events.finish(fence, ids, true);
  }
}
