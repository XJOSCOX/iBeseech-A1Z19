import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rmdir, unlink } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export async function androidOnboardingFixture(test, api, memberToken) {
  const adb = process.env.IB_TEST_ANDROID_ADB;
  if (!adb) return undefined;
  const serial = process.env.IB_TEST_ANDROID_SERIAL;
  assert.match(
    serial ?? '',
    /^emulator-\d+$/,
    'Use a dedicated Android emulator for this fixture.',
  );
  const openssl = process.env.IB_TEST_OPENSSL ?? 'openssl';
  const temporary = await mkdtemp(join(tmpdir(), 'ibeseech-onboarding-'));
  const keyFile = join(temporary, 'key.pem');
  const certFile = join(temporary, 'cert.pem');
  test.after(async () => {
    await Promise.allSettled([unlink(keyFile), unlink(certFile)]);
    await rmdir(temporary);
  });
  await execute(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      keyFile,
      '-out',
      certFile,
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { windowsHide: true },
  );

  const [key, cert] = await Promise.all([
    readFile(keyFile),
    readFile(certFile),
  ]);
  const server = createServer({ key, cert }, async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const result = await api.inject({
        method: request.method,
        url: request.url,
        headers: request.headers,
        ...(body.length ? { payload: body } : {}),
      });
      response.writeHead(result.statusCode, result.headers);
      response.end(result.rawPayload);
    } catch {
      response.writeHead(500).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = 'tcp:' + server.address().port;
  test.after(async () => {
    await execute(adb, ['-s', serial, 'reverse', '--remove', port], {
      windowsHide: true,
    });
    await new Promise((resolve) => server.close(resolve));
  });
  await execute(adb, ['-s', serial, 'reverse', port, port], {
    windowsHide: true,
  });

  return async (expected) => {
    const receipt = Buffer.from(JSON.stringify(expected)).toString('base64url');
    const { stdout } = await execute(
      adb,
      [
        '-s',
        serial,
        'shell',
        'am',
        'instrument',
        '-w',
        '-r',
        '-e',
        'class',
        'com.ibeseech.app.DynamicOnboardingDeviceTest',
        '-e',
        'origin',
        'https://127.0.0.1:' + server.address().port,
        '-e',
        'fixtureCertificate',
        cert.toString('base64url'),
        '-e',
        'fixtureMember',
        memberToken,
        '-e',
        'expectations',
        receipt,
        'com.ibeseech.app.dev.test/com.ibeseech.app.SyntheticAuthRunner',
      ],
      { windowsHide: true, timeout: 30_000 },
    ).catch(() => {
      throw new Error('The Android policy fixture did not finish.');
    });
    assert.match(stdout, /OK \(1 test\)/);
  };
}
