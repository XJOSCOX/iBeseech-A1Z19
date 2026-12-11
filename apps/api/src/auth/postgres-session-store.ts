import type { DatabaseConnection } from '@ibeseech/database';
import type { AuthAuditEvent } from './member-session-service.js';
import type {
  SessionAccessObservation,
  SessionRecord,
  SessionStore,
  SessionTransaction,
} from './session-store.js';

export class PostgresSessionStore implements SessionStore {
  constructor(private readonly client: DatabaseConnection['client']) {}

  transaction<T>(work: (tx: SessionTransaction) => Promise<T>): Promise<T> {
    return this.client.$transaction(
      async (tx) => {
        const read = async (owner: string | null, id: string | null) => {
          const rows = await tx.$queryRaw<{ record: SessionRecord }[]>`
          SELECT record FROM ibeseech.read_sessions(${owner}::uuid, ${id}::uuid) AS record
        `;
          return rows.map(({ record }) => record);
        };
        const save = async (record: SessionRecord, insert: boolean) => {
          await tx.$queryRaw`SELECT ibeseech.save_session(${JSON.stringify(record)}::jsonb, ${insert})::text`;
        };
        return work({
          find: async (id) => (await read(null, id))[0],
          forAccount: (accountId) => read(accountId, null),
          insert: (record) => save(record, true),
          update: (record) => save(record, false),
        });
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  observeAccess(
    id: string,
    environment: SessionRecord['principal']['environment'],
    digests: string[],
  ): Promise<SessionAccessObservation | undefined> {
    return this.client.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<SessionAccessObservation[]>`
          SELECT account_id AS "accountId", matched_digest AS "accessDigest", outcome
          FROM ibeseech.observe_session_access(${id}::uuid, ${environment}::text, ${digests}::text[])
        `;
        return rows[0];
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  async audit(events: readonly AuthAuditEvent[]): Promise<void> {
    await this.client.$executeRaw`
      INSERT INTO ibeseech.auth_security_events (reference, reason)
      SELECT reference, reason FROM jsonb_to_recordset(${JSON.stringify(events)}::jsonb)
        AS event(reference uuid, reason text)
    `;
  }
}
