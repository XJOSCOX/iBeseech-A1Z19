import assert from 'node:assert/strict';
import { once } from 'node:events';
import process from 'node:process';
import test from 'node:test';
import { URL } from 'node:url';
import pg from 'pg';
import {
  classifyDatabaseFailure,
  openDatabaseClient,
} from '../dist/src/index.js';
import { poolOptions } from '../dist/src/configuration.js';
import { StaffGateway, staffToken } from '../dist/src/staff.js';
import {
  enforceRuntimeDeadlines,
  runtimeDeadlines,
} from '../dist/src/runtime-deadlines.js';

test('connection initializer rejects a mismatch or failed driver without exposing details', async () => {
  for (const query of [
    async () => ({
      rows: [{ name: 'statement_timeout', setting: '0', unit: 'ms' }],
    }),
    async () => {
      throw new Error('fixture-private-driver-value');
    },
  ]) {
    await assert.rejects(enforceRuntimeDeadlines({ query }), {
      message: 'Runtime database deadlines could not be verified.',
    });
  }
});

test('a longer Development pool deadline is set and verified for each connection', async () => {
  const deadlines = {
    ...runtimeDeadlines,
    statementMs: 4000,
    clientQueryMs: 4750,
  };
  const options = poolOptions(
    new URL('postgresql://127.0.0.1:5432/postgres'),
    deadlines,
  );
  assert.equal(options.query_timeout, 4750);
  const calls = [];
  await options.onConnect({
    async query(sql, values) {
      calls.push({ sql, values });
      return {
        rows: [
          { name: 'statement_timeout', setting: '4000', unit: 'ms' },
          { name: 'lock_timeout', setting: '250', unit: 'ms' },
          {
            name: 'idle_in_transaction_session_timeout',
            setting: '2000',
            unit: 'ms',
          },
        ],
      };
    },
  });
  assert.deepEqual(calls[0].values, ['4000', '250', '2000']);
  assert.match(calls[1].sql, /pg_settings/);
});

test('the signed staff gateway uses the configured connection and query deadlines', async (t) => {
  const query = t.mock.method(pg.Pool.prototype, 'query', async function (sql) {
    assert.match(sql, /ibeseech[.]staff_database_command/);
    assert.equal(this.options.query_timeout, 4750);
    assert.equal(this.options.max, 4);
    assert.equal(this.options.connectionTimeoutMillis, 2000);
    assert.equal(this.options.statement_timeout, undefined);
    let initialized;
    await this.options.onConnect({
      async query(_sql, values) {
        if (values) initialized = values;
        return {
          rows: [
            { name: 'statement_timeout', setting: '4000', unit: 'ms' },
            { name: 'lock_timeout', setting: '250', unit: 'ms' },
            {
              name: 'idle_in_transaction_session_timeout',
              setting: '2000',
              unit: 'ms',
            },
          ],
        };
      },
    });
    assert.deepEqual(initialized, ['4000', '250', '2000']);
    return { rows: [{ result: { ok: true } }] };
  });
  const gateway = new StaffGateway({
    databaseUrl: 'postgresql://127.0.0.1:5432/postgres',
    databaseRuntimeDeadlines: {
      ...runtimeDeadlines,
      statementMs: 4000,
      clientQueryMs: 4750,
    },
    key: staffToken(),
    tokenSeconds: 300,
    idleSeconds: 900,
    lifetimeSeconds: 28800,
  });
  t.after(() => gateway.close());
  assert.equal(
    (await gateway.admin(staffToken(), 'location.preview', {})).ok,
    true,
  );
  assert.equal(query.mock.callCount(), 1);
});

test('classifies database-side resource failures without reading exception text', () => {
  for (const [code, category] of [
    ['57014', 'timeout'],
    ['55P03', 'timeout'],
    ['25P03', 'unavailable'],
  ]) {
    assert.equal(
      classifyDatabaseFailure(
        Object.assign(new pg.DatabaseError('fixture-private', 0, 'error'), {
          code,
        }),
      ),
      category,
    );
  }
});

const port = process.env.IBESEECH_LOCAL_PG_FIXTURE_PORT;
const fixture = {
  skip:
    port === undefined
      ? 'disposable local PostgreSQL fixture is not running'
      : false,
};
function fixtureUrl() {
  assert.match(port, /^\d{1,5}$/);
  const url = new URL(`postgresql://127.0.0.1:${port}/postgres`);
  url.username = 'ibeseech_runtime';
  url.password = 'isolated_test_only';
  return url;
}

async function settings(client) {
  const result =
    await client.query(`SELECT pg_backend_pid() AS pid, current_user AS role,
    current_setting('search_path') AS search_path,
    has_schema_privilege(current_user, 'ibeseech', 'USAGE') AS usage,
    has_schema_privilege(current_user, 'ibeseech', 'CREATE') AS create_allowed,
    (SELECT setting::int FROM pg_settings WHERE name = 'statement_timeout') AS statement,
    (SELECT setting::int FROM pg_settings WHERE name = 'lock_timeout') AS lock,
    (SELECT setting::int FROM pg_settings WHERE name = 'idle_in_transaction_session_timeout') AS idle`);
  const { pid, ...observed } = result.rows[0];
  assert.deepEqual(observed, {
    role: 'ibeseech_runtime',
    search_path: 'pg_catalog, ibeseech, pg_temp',
    usage: true,
    create_allowed: false,
    statement: runtimeDeadlines.statementMs,
    lock: runtimeDeadlines.lockMs,
    idle: runtimeDeadlines.idleTransactionMs,
  });
  return pid;
}

test(
  'real PostgreSQL initializes both pool sessions, times out lock wait and recovers a replacement',
  fixture,
  async (t) => {
    const pool = new pg.Pool(poolOptions(fixtureUrl()));
    t.after(() => pool.end());
    const holder = await pool.connect();
    let contender;
    let removed = false;
    try {
      contender = await pool.connect();
      const firstPid = await settings(holder);
      const secondPid = await settings(contender);
      assert.notEqual(firstPid, secondPid);
      await holder.query('BEGIN');
      await holder.query("SET LOCAL statement_timeout = '700ms'");
      assert.equal(
        (await holder.query('SHOW statement_timeout')).rows[0]
          .statement_timeout,
        '700ms',
      );
      assert.equal(
        (await contender.query('SHOW statement_timeout')).rows[0]
          .statement_timeout,
        '750ms',
      );
      await holder.query('SELECT pg_advisory_xact_lock(812345678)');
      await contender.query('BEGIN');
      await assert.rejects(
        contender.query('SELECT pg_advisory_xact_lock(812345678)'),
        { code: '55P03' },
      );
      await assert.rejects(contender.query('SELECT 1'), { code: '25P02' });
      await contender.query('ROLLBACK');
      assert.equal(
        (await contender.query('SELECT 1 AS value')).rows[0].value,
        1,
      );
      await holder.query('ROLLBACK');
      assert.equal(
        (await holder.query('SHOW statement_timeout')).rows[0]
          .statement_timeout,
        '750ms',
      );

      const disconnected = once(contender, 'error', {
        signal: globalThis.AbortSignal.timeout(5_000),
      });
      await contender.query('BEGIN');
      const [failure] = await disconnected;
      assert.equal(failure.code, '25P03');
      contender.release(true);
      removed = true;
      const replacement = await pool.connect();
      let queued;
      let replacementPid;
      try {
        replacementPid = await settings(replacement);
        assert.notEqual(replacementPid, secondPid);
        assert.equal(
          (await replacement.query('SELECT 1 AS value')).rows[0].value,
          1,
        );
        queued = pool.query('SELECT pg_backend_pid() AS pid');
        void queued.catch(() => {});
        assert.equal(pool.totalCount, 2);
        assert.equal(pool.waitingCount, 1);
      } finally {
        replacement.release();
      }
      assert.equal((await queued).rows[0].pid, replacementPid);
      assert.equal(pool.waitingCount, 0);
    } finally {
      holder.release();
      if (contender && !removed) contender.release(true);
    }
  },
);

test(
  'real Prisma runtime receives server statement cancellation, rolls back and queries again',
  fixture,
  async (t) => {
    const connection = await openDatabaseClient({
      APP_NAME: 'iBeseech',
      APP_ENV: 'local',
      PORT: '3000',
      DATABASE_URL: fixtureUrl().href,
    });
    t.after(() => connection.close());
    const { client } = connection;
    await assert.rejects(
      client.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 AS value FROM pg_catalog.pg_sleep(1.2)`;
      }),
      (error) => {
        assert.equal(error.code, 'P2010');
        assert.equal(
          error.meta?.driverAdapterError?.cause?.originalCode,
          '57014',
        );
        assert.equal(classifyDatabaseFailure(error), 'timeout');
        return true;
      },
    );
    const result =
      await client.$queryRaw`SELECT 1 AS value, current_setting('statement_timeout') AS budget`;
    assert.deepEqual(result, [{ value: 1, budget: '750ms' }]);
  },
);

test(
  'real PostgreSQL permits bounded Development statements beyond the default',
  fixture,
  async (t) => {
    const pool = new pg.Pool(
      poolOptions(fixtureUrl(), {
        ...runtimeDeadlines,
        statementMs: 4000,
        clientQueryMs: 4750,
      }),
    );
    t.after(() => pool.end());
    const result =
      await pool.query(`SELECT current_setting('statement_timeout') AS statement,
    current_setting('lock_timeout') AS lock,
    current_setting('idle_in_transaction_session_timeout') AS idle
    FROM pg_catalog.pg_sleep(0.85)`);
    assert.deepEqual(result.rows, [
      { statement: '4s', lock: '250ms', idle: '2s' },
    ]);
  },
);
