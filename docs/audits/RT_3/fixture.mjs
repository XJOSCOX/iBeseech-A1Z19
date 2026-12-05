import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';

async function until(read, seconds = 90) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const value = read();
    if (value) return value;
    await delay(80);
  }
  throw new Error('Android fixture did not reach the expected stage.');
}

export async function verifyAndroid({ app, folder, owner, sid, access }) {
  const file = resolve(folder, 'android-proof.stage');
  assert.equal(existsSync(file), false, 'use a fresh result directory');
  // The pre-existing RT.2 fixture fills its synthetic outbox to test capacity.
  owner('DELETE FROM ibeseech.rt_outbox; DELETE FROM ibeseech.rt_stream;');
  const server = app.getHttpServer();
  const sockets = [];
  const capture = (request, socket) => {
    if (request.url === '/auth/realtime') sockets.push(socket);
  };
  server.on('upgrade', capture);
  const env = {
    ...process.env,
    IBESEECH_RT3_FIXTURE_URL: 'http://127.0.0.1:' + server.address().port,
    IBESEECH_RT3_FIXTURE_ACCESS: access,
    IBESEECH_RT3_FIXTURE_SESSION: sid,
    IBESEECH_RT3_FIXTURE_PROOF: file,
  };
  const windows = process.platform === 'win32';
  const args = [
    '--offline',
    ':app:testDevelopmentDebugUnitTest',
    '--tests',
    'com.ibeseech.app.RealtimeBackendFixtureTest',
    '--console=plain',
    '--rerun',
  ];
  const worker = spawn(
    windows ? (process.env.ComSpec ?? 'cmd.exe') : './gradlew',
    windows ? ['/d', '/c', 'gradlew.bat', ...args] : args,
    { cwd: resolve('apps/android'), env, stdio: 'ignore', windowsHide: true },
  );
  const done = once(worker, 'exit');
  const read = () => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  try {
    await until(() => read() === 'ready');
    assert.equal(sockets.length, 1);
    owner(
      "SELECT ibeseech.rt_admit('local',(SELECT account_id FROM ibeseech.account_sessions WHERE id='" +
        sid +
        "'),'account',gen_random_uuid(),1);",
    );
    await until(() => read() === 'idle', 55);
    await delay(400);
    const socket = sockets[0];
    const before = { reads: socket.bytesRead, writes: socket.bytesWritten };
    const idleStart = performance.now();
    const result = await until(() => {
      const raw = read();
      if (!raw.startsWith('{')) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }, 45);
    const idle = {
      milliseconds: performance.now() - idleStart,
      clientBytes: socket.bytesRead - before.reads,
      serverBytes: socket.bytesWritten - before.writes,
    };
    assert.equal((await done)[0], 0);
    assert.equal(sockets.length, 1);
    assert.equal(result.durableRevision, 1);
    assert.equal(result.idleApplicationFrames, 0);
    writeFileSync(
      resolve(folder, 'rt3-android-integration.json'),
      JSON.stringify(
        {
          ...result,
          idle,
          backendRevision: '0d09e1aba412ff17be0f28b12fe3ed4cce316297',
        },
        null,
        2,
      ) + '\n',
    );
    await until(
      () =>
        !owner(
          "SELECT 1 FROM ibeseech.rt_connection WHERE session_id='" +
            sid +
            "' AND generation IS NOT NULL AND lease_until>clock_timestamp();",
        ),
      20,
    );
  } finally {
    server.off('upgrade', capture);
    if (worker.exitCode === null) worker.kill();
  }
}
