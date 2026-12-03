import type { ClientBase } from 'pg';
import {
  databaseRuntimeDefaults,
  type DatabaseRuntimeDeadlines,
} from '@ibeseech/configuration/server';

export const runtimeDeadlines = databaseRuntimeDefaults;

export async function enforceRuntimeDeadlines(
  client: ClientBase,
  deadlines: DatabaseRuntimeDeadlines = runtimeDeadlines,
): Promise<void> {
  const { statementMs, lockMs, idleTransactionMs } = deadlines;
  try {
    // These settings live on a physical runtime session. The session/direct
    // endpoint and pg Pool onConnect wait for verification before checkout.
    await client.query(
      `SELECT pg_catalog.set_config('statement_timeout', $1, false),
              pg_catalog.set_config('lock_timeout', $2, false),
              pg_catalog.set_config('idle_in_transaction_session_timeout', $3, false)`,
      [String(statementMs), String(lockMs), String(idleTransactionMs)],
    );
    const result = await client.query<{
      name: string;
      setting: string;
      unit: string;
    }>(
      `SELECT name, setting, unit FROM pg_catalog.pg_settings
         WHERE name IN ('statement_timeout', 'lock_timeout',
                        'idle_in_transaction_session_timeout')`,
    );
    const effective = new Map(
      result.rows.map(({ name, setting, unit }) => [
        name,
        unit === 'ms' ? Number(setting) : undefined,
      ]),
    );
    if (
      effective.get('statement_timeout') === statementMs &&
      effective.get('lock_timeout') === lockMs &&
      effective.get('idle_in_transaction_session_timeout') === idleTransactionMs
    )
      return;
  } catch {
    // Driver messages may carry connection details. The pool discards this client.
  }
  throw new Error('Runtime database deadlines could not be verified.');
}
