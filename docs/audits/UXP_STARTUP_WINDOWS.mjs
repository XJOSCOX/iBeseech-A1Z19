import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function measureStartupWindows({ folder, psql, owner, addMembers }) {
  const auth = `(SELECT account_id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'),
    (SELECT id FROM ibeseech.account_sessions WHERE provider_session_id='audit-1'),
    'v1.'||lpad('1',64,'0'),'local'`;
  function first(size) {
    return `ibeseech.discovery_query(${auth},'{}',NULL,NULL,${size},NULL,NULL,NULL)`;
  }
  const rollback = (query) =>
    psql(
      `BEGIN; SET ROLE ibeseech_migrator; ${query}; ROLLBACK;`,
      'postgres',
      'audit_schema',
    );
  owner(addMembers(1, 20));
  owner('ANALYZE;');
  const result = {};
  for (const size of [10, 1, 3]) {
    const sql = 'SELECT ' + first(size);
    const page = JSON.parse(rollback(sql));
    assert.equal(page.outcome, 'ok');
    assert.equal(page.items.length, size);
    const timing = [];
    for (let n = 0; n < 5; n++) {
      const [explain] = JSON.parse(
        rollback('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql),
      );
      timing.push({
        ms: explain['Execution Time'],
        sharedHits: explain.Plan['Shared Hit Blocks'] ?? 0,
        sharedDirtied: explain.Plan['Shared Dirtied Blocks'] ?? 0,
      });
    }
    const continuation = rollback(`
      CREATE TEMP TABLE startup_fixture_page AS ${sql} AS page;
      SELECT page FROM startup_fixture_page;
      SELECT count(*) FROM ibeseech.discovery_exposure;
      SELECT ibeseech.discovery_query(${auth},'{}',NULL,NULL,${size},
        (page->>'snapshotId')::uuid,(page->>'nextKey')::bigint,NULL) FROM startup_fixture_page;
      SELECT count(*) FROM ibeseech.discovery_exposure;
      SELECT ibeseech.discovery_query(${auth},'{}',NULL,NULL,${size === 10 ? 3 : 10},
        (page->>'snapshotId')::uuid,(page->>'nextKey')::bigint,NULL) FROM startup_fixture_page;
    `).split(/\r?\n/);
    const firstPage = JSON.parse(continuation[0]);
    const exposureCount = Number(continuation[1]);
    const nextPage = JSON.parse(continuation[2]);
    assert.equal(exposureCount, size);
    assert.equal(nextPage.outcome, 'ok');
    const delivered = [...firstPage.items, ...nextPage.items];
    assert.equal(
      new Set(delivered.map((item) => item.id)).size,
      delivered.length,
    );
    assert.equal(Number(continuation[3]), delivered.length);
    assert.equal(JSON.parse(continuation[4]).outcome, 'conflict');
    result[size] = {
      count: page.items.length,
      bytes: Buffer.byteLength(JSON.stringify(page)),
      exposureCount,
      continuationCount: nextPage.items.length,
      timing,
      medianMs: timing.map((sample) => sample.ms).sort((a, b) => a - b)[2],
    };
  }
  const report = {
    fixture:
      '20 synthetic members, exact migrations 1–63, isolated and rolled back',
    result,
  };
  writeFileSync(
    resolve(folder, 'startup-window.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report));
}
