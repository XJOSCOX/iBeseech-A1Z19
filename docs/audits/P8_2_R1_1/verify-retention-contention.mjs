import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const categories = [
  'query_budget',
  'exposure',
  'location_budget',
  'distance_disclosures',
  'page_snapshots',
  'media_leases',
];
const tables = [
  'discovery_query_budget',
  'discovery_exposure',
  'discovery_location_change_budget',
  'discovery_distance_disclosures',
  'discovery_page_snapshots',
  'discovery_media_leases',
];
const summarize = (samples) => {
  const ordered = samples.slice().sort((a, b) => a - b);
  const p = (n) => ordered[Math.max(0, Math.ceil(ordered.length * n) - 1)];
  return { samples, p50: p(0.5), p95: p(0.95), max: p(1) };
};

export async function verifyRetentionContention({
  folder,
  container,
  owner,
  psql,
  addMembers,
  candidatePath,
}) {
  owner(addMembers(1, 20));
  owner(`UPDATE ibeseech.onboarding_drafts d SET answers=answers||'{"sex":"man","datingPreference":"women"}'
    FROM ibeseech.member_profiles p JOIN ibeseech.provider_identities i ON i.account_id=p.account_id
    WHERE d.profile_id=p.id AND i.subject IN ('audit-2','audit-3','audit-4');`);
  const reviewedPath =
    'database/migrations/20261204000400_discovery_operational_retention/migration.sql';
  const reviewed = execFileSync(
    'git',
    ['show', 'a164548b3c02b57a9c5ae3a81053585076b95b50:' + reviewedPath],
    { encoding: 'utf8' },
  );
  const variants = [['reviewed', reviewed]];
  if (candidatePath)
    variants.push(['candidate', readFileSync(candidatePath, 'utf8')]);
  const report = {
    fixture: {
      accounts: 20,
      foregroundSessions: 4,
      maintenanceCycles: 6,
      seededRowsPerCategory: 160,
      arrivalRowsPerCycle: 20,
      bounds: { statementMs: 4000, lockMs: 250, idleTransactionMs: 2000 },
    },
    results: {},
  };

  for (const [variant, migration] of variants) {
    const database = 'retention_' + variant;
    psql('CREATE DATABASE ' + database + ' TEMPLATE audit_schema;');
    const admin = (sql) =>
      psql('SET ROLE ibeseech_migrator;\n' + sql, 'postgres', database);
    admin(migration);
    const accounts = JSON.parse(
      admin(`SELECT jsonb_agg(jsonb_build_object('account',account_id,'session',id,'digest',access_digest)
      ORDER BY provider_session_id) FROM ibeseech.account_sessions WHERE provider_session_id IN ('audit-1','audit-2','audit-3','audit-4');`),
    );
    const viewer = "'" + accounts[0].account + "'";
    const session = "'" + accounts[0].session + "'";
    const subject =
      "(SELECT account_id FROM ibeseech.provider_identities WHERE subject='audit-5')";
    const seed = (size, offset) =>
      admin(`
      INSERT INTO ibeseech.discovery_query_budget
        SELECT ${viewer},now()-interval '2 hours'-(n+${offset})*interval '1 second',1 FROM generate_series(1,${size}) n;
      INSERT INTO ibeseech.discovery_location_change_budget
        SELECT ${viewer},now()-interval '2 hours'-(n+${offset})*interval '1 second',1 FROM generate_series(1,${size}) n;
      INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
        SELECT ${viewer},${subject},now()-interval '8 days'-(n+${offset})*interval '1 second' FROM generate_series(1,${size}) n;
      INSERT INTO ibeseech.discovery_distance_disclosures
        SELECT ${viewer},${subject},now()-interval '8 days'-(n+${offset})*interval '1 second',25 FROM generate_series(1,${size}) n;
      INSERT INTO ibeseech.discovery_page_snapshots
        SELECT gen_random_uuid(),${viewer},${session},'[]',now()-interval '1 hour' FROM generate_series(1,${size}) n;
      INSERT INTO ibeseech.discovery_media_leases(environment,viewer_id,session_id,subject_id,media_id,attempt_id,expires_at)
        SELECT 'local',${viewer},${session},${subject},m.id,m.attempt_id,now()-interval '1 hour'
        FROM (SELECT m.id,m.attempt_id FROM ibeseech.profile_media m JOIN ibeseech.member_profiles p ON p.id=m.profile_id
          WHERE p.account_id=${subject} LIMIT 1) m CROSS JOIN generate_series(1,${size});
    `);
    seed(160, 0);
    const open = () => {
      const child = spawn('docker', [
        'exec',
        '-i',
        container,
        'psql',
        '-XqAt',
        '-U',
        'postgres',
        '-d',
        database,
        '-v',
        'ON_ERROR_STOP=0',
      ]);
      const state = { lines: [], errors: [], marker: 0 };
      const readline = createInterface({
        input: child.stdout,
        crlfDelay: Infinity,
      });
      const stderr = createInterface({
        input: child.stderr,
        crlfDelay: Infinity,
      });
      readline.on('line', (line) => state.lines.push(line));
      stderr.on('line', (line) => state.errors.push(line));
      return { child, readline, state };
    };
    const readers = accounts.map(open);
    const worker = open();
    const observer = open();
    const clients = [...readers, worker, observer];
    const command = async (client, sql) => {
      const mark = '--fixture-' + ++client.state.marker;
      const first = client.state.lines.length;
      const errorsAt = client.state.errors.length;
      const start = performance.now();
      client.child.stdin.write(sql + '\n\\echo ' + mark + '\n');
      const limit = globalThis.AbortSignal.timeout(10_000);
      while (!client.state.lines.includes(mark, first))
        await once(client.readline, 'line', { signal: limit });
      return {
        ms: performance.now() - start,
        output: client.state.lines.slice(
          first,
          client.state.lines.indexOf(mark, first),
        ),
        errors: client.state.errors.slice(errorsAt),
      };
    };
    const sqlFor = (i) => {
      const x = accounts[i];
      const filters = i % 2 === 0 ? '{}' : '{"age":[30,45]}';
      return `SELECT ibeseech.discovery_query('${x.account}','${x.session}','${x.digest}','local',
        '${filters}',NULL,NULL,10,NULL,NULL,NULL)->>'outcome';`;
    };
    const setup =
      "SET statement_timeout='4000ms'; SET lock_timeout='250ms'; SET idle_in_transaction_session_timeout='2000ms';";
    const main = {
      sweepMs: [],
      request: { discover: [], search: [] },
      outcomes: [],
      errors: [],
      sweeps: [],
      backlog: [],
      locks: [],
    };
    const backlog = async () => {
      // One statement for all six categories to keep the observation comparable.
      const stamp = await command(
        observer,
        'SELECT jsonb_build_array(' +
          tables
            .map(
              (name, i) =>
                `(SELECT count(*) FROM ibeseech.${name} WHERE ${['window_start', 'shown_at', 'window_start', 'epoch_start', 'expires_at', 'expires_at'][i]}
          <clock_timestamp()-interval '${['3605 seconds', '168 hours 5 seconds', '3605 seconds', '168 hours 5 seconds', '5 seconds', '5 seconds'][i]}')`,
            )
            .join(',') +
          ');',
      );
      main.backlog.push(JSON.parse(stamp.output[0]));
    };
    const one = async (i, begin = '') => {
      const result = await command(readers[i], begin + sqlFor(i));
      main.request[i % 2 === 0 ? 'discover' : 'search'].push(result.ms);
      main.outcomes.push(...result.output);
      main.errors.push(...result.errors);
      assert.deepEqual(result.output, ['ok']);
      return result;
    };
    try {
      await Promise.all(
        [...readers, worker].map((c) =>
          command(c, setup + ' SET ROLE ibeseech_runtime;'),
        ),
      );
      // Keep a reader continuously admitted between cycles by opening the next
      // transaction before releasing the previous one. Alternate real Discover
      // and filtered Search calls through distinct authenticated accounts.
      await backlog();
      await one(0, 'BEGIN; ');
      let holding = 0;
      for (let cycle = 0; cycle < 6; cycle++) {
        if (cycle) seed(20, cycle * 30);
        const next = (holding + 1) % 4;
        await one(next, 'BEGIN; ');
        await command(readers[holding], 'COMMIT;');
        holding = next;
        const batch = categories
          .map(
            (c) =>
              `SELECT '${c}',row_to_json(s) FROM ibeseech.discovery_retention_sweep('${c}') s;`,
          )
          .join('\n');
        const free = [0, 1, 2, 3].filter((i) => i !== holding);
        const lockQuery = `SELECT jsonb_build_object('common',count(*) FILTER(WHERE classid=61924 AND objid=4 AND objsubid=2),
          'workers',count(*) FILTER(WHERE classid=19268 AND objsubid=2),
          'waiters',count(*) FILTER(WHERE NOT granted),'readPins',count(*) FILTER(WHERE objsubid=2 AND classid=19267))
          FROM pg_catalog.pg_locks WHERE locktype='advisory' AND objsubid=2 AND classid IN (61924,19267,19268);`;
        const [sweeps, locks] = await Promise.all([
          command(worker, batch),
          command(observer, lockQuery),
          ...free.map((i) => one(i)),
        ]);
        main.sweepMs.push(sweeps.ms);
        main.locks.push(JSON.parse(locks.output[0]));
        main.errors.push(...sweeps.errors);
        assert.equal(sweeps.output.length, 6);
        main.sweeps.push(
          sweeps.output.map((line) => {
            const split = line.indexOf('|');
            return [line.slice(0, split), JSON.parse(line.slice(split + 1))];
          }),
        );
        await backlog();
      }
      await command(readers[holding], 'ROLLBACK;');
      assert.deepEqual(main.errors, []);
      assert(
        main.sweeps
          .flat()
          .every(
            ([, row]) =>
              row.outcome === (variant === 'reviewed' ? 'busy' : 'ok'),
          ),
      );
      const lastBacklog = main.backlog.at(-1);
      assert(
        Object.values(lastBacklog).every((count) =>
          variant === 'reviewed' ? count === 260 : count === 0,
        ),
      );
      report.results[variant] = {
        ...main,
        request: Object.fromEntries(
          Object.entries(main.request).map(([k, v]) => [k, summarize(v)]),
        ),
        cleanup: Object.fromEntries(
          categories.map((category, i) => {
            const rows = main.sweeps.map((r) => r[i][1]);
            return [
              category,
              {
                ok: rows.filter((r) => r.outcome === 'ok').length,
                busy: rows.filter((r) => r.outcome === 'busy').length,
                deleted: rows.reduce(
                  (sum, r) => sum + (r.deleted_rows ?? 0),
                  0,
                ),
              },
            ];
          }),
        ),
      };
    } finally {
      await Promise.allSettled(
        clients.map(async (c) => {
          if (c.child.exitCode === null) {
            const close = once(c.child, 'close');
            c.child.stdin.end();
            await close;
          }
        }),
      );
    }
  }
  writeFileSync(
    resolve(folder, 'contention.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
}
