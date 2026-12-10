import { readFileSync } from 'node:fs';

const cohorts = new Set([
  'healthy',
  'foreground',
  'reconnect',
  'cold-start',
  'retry',
  'unattributed',
]);
const actions = new Set(['removal', 'reappearance']);
const outcomes = new Set(['observed', 'error', 'missing']);
const numericFields = [
  'commitLower',
  'commitUpper',
  'dirtyMark',
  'wire',
  'liveStart',
  'restStart',
  'restEnd',
  'apply',
  'draw',
  'clockErrorMs',
];
const fields = new Set(['cohort', 'action', 'outcome', ...numericFields]);

function validate(row, index) {
  const line = index + 1;
  if (
    row === null ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    Object.keys(row).some((key) => !fields.has(key)) ||
    !cohorts.has(row.cohort) ||
    !actions.has(row.action) ||
    !outcomes.has(row.outcome) ||
    numericFields.some(
      (key) => row[key] != null && !Number.isFinite(row[key]),
    ) ||
    row.clockErrorMs < 0
  ) {
    throw new Error('Invalid timing record on line ' + line);
  }
  if (
    (row.commitLower != null &&
      row.commitUpper != null &&
      row.commitLower > row.commitUpper) ||
    (row.restStart != null &&
      row.restEnd != null &&
      row.restStart > row.restEnd) ||
    (row.apply != null && row.draw != null && row.apply > row.draw)
  ) {
    throw new Error('Reversed timing interval on line ' + line);
  }
  if (
    row.cohort === 'healthy' &&
    (row.outcome !== 'observed' ||
      numericFields.some((key) => row[key] == null) ||
      row.dirtyMark < row.commitLower ||
      row.wire + row.clockErrorMs < row.dirtyMark ||
      row.liveStart < row.wire ||
      row.restStart < row.liveStart ||
      row.apply < row.restEnd)
  ) {
    throw new Error(
      'Incomplete or inconsistent healthy sample on line ' + line,
    );
  }
}

function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const count = sorted.length;
  const rank = (fraction) => sorted[Math.ceil(count * fraction) - 1];
  const round = (number) => Math.round(number * 10) / 10;
  return {
    n: count,
    p50: count >= 2 ? round(rank(0.5)) : null,
    p95: count >= 20 ? round(rank(0.95)) : null,
    exploratoryP99: count >= 100 ? round(rank(0.99)) : null,
    max: count ? round(sorted[count - 1]) : null,
  };
}

function intervals(row) {
  const {
    commitLower,
    commitUpper,
    dirtyMark,
    wire,
    liveStart,
    restStart,
    restEnd,
    apply,
    draw,
    clockErrorMs,
  } = row;
  const diff = (end, start, error = 0) =>
    end == null || start == null ? null : Math.max(0, end - start + error);
  const crossClock = (end, start, direction) =>
    clockErrorMs == null ? null : diff(end, start, direction * clockErrorMs);
  return {
    commitToDrawLower: crossClock(draw, commitUpper, -1),
    commitToDrawUpper: crossClock(draw, commitLower, 1),
    commitToDirtyLower: diff(dirtyMark, commitUpper),
    commitToDirtyUpper: diff(dirtyMark, commitLower),
    dirtyToWireLower: crossClock(wire, dirtyMark, -1),
    dirtyToWireUpper: crossClock(wire, dirtyMark, 1),
    wireToLive: diff(liveStart, wire),
    liveToRest: diff(restStart, liveStart),
    rest: diff(restEnd, restStart),
    applyToDraw: diff(draw, apply),
    clockErrorMs: clockErrorMs ?? null,
  };
}

const file = process.argv[2];
if (!file || process.argv.length !== 3) {
  console.error(
    'Usage: node hosted-timing-summary.mjs <sanitized-timing.jsonl>',
  );
  process.exit(2);
}

try {
  const input = readFileSync(file, 'utf8').trim();
  const groups = new Map();
  for (const [index, line] of (input ? input.split(/\r?\n/) : []).entries()) {
    const row = JSON.parse(line);
    validate(row, index);
    const key = row.cohort + '/' + row.action;
    const group = groups.get(key) ?? {
      attempts: 0,
      observed: 0,
      error: 0,
      missing: 0,
      rows: [],
    };
    group.attempts++;
    group[row.outcome]++;
    if (row.outcome === 'observed') group.rows.push(intervals(row));
    groups.set(key, group);
  }
  const results = {};
  for (const [key, { rows, ...counts }] of groups) {
    const metrics = Object.fromEntries(
      Object.keys(rows[0] ?? {}).map((metric) => [
        metric,
        summary(
          rows.map((row) => row[metric]).filter((value) => value !== null),
        ),
      ]),
    );
    results[key] = { ...counts, metrics };
  }
  const healthy = ['removal', 'reappearance'].reduce(
    (total, action) => total + (results['healthy/' + action]?.observed ?? 0),
    0,
  );
  console.log(
    JSON.stringify({ units: 'ms', healthy, groups: results }, null, 2),
  );
} catch (error) {
  const message = error instanceof Error ? error.message : '';
  console.error(
    /^(Invalid timing record|Reversed timing interval|Incomplete or inconsistent healthy sample) on line \d+$/.test(
      message,
    )
      ? message
      : 'Unable to read sanitized timing input',
  );
  process.exitCode = 1;
}
