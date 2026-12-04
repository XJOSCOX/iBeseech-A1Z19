import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const scenarioSql = (name) =>
  name === 'dense'
    ? ''
    : `
    UPDATE ibeseech.device_dating_location l
    SET coarse_point=p.point,approximate_cell_point=p.point
    FROM ibeseech.member_profiles m
    JOIN ibeseech.provider_identities i ON i.account_id=m.account_id,
    LATERAL (SELECT extensions.st_geogfromtext('POINT(-96.2 30.28)') AS point) p
    WHERE l.profile_id=m.id AND i.subject<>'audit-2' AND split_part(i.subject,'-',2)::integer%4<>1;`;

const flatten = (p) => [p, ...(p.Plans ?? []).flatMap(flatten)];
const tracedPlans = (stderr) =>
  [...stderr.matchAll(/LOG:\s+duration: .*? plan:\r?\n(\{[\s\S]*?^\})/gm)].map(
    (m) => JSON.parse(m[1]),
  );
const blocks = (node) => ({
  hits: node['Shared Hit Blocks'] ?? 0,
  reads: node['Shared Read Blocks'] ?? 0,
  dirtied: node['Shared Dirtied Blocks'] ?? 0,
  written: node['Shared Written Blocks'] ?? 0,
});
const indexes = (p) =>
  [
    ...new Set(
      flatten(p)
        .map((n) => n['Index Name'])
        .filter(Boolean),
    ),
  ].sort();

export function compareDiscovery({
  folder,
  container,
  owner,
  local,
  psql,
  queries,
  addMembers,
  candidatePath,
}) {
  const candidate = candidatePath && readFileSync(candidatePath, 'utf8');
  const report = {
    fixture: { cities: 2500, marketPolygons: 1, repetitions: 5, pageSize: 10 },
    results: {},
  };
  const nested = {};
  for (const size of [20, 100]) {
    owner(addMembers(size === 20 ? 1 : 21, size));
    local('ANALYZE;');
    for (const scenario of ['dense', 'selective']) {
      const db = scenario === 'dense' ? 'audit_schema' : 'selective_schema';
      if (scenario === 'selective') {
        psql('CREATE DATABASE selective_schema TEMPLATE audit_schema;');
        psql(
          'SET ROLE ibeseech_migrator;\n' + scenarioSql(scenario),
          'postgres',
          db,
        );
        psql('ANALYZE;', 'postgres', db);
      }
      const before = (report.results[size] ??= {});
      const entry = (before[scenario] ??= {});
      for (const phase of candidate
        ? ['baseline', 'candidate']
        : ['baseline']) {
        let database = db;
        if (phase === 'candidate') {
          database = 'candidate_schema';
          psql('CREATE DATABASE candidate_schema TEMPLATE ' + db + ';');
          psql(
            'SET ROLE ibeseech_migrator;\n' + candidate,
            'postgres',
            database,
          );
        }
        try {
          const run = (query) =>
            psql(
              `BEGIN; SET ROLE ibeseech_migrator;\n${query};\nROLLBACK;`,
              'postgres',
              database,
            );
          const output = (entry[phase] = {});
          for (const [name, query] of Object.entries(queries)) {
            if (
              scenario === 'selective' &&
              ![
                'discoveryFirst',
                'discoveryFiltered',
                'discoveryDetail',
                'mediaAuthorization',
              ].includes(name)
            )
              continue;
            let sanity = null;
            if (
              name.startsWith('discovery') ||
              ['locationRead', 'onboardingRead', 'mediaAuthorization'].includes(
                name,
              )
            ) {
              const v = JSON.parse(run(query));
              assert.equal(v.outcome, 'ok', name);
              sanity = {
                outcome: v.outcome,
                items: v.items?.length ?? null,
                bytes: Buffer.byteLength(JSON.stringify(v)),
              };
            }
            const plans = Array.from(
              { length: 5 },
              () =>
                JSON.parse(
                  run('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + query),
                )[0],
            );
            const executionMs = plans.map((p) => p['Execution Time']);
            const sorted = [...executionMs].sort((a, b) => a - b);
            output[name] = {
              sanity,
              executionMs,
              medianMs: sorted[2],
              sharedBuffers: plans.map((p) => blocks(p.Plan)),
              examplePlan: plans[0],
            };
            if (name === 'discoveryFirst' || name === 'discoveryFiltered') {
              const trace = spawnSync(
                'docker',
                [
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
                  'ON_ERROR_STOP=1',
                ],
                {
                  input: `BEGIN; LOAD 'auto_explain';
                  SET client_min_messages=log;
                  SET auto_explain.log_min_duration=0;
                  SET auto_explain.log_format=json;
                  SET auto_explain.log_analyze=on;
                  SET auto_explain.log_buffers=on;
                  SET auto_explain.log_nested_statements=on;
                  SET auto_explain.log_timing=off;
                  SET ROLE ibeseech_migrator;
                  ${query};
                  ROLLBACK;`,
                  encoding: 'utf8',
                  maxBuffer: 120 * 1024 * 1024,
                },
              );
              assert.equal(trace.status, 0, trace.stderr?.slice(-2000));
              const all = tracedPlans(trace.stderr);
              assert(
                all.length > 10,
                'Expected nested plans from auto_explain',
              );
              const distinct = new Map();
              for (const plan of all) {
                const sql = plan['Query Text'];
                const key = sql.trim();
                const group = distinct.get(key) ?? {
                  count: 0,
                  summedBuffers: { hits: 0, reads: 0, dirtied: 0, written: 0 },
                  indexes: new Set(),
                  example: plan,
                };
                group.count++;
                const b = blocks(plan.Plan);
                for (const k in b) group.summedBuffers[k] += b[k];
                for (const n of indexes(plan.Plan)) group.indexes.add(n);
                distinct.set(key, group);
              }
              nested[[size, scenario, phase, name].join('/')] = [
                ...distinct.values(),
              ].map((g) => ({ ...g, indexes: [...g.indexes].sort() }));
            }
          }
        } finally {
          if (phase === 'candidate') psql('DROP DATABASE candidate_schema;');
        }
      }
      if (scenario === 'selective') psql('DROP DATABASE selective_schema;');
    }
    writeFileSync(
      resolve(folder, 'comparison.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
    writeFileSync(
      resolve(folder, 'nested-plans.json'),
      JSON.stringify(nested) + '\n',
    );
  }
}

// Follow-up for dense latency variability. Both phases share the same cloned
// data, and the timed commands alternate phase order without worker contention.
export function compareRetentionSpot({
  folder,
  owner,
  local,
  psql,
  queries,
  addMembers,
  candidatePath,
}) {
  owner(addMembers(1, 100));
  local('ANALYZE;');
  psql('CREATE DATABASE candidate_schema TEMPLATE audit_schema;');
  psql(
    'SET ROLE ibeseech_migrator;' + readFileSync(candidatePath, 'utf8'),
    'postgres',
    'candidate_schema',
  );
  const run = (phase, sql) =>
    psql(
      'BEGIN; SET ROLE ibeseech_migrator;' + sql + ';ROLLBACK;',
      'postgres',
      phase === 'baseline' ? 'audit_schema' : 'candidate_schema',
    );
  const out = {};
  for (const name of [
    'discoveryFirst',
    'discoveryFiltered',
    'discoverySecond',
  ]) {
    const result = (out[name] = { baseline: [], candidate: [] });
    for (const phase of ['baseline', 'candidate'])
      assert.equal(JSON.parse(run(phase, queries[name])).outcome, 'ok');
    for (let round = 0; round < 7; round++) {
      for (const phase of round % 2 === 0
        ? ['baseline', 'candidate']
        : ['candidate', 'baseline']) {
        const [sample] = JSON.parse(
          run(
            phase,
            'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + queries[name],
          ),
        );
        result[phase].push({
          executionMs: sample['Execution Time'],
          buffers: blocks(sample.Plan),
        });
      }
    }
  }
  writeFileSync(
    resolve(folder, 'spot.json'),
    JSON.stringify(out, null, 2) + '\n',
  );
}
