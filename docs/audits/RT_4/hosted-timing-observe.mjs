import { setTimeout as wait } from 'node:timers/promises';
import {
  developmentProfile,
  safeError,
  sessionClient,
  withClient,
} from '../../../database/security/target.mjs';

const seconds = Number(process.argv[2] ?? 120);
if (
  process.argv.length > 3 ||
  !Number.isInteger(seconds) ||
  seconds < 15 ||
  seconds > 150
) {
  console.error('Usage: node hosted-timing-observe.mjs [15–150 seconds]');
  process.exit(2);
}

try {
  const client = sessionClient(
    developmentProfile(),
    'migration',
    'ibeseech_migrator',
  );
  await withClient(client, async (connection) => {
    await connection.query('SET default_transaction_read_only = on');
    let previous;
    let previousDbAt;
    let readings = 0;
    let minimumRttMs = Infinity;
    let maximumRttMs = 0;
    const finish = performance.now() + seconds * 1000;

    do {
      const before = Date.now();
      const {
        rows: [row],
      } = await connection.query(
        'SELECT statement_timestamp() AS db_at, ' +
          '(SELECT count(*)::int FROM ibeseech.rt_connection ' +
          "WHERE environment='development' AND discovery_generation=generation AND lease_until>statement_timestamp()) AS subscriptions, " +
          '(SELECT coalesce(sum(revision),0)::int FROM ibeseech.member_profile_privacy) AS privacy_revisions, ' +
          '(SELECT count(*)::int FROM ibeseech.member_profile_privacy WHERE paused) AS paused, ' +
          "(SELECT count(*)::int FROM ibeseech.rt_discovery_change WHERE environment='development') AS queued, " +
          "(SELECT max(due_at) FROM ibeseech.rt_discovery_change WHERE environment='development') AS latest_due_at, " +
          "(SELECT max(expires_at-interval '60 seconds') FROM ibeseech.rt_dirty " +
          "WHERE environment='development' AND scope='sync') AS latest_dirty_mark, " +
          '(SELECT coalesce(sum(revision),0)::int FROM ibeseech.rt_dirty ' +
          "WHERE environment='development' AND scope='sync') AS dirty_revisions",
      );
      const after = Date.now();
      const { db_at, ...state } = row;
      const fingerprint = JSON.stringify(state);
      const rttMs = after - before;
      readings++;
      minimumRttMs = Math.min(minimumRttMs, rttMs);
      maximumRttMs = Math.max(maximumRttMs, rttMs);
      if (fingerprint !== previous) {
        console.log(
          JSON.stringify({
            sample: readings,
            dbAt: db_at,
            previousDbAt: previousDbAt ?? null,
            rttMs,
            dbOffsetMs: db_at.getTime() - (before + after) / 2,
            ...state,
          }),
        );
        previous = fingerprint;
      }
      previousDbAt = db_at;
      await wait(650);
    } while (performance.now() < finish);

    console.log(JSON.stringify({ readings, minimumRttMs, maximumRttMs }));
  });
} catch (error) {
  console.error(
    JSON.stringify({ status: 'unavailable', reason: safeError(error) }),
  );
  process.exitCode = 1;
}
