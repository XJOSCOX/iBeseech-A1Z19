import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import process from 'node:process';
import { founderConfig } from '../src/config/founder.ts';

const mode = process.argv[2];
if (!['build', 'dev', 'start'].includes(mode) || process.argv.length !== 3) {
  throw new Error(
    'Use the Founder Center workspace build, dev, or start command.',
  );
}

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const { host, port } = founderConfig.address;
const args =
  mode === 'build'
    ? [next, mode]
    : [next, mode, '--hostname', host, '--port', String(port)];
const child = spawn(process.execPath, args, {
  stdio: 'inherit',
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
});
child.on('error', () => {
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
});
process.on('SIGTERM', () => child.kill('SIGTERM'));
process.on('SIGINT', () => child.kill('SIGINT'));
