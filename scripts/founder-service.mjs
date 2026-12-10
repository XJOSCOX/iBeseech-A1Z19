import { execFile, spawn } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import { founderConfig } from '../apps/founder/src/config/founder.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const cwd = (directory) => join(root, directory);
const logs = cwd('.tmp/founder-service');
const logfile = join(logs, 'service.log');
const npm = join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
const stopTree = promisify(execFile);
const { host, port } = founderConfig.address;
const env = {
  ...process.env,
  APP_ENV: 'local',
  HOSTED_LISTENER_ENABLED: 'false',
  RENDER: 'false',
  npm_config_script_shell: process.env.ComSpec,
};

if (process.argv.includes('--help')) {
  process.stdout.write(
    `Run npm run dev:founder and open http://localhost:${port}. Press Ctrl+C to stop.\n`,
  );
  process.exit(0);
}

const lock = createServer((socket) => socket.end());
const locked = await new Promise((resolve, reject) => {
  lock.once('error', (error) => {
    if (error.code === 'EADDRINUSE') resolve(false);
    else reject(error);
  });
  lock.listen(`\\\\.\\pipe\\ibeseech-founder-center-${port}`, () =>
    resolve(true),
  );
});
if (!locked) {
  try {
    const response = await globalThis.fetch(`http://${host}:${port}/`, {
      redirect: 'error',
      signal: globalThis.AbortSignal.timeout(2000),
    });
    await response.body?.cancel();
    if (response.ok) {
      process.stdout.write(
        `Founder Center is running. Open http://localhost:${port}.\n`,
      );
      process.exit(0);
    }
  } catch {
    // A supervisor can own the lock while a build is still starting or failing.
  }
  process.stderr.write(
    'Founder Center is managed by another terminal, but the website is not ready. See .tmp/founder-service/service.log.\n',
  );
  process.exit(1);
}
lock.unref();

mkdirSync(logs, { recursive: true });
function log(message) {
  if ((statSync(logfile, { throwIfNoEntry: false })?.size ?? 0) >= 512 * 1024) {
    rmSync(`${logfile}.1`, { force: true });
    renameSync(logfile, `${logfile}.1`);
  }
  const line = `${new Date().toISOString()} ${message}\n`;
  appendFileSync(logfile, line);
  process.stdout.write(line);
}

function fingerprint(paths) {
  const timestamps = paths.flatMap((path) => {
    const info = statSync(cwd(path), { throwIfNoEntry: false });
    if (!info?.isDirectory())
      return [`${path}:${info?.mtimeMs ?? ''}:${info?.size ?? ''}`];
    return readdirSync(cwd(path), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = join(entry.parentPath, entry.name);
        const child = statSync(file, { throwIfNoEntry: false });
        return `${file}:${child?.mtimeMs ?? ''}:${child?.size ?? ''}`;
      });
  });
  return timestamps.sort().join('\n');
}

function localApiSettings() {
  try {
    const input = parseEnv(readFileSync(cwd('.env'), 'utf8'));
    if (process.env.STAFF_API_BACKEND_URL || input.STAFF_API_BACKEND_URL)
      return undefined;
    const localPort = Number(input.PORT);
    const database = new URL(input.DATABASE_URL ?? '');
    if (
      input.APP_ENV === 'local' &&
      ['postgres:', 'postgresql:'].includes(database.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) &&
      Number.isInteger(localPort) &&
      localPort >= 1024 &&
      localPort <= 65535 &&
      localPort !== port
    ) {
      return { port: localPort, databaseUrl: input.DATABASE_URL };
    }
  } catch {
    // Report the missing local prerequisite without logging configuration values.
  }
  return undefined;
}

function available(portNumber) {
  return new Promise((resolve) => {
    const socket = createServer();
    socket.once('error', () => resolve(false));
    socket.listen({ host, port: portNumber, exclusive: true }, () =>
      socket.close(() => resolve(true)),
    );
  });
}

const services = {
  founder: {
    directory: 'apps/founder',
    args: ['scripts/next-local.mjs', 'dev'],
  },
  api: { directory: 'apps/api', args: ['dist/main.js'] },
};

async function start(name, listenPort, databaseUrl) {
  const service = services[name];
  if (service.child || !listenPort) return;
  if (!(await available(listenPort))) {
    if (!service.conflict)
      log(
        `${name}: port ${listenPort} is occupied. Waiting for it to become free.`,
      );
    service.conflict = true;
    return;
  }
  service.conflict = false;
  const child = spawn(process.execPath, service.args, {
    cwd: cwd(service.directory),
    windowsHide: true,
    env: {
      ...env,
      PORT: String(listenPort),
      ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  service.child = child;
  service.probe = undefined;
  log(`${name}: process started on loopback port ${listenPort}.`);
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (message) => {
      // Next's output can include private request paths. Keep only fixed diagnostic categories.
      if (message.includes('EADDRINUSE'))
        log(`${name}: port became occupied during startup.`);
      if (message.includes('application.configuration.failed'))
        log(`${name}: configuration validation failed.`);
      if (message.includes('database.connection.failed'))
        log(`${name}: database connection failed.`);
    });
  }
  child.once('error', () => log(`${name}: process could not launch.`));
  child.once('close', (code) => {
    if (service.child === child) service.child = undefined;
    log(`${name}: process exited (${code ?? 'terminated'}).`);
  });
}

async function stop(service) {
  const child = service.child;
  if (!child?.pid || child.exitCode !== null) return;
  await stopTree('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
    windowsHide: true,
  }).catch(() => {});
}

async function probe(name, listenPort) {
  const service = services[name];
  if (!service.child) return;
  let status = 'unreachable';
  try {
    const path = name === 'api' ? '/health/ready' : '/';
    const response = await globalThis.fetch(
      `http://${host}:${listenPort}${path}`,
      {
        signal: globalThis.AbortSignal.timeout(2000),
      },
    );
    status = `HTTP ${response.status}`;
    await response.body?.cancel();
  } catch {
    // Retry on the next poll while a newly started service is warming up.
  }
  if (status !== service.probe) log(`${name}: local probe ${status}.`);
  service.probe = status;
}

function build(workspace, command) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [npm, 'run', command, '--workspace', workspace],
      {
        cwd: root,
        env,
        windowsHide: true,
        stdio: 'ignore',
      },
    );
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    stopping = true;
  });
let applied;
let appliedShared;
let attempted;
let retryAt = 0;
let activeApi;
try {
  log(
    `Starting Founder Center at http://localhost:${port}. Press Ctrl+C to stop.`,
  );
  while (!stopping) {
    const nextApi = localApiSettings();
    const nextShared = fingerprint([
      '.env',
      'package-lock.json',
      'tsconfig.base.json',
      'database/src',
      'database/prisma',
      'database/tsconfig.json',
      'packages/configuration/src',
      'packages/configuration/tsconfig.json',
      'apps/founder/scripts/next-local.mjs',
    ]);
    const next = nextApi
      ? `${nextShared}\n${fingerprint(['apps/api/src', 'apps/api/tsconfig.json', 'apps/api/package.json'])}`
      : nextShared;
    if (next !== applied && (next !== attempted || Date.now() >= retryAt)) {
      attempted = next;
      const success = nextApi
        ? await build('@ibeseech/api', 'build')
        : await build('@ibeseech/founder', 'build:dependencies');
      log(
        success
          ? 'Service dependencies built.'
          : 'Service build failed. Existing services continue and the build will retry.',
      );
      retryAt = Date.now() + 30_000;
      if (success) {
        await Promise.all([
          stop(services.api),
          ...(nextShared !== appliedShared ? [stop(services.founder)] : []),
        ]);
        activeApi = nextApi;
        if (!activeApi)
          log('Founder web started independently of the Local member API.');
        applied = next;
        appliedShared = nextShared;
      }
    }
    if (applied && !stopping) {
      await Promise.all([
        start('founder', port),
        start('api', activeApi?.port, activeApi?.databaseUrl),
      ]);
      await Promise.all([
        probe('founder', port),
        probe('api', activeApi?.port),
      ]);
    }
    if (!stopping) await delay(5000);
  }
} finally {
  await Promise.all(Object.values(services).map(stop));
  lock.close();
  log('Supervisor exited.');
}
