import assert from 'node:assert/strict';
import { execFileSync, fork } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { poolOptions } from '../../../database/dist/src/configuration.js';
import {
  StaffGateway,
  staffDatabaseSigningKey,
  staffToken,
} from '../../../database/dist/src/staff.js';

const limits = {
  statementMs: 4000,
  clientQueryMs: 4750,
  lockMs: 250,
  idleTransactionMs: 2000,
};
const counters = 'ibeseech.auth_credential_attempt_windows';
const fingerprint = `SELECT md5(jsonb_build_array(
  (SELECT jsonb_agg(a ORDER BY a.id) FROM ibeseech.accounts a),
  (SELECT jsonb_agg(s ORDER BY s.id) FROM ibeseech.account_sessions s),
  (SELECT jsonb_agg(p ORDER BY p.id) FROM ibeseech.member_profiles p),
  (SELECT jsonb_agg(r) FROM ibeseech.admission_policy r))::text);`;

export async function verifyRuntimeArchitecture({
  folder,
  port,
  psql,
  owner,
  addMembers,
  candidatePath,
}) {
  owner(addMembers(1, 4));
  const protectedBefore = owner(fingerprint);
  const bytes = readFileSync(candidatePath);
  const password = randomBytes(24).toString('hex');
  psql(`
    ALTER ROLE ibeseech_runtime LOGIN CONNECTION LIMIT 4 PASSWORD '${password}';
    ALTER ROLE ibeseech_staff_runtime LOGIN CONNECTION LIMIT 4 PASSWORD '${password}';
  `);
  const url = (user) =>
    new URL(`postgresql://${user}:${password}@127.0.0.1:${port}/audit_schema`);
  const key = randomBytes(32).toString('hex');
  const rotatedKey = randomBytes(32).toString('hex');
  const bindingRoot = randomBytes(32).toString('hex');
  const reviewedSql = execFileSync(
    'git',
    [
      'show',
      '8dd40ba5a2d644fec1de24c66f836f96591974eb:database/migrations/20261204000500_credential_attempt_budgets/migration.sql',
    ],
    { encoding: 'utf8' },
  );
  psql('CREATE DATABASE audit_reviewed59 TEMPLATE audit_schema;');
  psql(
    'SET ROLE ibeseech_migrator;\n' + reviewedSql,
    'postgres',
    'audit_reviewed59',
  );
  const clients = new Set();
  const open = async (mode, active = key, root = bindingRoot) => {
    const target = url('ibeseech_runtime');
    if (mode === 'reviewed-digest') target.pathname = '/audit_reviewed59';
    const child = fork(
      resolve('apps/api/tests/fixtures/credential-budget-process.mjs'),
      [mode],
      {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: {
          ...process.env,
          IBESEECH_AUDIT_RUNTIME_URL: target.href,
          IBESEECH_AUDIT_BLINDING_KEY: active,
          IBESEECH_AUDIT_BINDING_ROOT: root,
        },
      },
    );
    clients.add(child);
    let receive = once(child, 'message', {
      signal: AbortSignal.timeout(10000),
    });
    assert.equal((await receive)[0].ready, true);
    return {
      async call(operation = 'password', email = 'member@example.invalid') {
        receive = once(child, 'message', {
          signal: AbortSignal.timeout(10000),
        });
        child.send({ id: 1, operation, email });
        const [{ result, retry, providerCalls }] = await receive;
        if (result === 'RATE_LIMIT_EXCEEDED') assert(retry >= 1 && retry <= 60);
        assert.equal(providerCalls, result === 'ok' ? 1 : 0);
        return result;
      },
      async close() {
        const exit = once(child, 'exit', {
          signal: AbortSignal.timeout(10000),
        });
        child.send({ operation: 'close' });
        assert.equal((await exit)[0], 0);
        clients.delete(child);
      },
    };
  };
  const fill = async (first, second, size, operation) => {
    const values = [];
    for (let n = 0; n < size; n++) {
      values.push(await (n % 2 ? second : first).call(operation));
    }
    return values;
  };
  const evidence = {};
  try {
    const legacy1 = await open('reviewed');
    const legacy2 = await open('reviewed');
    evidence.reviewed = await fill(legacy1, legacy2, 6, 'password');
    assert.deepEqual(evidence.reviewed, Array(6).fill('ok'));
    evidence.reviewedRegistration = await fill(legacy1, legacy2, 3, 'register');
    assert.deepEqual(evidence.reviewedRegistration, ['ok', 'ok', 'ok']);
    await legacy1.close();
    const legacyRestart = await open('reviewed');
    evidence.reviewedAfterRestart = await legacyRestart.call();
    assert.equal(evidence.reviewedAfterRestart, 'ok');
    await Promise.all([legacy2.close(), legacyRestart.close()]);

    const priorKey = await open('reviewed-digest');
    const differentKey = await open('reviewed-digest', rotatedKey);
    for (let i = 0; i < 5; i++) assert.equal(await priorKey.call(), 'ok');
    evidence.reviewedRotationExtraAttempt = await differentKey.call();
    assert.equal(evidence.reviewedRotationExtraAttempt, 'ok');
    await Promise.all([priorKey.close(), differentKey.close()]);
    const reviewedDatabase = (statement) =>
      psql(
        'SET ROLE ibeseech_migrator;\n' + statement,
        'postgres',
        'audit_reviewed59',
      );
    reviewedDatabase(
      `UPDATE ${counters} SET reset_at=clock_timestamp()-interval '10 minutes';`,
    );
    evidence.reviewedIdleExpired = Number(
      reviewedDatabase(
        `SELECT count(*) FROM ${counters} WHERE reset_at<=clock_timestamp();`,
      ),
    );
    assert.equal(evidence.reviewedIdleExpired, 2);

    const first = await open('protected');
    const second = await open('protected', rotatedKey);
    assert.equal(await first.call(), 'SERVICE_UNAVAILABLE');
    assert.throws(
      () => psql(bytes.toString(), 'postgres', 'audit_schema'),
      /dedicated migrator/,
    );
    owner(bytes.toString());
    assert.equal(owner(fingerprint), protectedBefore);
    evidence.password = await fill(first, second, 4, 'password');
    assert.deepEqual(evidence.password, Array(4).fill('ok'));
    evidence.passwordFinalPair = (
      await Promise.all([first.call(), second.call()])
    ).sort();
    assert.deepEqual(evidence.passwordFinalPair, ['RATE_LIMIT_EXCEEDED', 'ok']);
    assert.equal(await first.call('register'), 'ok');
    evidence.registrationFinalPair = (
      await Promise.all([first.call('register'), second.call('register')])
    ).sort();
    assert.deepEqual(evidence.registrationFinalPair, [
      'RATE_LIMIT_EXCEEDED',
      'ok',
    ]);
    await first.close();
    const restarted = await open('protected');
    const wrongRoot = await open(
      'protected',
      rotatedKey,
      randomBytes(32).toString('hex'),
    );
    assert.equal(await wrongRoot.call(), 'SERVICE_UNAVAILABLE');
    await wrongRoot.close();
    evidence.sessionKeyRotation = {
      mixedKeysShareFinalAttempt: true,
      oldSessionKeyAfterRollback: true,
      differentBindingRootDenied: true,
    };
    assert.equal(
      await restarted.call('password', 'MEMBER@EXAMPLE.INVALID'),
      'RATE_LIMIT_EXCEEDED',
    );
    assert.equal(await restarted.call('register'), 'RATE_LIMIT_EXCEEDED');
    assert.equal(
      await restarted.call('password', 'other@example.invalid'),
      'ok',
    );
    owner(
      `UPDATE ${counters} SET reset_at=clock_timestamp()-interval '1 second' WHERE operation='password';`,
    );
    assert.equal(await restarted.call(), 'ok');
    await Promise.all([second.close(), restarted.close()]);
  } finally {
    for (const child of clients) if (child.exitCode === null) child.kill();
  }

  const db = (sql) => psql(sql, 'postgres', 'audit_schema');
  const rootTable = 'ibeseech.auth_credential_attempt_roots';
  const commitment = owner(
    `SELECT commitment FROM ${rootTable} WHERE environment='local';`,
  );
  assert.match(commitment, /^[a-f0-9]{64}$/);
  const argument = (env, digest, root = commitment) =>
    `'${env}','password','${digest}','${root}'`;
  const claim = (...args) =>
    `SELECT ibeseech.auth_claim_credential_attempt(${argument(...args)});`;
  const protectedClaim = claim('local', '1'.repeat(64));
  assert.throws(
    () =>
      db(
        `SET ROLE ibeseech_runtime; SELECT ibeseech.auth_claim_credential_attempt('local','password',repeat('1',64));`,
      ),
    /does not exist/,
  );
  for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
    for (const table of [counters, rootTable])
      assert.throws(
        () => db(`SET ROLE ${role}; SELECT * FROM ${table};`),
        /permission denied/,
      );
    assert.throws(
      () =>
        db(
          `SET ROLE ${role}; SELECT ibeseech.auth_rebind_credential_attempt_root('local',NULL,NULL);`,
        ),
      /permission denied/,
    );
  }
  assert.throws(
    () => db('SET ROLE ibeseech_staff_runtime; ' + protectedClaim),
    /permission denied/,
  );
  assert.equal(
    db(
      `SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='${counters}'::regclass;`,
    ),
    't',
  );
  assert.equal(
    db('SET ROLE ibeseech_runtime; BEGIN; ' + protectedClaim + ' ROLLBACK;'),
    '0',
  );
  assert.equal(
    owner(
      `SELECT count(*) FROM ${counters} WHERE subject_digest=repeat('1',64);`,
    ),
    '0',
  );
  for (const args of [
    "'production','password',repeat('1',64)",
    "'local','email',repeat('1',64)",
    "'local','password','raw@example.invalid'",
  ])
    assert.throws(
      () =>
        db(
          `SET ROLE ibeseech_runtime; SELECT ibeseech.auth_claim_credential_attempt(${args},'${commitment}');`,
        ),
      /Invalid credential budget scope/,
    );
  owner(`INSERT INTO ${counters}
    SELECT 'local','password',lpad(n::text,64,'0'),clock_timestamp()-interval '1 minute',1 FROM generate_series(10,49)n;`);
  const expired = `SELECT count(*) FROM ${counters} WHERE reset_at<=clock_timestamp();`;
  assert.equal(owner(expired), '40');
  assert.equal(db('SET ROLE ibeseech_runtime; ' + protectedClaim), '0');
  assert.equal(owner(expired), '24');
  assert.equal(
    db('SET ROLE ibeseech_runtime; ' + claim('development', '1'.repeat(64))),
    '0',
  );
  evidence.protected = {
    forcedRls: true,
    memberDirectDenied: true,
    staffDenied: true,
    rollback: true,
    expiryReset: true,
    boundedPrune: 16,
    isolation: true,
    restart: true,
  };

  const rebind = (expected, replacement) =>
    `SELECT ibeseech.auth_rebind_credential_attempt_root('local','${expected}','${replacement}');`;
  const replacement = '2'.repeat(64);
  assert.equal(owner(rebind(commitment, replacement)), 'f');
  owner(
    `UPDATE ${counters} SET reset_at=clock_timestamp()-interval '1 second' WHERE environment='local';`,
  );
  assert.equal(owner(rebind('3'.repeat(64), replacement)), 'f');
  assert.equal(owner(rebind(commitment, replacement)), 't');
  assert.equal(db('SET ROLE ibeseech_runtime; ' + protectedClaim), '');
  assert.equal(
    db(
      'SET ROLE ibeseech_runtime; ' +
        claim('local', '1'.repeat(64), replacement),
    ),
    '0',
  );
  assert.equal(owner(rebind(replacement, commitment)), 'f');
  evidence.bindingRootReplacement = {
    activeWindowDenied: true,
    staleCommitmentDenied: true,
    acceptsReplacementAfterExpiry: true,
    retiredRootDenied: true,
    pendingClaimBlocksReplacement: true,
  };

  const sweep = () =>
    JSON.parse(
      db(`SET ROLE ibeseech_runtime;
    SELECT row_to_json(s) FROM ibeseech.auth_credential_attempt_sweep() s;`),
    );
  assert.throws(
    () =>
      db(
        'SET ROLE ibeseech_staff_runtime; SELECT * FROM ibeseech.auth_credential_attempt_sweep();',
      ),
    /permission denied/,
  );
  // Drain old seed rows, then introduce a known idle backlog alongside live windows.
  sweep();
  const seedExpired = (count, seed) =>
    owner(`INSERT INTO ${counters}
    SELECT 'local','password',lpad(n::text,64,'f'),clock_timestamp()-interval '10 minutes',1
    FROM generate_series(${seed},${seed + count - 1})n;`);
  seedExpired(300, 1000);
  const idle = [sweep(), sweep(), sweep()];
  assert.deepEqual(
    idle.map((x) => x.deleted_rows),
    [128, 128, 44],
  );
  assert.deepEqual(
    idle.map((x) => x.batch_saturated),
    [true, true, false],
  );
  assert(idle[0].oldest_eligible_age_seconds >= 600);
  assert.equal(idle[2].oldest_eligible_age_seconds, null);
  assert.equal(
    owner(`SELECT count(*) FROM ${counters} WHERE reset_at>clock_timestamp();`),
    '2',
  );
  const backlog = [];
  for (let wave = 0; wave < 3; wave++) {
    seedExpired(40, 2000 + 40 * wave);
    for (let offset = 0; offset < 3; offset++) {
      const digest = String(3010 + 3 * wave + offset).padStart(64, '0');
      assert.equal(
        db('SET ROLE ibeseech_runtime; ' + claim('local', digest, replacement)),
        '0',
      );
    }
    backlog.push(Number(owner(expired)));
  }
  assert.deepEqual(backlog, [0, 0, 0]);
  const heldCounter = '4'.repeat(64);
  owner(
    `INSERT INTO ${counters} VALUES ('local','password','${heldCounter}',clock_timestamp()-interval '1 minute',5);`,
  );
  const connection = new pg.Client({
    connectionString: url('ibeseech_runtime').href,
  });
  await connection.connect();
  try {
    await connection.query('BEGIN');
    await connection.query(claim('local', heldCounter, replacement));
    assert.equal(sweep().deleted_rows, 0);
    assert.throws(
      () =>
        owner("SET lock_timeout='250ms'; " + rebind(replacement, commitment)),
      /lock timeout/,
    );
    await connection.query('COMMIT');
    assert.equal(
      owner(
        `SELECT attempts FROM ${counters} WHERE subject_digest='${heldCounter}';`,
      ),
      '1',
    );
    await connection.query('BEGIN');
    await connection.query(
      'SELECT * FROM ibeseech.auth_credential_attempt_sweep();',
    );
    assert.equal(sweep().outcome, 'busy');
    await connection.query('ROLLBACK');
    assert.equal(sweep().outcome, 'ok');
  } finally {
    await connection.end();
  }
  // Put the sweep first this time. The new claim must wait for its deletion
  // and then create exactly one window once the old expiry is committed.
  const sweptCounter = '5'.repeat(64);
  owner(
    `INSERT INTO ${counters} VALUES ('local','password','${sweptCounter}',clock_timestamp()-interval '1 minute',5);`,
  );
  const sweepFirst = new pg.Client({
    connectionString: url('ibeseech_runtime').href,
  });
  const claimSecond = new pg.Client({
    connectionString: url('ibeseech_runtime').href,
  });
  await Promise.all([sweepFirst.connect(), claimSecond.connect()]);
  try {
    await sweepFirst.query('BEGIN');
    const removed = await sweepFirst.query(
      'SELECT deleted_rows FROM ibeseech.auth_credential_attempt_sweep();',
    );
    assert.equal(removed.rows[0].deleted_rows, 1);
    const pid = (await claimSecond.query('SELECT pg_backend_pid() AS pid'))
      .rows[0].pid;
    const pending = claimSecond.query(
      claim('local', sweptCounter, replacement),
    );
    try {
      let seesLock = false;
      for (let n = 0; n < 15; n++) {
        const { rows } = await sweepFirst.query(
          "SELECT wait_event_type='Lock' AS waiting FROM pg_stat_activity WHERE pid=$1",
          [pid],
        );
        if (rows[0].waiting) {
          seesLock = true;
          break;
        }
        await delay(15);
      }
      assert.equal(seesLock, true);
      await sweepFirst.query('COMMIT');
      assert.equal((await pending).rows[0].auth_claim_credential_attempt, 0);
    } finally {
      await sweepFirst.query('ROLLBACK');
      await pending.catch(() => undefined);
    }
    assert.equal(
      owner(
        `SELECT attempts FROM ${counters} WHERE subject_digest='${sweptCounter}';`,
      ),
      '1',
    );
  } finally {
    await Promise.all([sweepFirst.end(), claimSecond.end()]);
  }
  evidence.retention = {
    idleBatchDeletes: idle.map((x) => x.deleted_rows),
    sustainedTrafficBacklog: backlog,
    protectedLiveWindows: 2,
    concurrentResetSurvived: true,
    sweepThenClaimSerialized: true,
    redundantSweeperExcluded: true,
  };

  const staffKey = staffToken();
  owner(`INSERT INTO ibeseech.staff_database_keys(environment,signing_key)
    VALUES ('local',decode('${staffDatabaseSigningKey(staffKey).toString('hex')}','hex'));`);
  const makeGateway = () =>
    new StaffGateway({
      databaseUrl: url('ibeseech_staff_runtime').href,
      databaseRuntimeDeadlines: limits,
      key: staffKey,
      tokenSeconds: 300,
      idleSeconds: 900,
      lifetimeSeconds: 28800,
    });
  const staffInstances = [makeGateway(), makeGateway()];
  const staffAttempts = `SELECT attempts FROM ibeseech.staff_rate_windows
    WHERE environment='local' AND bucket LIKE 'login:%';`;
  try {
    for (let i = 0; i < 7; i++) {
      const result = await staffInstances[i % 2].password(
        'operator@example.invalid',
        'synthetic-incorrect',
        staffToken(),
      );
      assert.equal(result.ok, false);
    }
    assert.equal(owner(staffAttempts), '7');
    await staffInstances[0].close();
    staffInstances.push(makeGateway());
    assert.equal(
      (
        await staffInstances
          .at(-1)
          .password(
            'operator@example.invalid',
            'synthetic-incorrect',
            staffToken(),
          )
      ).ok,
      false,
    );
    assert.equal(owner(staffAttempts), '7');
    evidence.signedStaff = {
      gatewayInstances: 2,
      budgetAttemptsAtCeiling: 7,
      restartPreservedBudget: true,
    };
  } finally {
    await Promise.all(staffInstances.map((service) => service.close()));
  }

  const member = new pg.Pool(poolOptions(url('ibeseech_runtime'), limits));
  const other = new pg.Pool(poolOptions(url('ibeseech_runtime'), limits));
  const gateway = makeGateway();
  const staff = gateway.pool;
  const held = [];
  try {
    held.push(
      ...(await Promise.all([
        member.connect(),
        member.connect(),
        other.connect(),
        other.connect(),
        staff.connect(),
        staff.connect(),
        staff.connect(),
        staff.connect(),
      ])),
    );
    const sessions = await Promise.all(
      held.map((c) =>
        c.query(`SELECT current_user AS role, pg_backend_pid() AS pid,
      current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock,
      current_setting('idle_in_transaction_session_timeout') AS idle`),
      ),
    );
    const rows = sessions.map(({ rows }) => rows[0]);
    assert.equal(new Set(rows.map(({ pid }) => pid)).size, 8);
    assert(
      rows.every(
        ({ statement, lock, idle }) =>
          statement === '4s' && lock === '250ms' && idle === '2s',
      ),
    );
    const runtimeCount = rows.filter(
      ({ role }) => role === 'ibeseech_runtime',
    ).length;
    assert.equal(runtimeCount, 4);
    assert.equal(rows.length - runtimeCount, 4);
    // A third member pool has spare client slots but meets the same DB role ceiling.
    const additional = new pg.Pool(
      poolOptions(url('ibeseech_runtime'), limits),
    );
    try {
      await assert.rejects(additional.query('SELECT 1'), { code: '53300' });
    } finally {
      await additional.end();
    }
    const elapsed = async (pool) => {
      const start = performance.now();
      await assert.rejects(pool.query('SELECT 1'), /timeout/);
      return Math.round(performance.now() - start);
    };
    const [memberQueueMs, staffQueueMs] = await Promise.all([
      elapsed(member),
      elapsed(staff),
    ]);
    assert(memberQueueMs >= 4900 && memberQueueMs < 6500);
    assert(staffQueueMs >= 1900 && staffQueueMs < 3500);
    held.shift().release();
    held.pop().release();
    assert.equal((await member.query('SELECT 1 AS result')).rows[0].result, 1);
    assert.equal((await staff.query('SELECT 1 AS result')).rows[0].result, 1);
    evidence.pools = {
      memberConnections: 4,
      memberInstances: 2,
      staffConnections: 4,
      statementMs: 4000,
      clientQueryMs: 4750,
      lockMs: 250,
      transactionIdleMs: 2000,
      memberQueueMs,
      staffQueueMs,
      connectionCeilingDenial: true,
      recovery: true,
    };
  } finally {
    for (const c of held) c.release();
    const closing = gateway.close();
    assert.equal(gateway.close(), closing);
    await Promise.all([member.end(), other.end(), closing]);
  }
  assert.equal(owner(fingerprint), protectedBefore);
  evidence.migrationSha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(
    resolve(folder, 'runtime-architecture.json'),
    JSON.stringify(evidence, null, 2) + '\n',
  );
}
