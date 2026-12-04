import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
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
  const clients = new Set();
  const open = async (mode) => {
    const child = fork(
      resolve('apps/api/tests/fixtures/credential-budget-process.mjs'),
      [mode],
      {
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: {
          ...process.env,
          IBESEECH_AUDIT_RUNTIME_URL: url('ibeseech_runtime').href,
          IBESEECH_AUDIT_BLINDING_KEY: key,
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
        if (result === 'ok') assert.equal(providerCalls, 1);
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

    const first = await open('protected');
    const second = await open('protected');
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
  const protectedClaim = `SELECT ibeseech.auth_claim_credential_attempt('local','password',repeat('1',64));`;
  for (const role of ['ibeseech_runtime', 'ibeseech_staff_runtime']) {
    assert.throws(
      () => db(`SET ROLE ${role}; SELECT * FROM ${counters};`),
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
          `SET ROLE ibeseech_runtime; SELECT ibeseech.auth_claim_credential_attempt(${args});`,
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
    db(
      "SET ROLE ibeseech_runtime; SELECT ibeseech.auth_claim_credential_attempt('development','password',repeat('1',64));",
    ),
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
