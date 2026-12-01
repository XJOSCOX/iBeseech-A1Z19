import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { parseEnv } from 'node:util';
import { URL } from 'node:url';
import { staffRegistrationInputs } from '@ibeseech/configuration/server';
import { founderConfig } from '../src/config/founder.ts';

const mode = process.argv[2];
if (!['build', 'dev', 'start'].includes(mode) || process.argv.length !== 3) {
  throw new Error(
    'Use the Founder Center workspace build, dev, or start command.',
  );
}

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
let privateSettings = {};
try {
  privateSettings = parseEnv(
    readFileSync(new URL('../../../.env', import.meta.url), 'utf8'),
  );
} catch (error) {
  if (error?.code !== 'ENOENT') {
    process.stderr.write('Founder Center configuration file is unavailable.\n');
    process.exit(1);
  }
}
const adminFields = [
  'LIMIT_USER',
  'PUBLIC_REGISTRATION_ALLOWED',
  'ADMIN_GATEWAY_ENABLED',
  'ADMIN_GATEWAY_PATH',
  'ADMIN_STAFF_DATABASE_URL',
  'ADMIN_STAFF_CRYPTO_KEY',
  'ADMIN_ACCESS_TOKEN_TTL_SECONDS',
  'ADMIN_SESSION_IDLE_TIMEOUT_SECONDS',
  'ADMIN_SESSION_MAX_DURATION_SECONDS',
  'STAFF_API_BACKEND_URL',
  'STAFF_API_ENVIRONMENT',
  'STAFF_API_CLIENT_ID',
  'STAFF_API_SIGNING_KEY_ID',
  'STAFF_API_SIGNING_KEY',
  ...Object.keys(staffRegistrationInputs(privateSettings)),
];
const adminSettings = Object.fromEntries(
  adminFields.flatMap((key) => {
    const value = process.env[key] ?? privateSettings[key];
    return value === undefined ? [] : [[key, value]];
  }),
);
const { host, port } = founderConfig.address;
const args =
  mode === 'build'
    ? [next, mode]
    : [next, mode, '--hostname', host, '--port', String(port)];
const child = spawn(process.execPath, args, {
  stdio: 'inherit',
  env: { ...process.env, ...adminSettings, NEXT_TELEMETRY_DISABLED: '1' },
});
child.on('error', () => {
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
});
process.on('SIGTERM', () => child.kill('SIGTERM'));
process.on('SIGINT', () => child.kill('SIGINT'));
