import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { URL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { S3MediaStorage } from '../dist/media/s3-media-storage.js';

const accessKeyId = randomBytes(16).toString('hex');
const secretAccessKey = randomBytes(24).toString('hex');
const env = {
  ...process.env,
  MINIO_ROOT_USER: accessKeyId,
  MINIO_ROOT_PASSWORD: secretAccessKey,
};
const docker = (args) =>
  execFileSync('docker', args, {
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
const directory = await mkdtemp(
  join(tmpdir(), 'ibeseech-media-storage-fixture-'),
);
let container;
try {
  container = docker([
    'run',
    '--pull',
    'never',
    '--rm',
    '-d',
    '--label',
    'ibeseech.task=P6-T004',
    '-p',
    '127.0.0.1::9000',
    '-e',
    'MINIO_ROOT_USER',
    '-e',
    'MINIO_ROOT_PASSWORD',
    'minio/minio:latest',
    'server',
    '/data',
  ]);
  const port = docker(['port', container, '9000/tcp']).match(
    /^127\.0\.0\.1:(\d+)$/,
  )?.[1];
  assert.ok(port);
  const endpoint = 'http://127.0.0.1:' + port;
  for (let retries = 20; retries >= 0; retries--) {
    try {
      if ((await globalThis.fetch(endpoint + '/minio/health/ready')).ok) break;
    } catch {
      if (retries === 0) throw new Error('Local storage fixture unavailable.');
    }
    await delay(300);
  }
  const bucket = 'fixture-media';
  const region = 'us-east-1';
  const setup = new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  await setup.send(new CreateBucketCommand({ Bucket: bucket }));
  const storage = new S3MediaStorage({
    endpoint,
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
  });
  const ownerId = randomUUID();
  const original = `users/${ownerId}/Photos/quarantine/${randomUUID()}`;
  const preview = `users/${ownerId}/Photos/review/${randomUUID()}.jpg`;
  const file = join(directory, 'sample.jpg');
  const bytes = Buffer.from('synthetic fixture object');
  await writeFile(file, bytes);
  const upload = await storage.uploadGrant(
    original,
    'image/jpeg',
    bytes.length,
    30,
  );
  assert.equal(new URL(upload.url).searchParams.get('X-Amz-Expires'), '30');
  assert.match(
    new URL(upload.url).searchParams.get('X-Amz-SignedHeaders') ?? '',
    /content-length/,
  );
  assert.match(
    new URL(upload.url).searchParams.get('X-Amz-SignedHeaders') ?? '',
    /content-type/,
  );
  assert.equal(
    (await globalThis.fetch(endpoint + '/' + bucket + '/' + original)).ok,
    false,
  );
  const tampered = await globalThis.fetch(upload.url, {
    method: 'PUT',
    headers: { ...upload.headers, 'Content-Type': 'image/png' },
    body: bytes,
  });
  assert.equal(tampered.ok, false);
  const uploaded = await globalThis.fetch(upload.url, {
    method: 'PUT',
    headers: upload.headers,
    body: bytes,
  });
  assert.equal(uploaded.ok, true);
  assert.equal(
    await storage.fetchOriginal(
      original,
      bytes.length + 1,
      globalThis.AbortSignal.timeout(5000),
    ),
    null,
  );
  const actual = await storage.fetchOriginal(
    original,
    bytes.length,
    globalThis.AbortSignal.timeout(5000),
  );
  assert.ok(actual);
  const chunks = [];
  for await (const chunk of actual) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), bytes);
  await storage.writeDerivative(
    preview,
    file,
    'image/jpeg',
    globalThis.AbortSignal.timeout(5000),
  );
  assert.equal(
    (await globalThis.fetch(endpoint + '/' + bucket + '/' + preview)).ok,
    false,
  );
  const link = await storage.readGrant(preview, 'image/jpeg', 20);
  assert.equal(
    (await globalThis.fetch(link.replace(ownerId, randomUUID()))).ok,
    false,
  );
  const read = await globalThis.fetch(link);
  assert.equal(read.ok, true);
  assert.match(read.headers.get('cache-control') ?? '', /no-store/);
  assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);
  await storage.delete(preview);
  await storage.delete(preview);
  assert.equal((await globalThis.fetch(link)).ok, false);
  await storage.delete(original);
  await storage.delete(original, globalThis.AbortSignal.timeout(5000));
  assert.equal(
    await storage.fetchOriginal(
      original,
      bytes.length,
      globalThis.AbortSignal.timeout(5000),
    ),
    null,
  );
  storage.close();
  globalThis.console.log(
    'Private local storage: signed upload, tampering denial, bounded read, preview and deletion passed.',
  );
} finally {
  if (container) docker(['stop', container]);
  await rm(directory, { recursive: true, force: true });
}
