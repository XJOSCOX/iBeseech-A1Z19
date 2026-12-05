import process from 'node:process';
import pg from 'pg';

const pool = new pg.Pool({
  host: '127.0.0.1',
  port: Number(process.env.IBESEECH_RT_FIXTURE_PORT),
  user: 'postgres',
  database: 'audit_schema',
  password: process.env.IBESEECH_RT_FIXTURE_PASSWORD,
  options:
    '-c role=ibeseech_runtime -c lock_timeout=250 -c statement_timeout=4000',
  max: 1,
  connectionTimeoutMillis: 5_000,
});
try {
  const {
    rows: [row],
  } = await pool.query(
    'SELECT ibeseech.rt_connect($1,$2,$3,$4,$5) result',
    JSON.parse(process.env.IBESEECH_RT_FIXTURE_ACTOR ?? 'null'),
  );
  process.stdout.write(row.result?.until ? 'admitted' : 'denied');
} catch {
  process.exitCode = 1;
} finally {
  await pool.end();
}
