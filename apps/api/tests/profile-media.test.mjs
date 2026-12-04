import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:http';
import { PassThrough, Readable } from 'node:stream';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { InvalidMedia, processMedia } from '../dist/media/media-processor.js';
import {
  parseMediaCommand,
  ProfileMedia,
} from '../dist/media/profile-media.js';

import {
  AUTHENTICATION,
  AuthController,
} from '../dist/auth/auth-controller.js';
import { authConfiguration } from '../dist/auth/auth-policy.js';
import { ApplicationError } from '../dist/common/errors/application-error.js';
import { FoundationAdapter } from '../dist/common/errors/foundation-adapter.js';
import { HttpErrorFilter } from '../dist/common/errors/http-error-handler.js';
import { fixtureConfig } from './fixtures/password-fixture.mjs';

const policy = {
  photoTargetMax: 500_000,
  photoMaxSide: 1920,
  photoShortSide: 1080,
  videoTargetMin: 2_000_000,
  videoTargetMax: 3_000_000,
  videoMaxSide: 1280,
  videoShortSide: 720,
  minDurationMs: 5000,
  maxDurationMs: 10000,
};

function ffmpeg(...args) {
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-y', '-threads', '1', '-filter_threads', '1', ...args],
    { stdio: 'pipe' },
  );
}

test('media command accepts only member operations and refuses untrusted asset properties', () => {
  const id = 'efecfa22-a8c0-4f12-a73c-ef5216faae99';
  assert.equal(parseMediaCommand({ action: 'preview', id }).id, id);
  assert.deepEqual(
    parseMediaCommand({ action: 'reorder', order: [id], expectedOrder: [id] })
      .parameters,
    {
      order: [id],
      expectedOrder: [id],
    },
  );
  assert.throws(() => parseMediaCommand({ action: 'complete', id, bytes: 4 }), {
    code: 'VALIDATION_FAILED',
  });
  assert.throws(
    () =>
      parseMediaCommand({
        action: 'init',
        id,
        kind: 'photo',
        mime: 'image/jpeg',
        bytes: 4,
        objectKey: 'untrusted',
      }),
    { code: 'VALIDATION_FAILED' },
  );
});

test('private upload and preview keys use the authenticated member and preserve legacy objects', async (t) => {
  const accountId = '352be9a4-6f3f-4f28-afaf-57370cbec693';
  const assetId = 'efecfa22-a8c0-4f12-a73c-ef5216faae99';
  const attemptId = '998b0cd4-4a77-43af-8884-21a7a780f68e';
  const owner = {
    accountId,
    id: assetId,
    accessDigest: 'fixture',
    environment: 'development',
  };
  const keys = [];
  const asset = {
    id: assetId,
    kind: 'photo',
    member_storage: true,
    state: 'pending',
    original_mime: 'image/jpeg',
    declared_bytes: 1000,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    attempt_id: attemptId,
  };
  const service = new ProfileMedia(
    () => ({
      async $queryRaw() {
        return [{ result: { outcome: 'ok', selected: asset, items: [] } }];
      },
    }),
    {
      async uploadGrant(key) {
        keys.push(key);
        return { url: 'fixture', headers: {} };
      },
      async readGrant(key) {
        keys.push(key);
        return 'fixture';
      },
    },
  );
  t.after(() => service.onApplicationShutdown());
  await service.access(
    owner,
    parseMediaCommand({ action: 'grant', id: assetId }),
  );
  asset.state = 'review';
  await service.access(
    owner,
    parseMediaCommand({ action: 'preview', id: assetId }),
  );
  asset.kind = 'video';
  await service.access(
    owner,
    parseMediaCommand({ action: 'preview', id: assetId }),
  );
  asset.member_storage = false;
  await service.access(
    owner,
    parseMediaCommand({ action: 'preview', id: assetId }),
  );
  assert.deepEqual(keys, [
    `users/${accountId}/Photos/quarantine/${assetId}`,
    `users/${accountId}/Photos/review/${attemptId}.jpg`,
    `users/${accountId}/videos/review/${attemptId}.mp4`,
    `review/${attemptId}`,
  ]);
});

test('Discovery media returns a local path and only streams a reauthorized derivative', async (t) => {
  const viewer = {
    accountId: '352be9a4-6f3f-4f28-afaf-57370cbec693',
    id: '4cd3d658-b5ef-4ccf-9ed9-570ad6887a59',
    accessDigest: 'fixture',
    environment: 'development',
  };
  const subject = '0ecbd114-a9e8-453e-a23b-f70f4c208b94';
  const id = 'efecfa22-a8c0-4f12-a73c-ef5216faae99';
  const attemptId = '998b0cd4-4a77-43af-8884-21a7a780f68e';
  const lease = '10c8ce7a-6631-4c05-a454-ec591e20c621';
  const signal = new globalThis.AbortController().signal;
  const reads = [];
  const body = { stream: {}, contentRange: 'bytes 0-15/32' };
  let authorized = true;
  const service = new ProfileMedia(
    () => ({
      async $queryRaw(parts, ...args) {
        assert.deepEqual(args.slice(0, 4), Object.values(viewer));
        if (parts[0].includes('discovery_media_issue')) {
          assert.deepEqual(args.slice(4), [subject, id, null]);
          return [
            {
              result: {
                outcome: 'ok',
                id,
                leaseId: lease,
                expiresInSeconds: 60,
              },
            },
          ];
        }
        assert.match(parts[0], /discovery_media_redeem/);
        assert.equal(args[4], lease);
        return [
          {
            result: authorized
              ? {
                  outcome: 'ok',
                  id,
                  accountId: subject,
                  attemptId,
                  kind: 'video',
                  memberStorage: true,
                }
              : { outcome: 'missing' },
          },
        ];
      },
    }),
    {
      async readDerivative(...args) {
        reads.push(args);
        return body;
      },
    },
  );
  t.after(() => service.onApplicationShutdown());
  assert.deepEqual(await service.discoveryRead(viewer, subject, id, null), {
    id,
    url: '/auth/discovery/content/' + lease,
    expiresInSeconds: 60,
  });
  await assert.rejects(
    service.discoveryDownload(viewer, lease, 'bytes=0-1,4-8', signal),
    {
      code: 'INVALID_REQUEST',
    },
  );
  assert.deepEqual(
    await service.discoveryDownload(viewer, lease, 'bytes=0-15', signal),
    { ...body, mime: 'video/mp4' },
  );
  authorized = false;
  await assert.rejects(
    service.discoveryDownload(viewer, lease, undefined, signal),
    {
      code: 'RESOURCE_NOT_FOUND',
    },
  );
  assert.deepEqual(reads, [
    [
      'users/' + subject + '/videos/review/' + attemptId + '.mp4',
      'bytes=0-15',
      signal,
    ],
  ]);
});

test('Discovery media drains during Nest shutdown after client disconnect', async (t) => {
  const lease = '10c8ce7a-6631-4c05-a454-ec591e20c621';
  const subject = '0ecbd114-a9e8-453e-a23b-f70f4c208b94';
  const asset = {
    outcome: 'ok',
    accountId: subject,
    id: 'efecfa22-a8c0-4f12-a73c-ef5216faae99',
    kind: 'video',
    attemptId: '998b0cd4-4a77-43af-8884-21a7a780f68e',
    memberStorage: true,
  };
  const viewer = {
    accountId: '352be9a4-6f3f-4f28-afaf-57370cbec693',
    id: '4cd3d658-b5ef-4ccf-9ed9-570ad6887a59',
    accessDigest: 'session fixture',
    environment: 'development',
  };
  const token = 'a'.repeat(80);
  const otherToken = 'b'.repeat(80);
  const activeSession = { authorization: 'Bearer ' + token };
  const path = '/auth/discovery/content/' + lease;
  const destructionStarted = Promise.withResolvers();
  const finishDestroy = Promise.withResolvers();
  const streamed = new PassThrough({
    destroy(error, done) {
      destructionStarted.resolve();
      void finishDestroy.promise.then(() => done(error));
    },
  });
  const reads = [];
  let expired = false;
  let slow = false;
  let abortSignal;
  let storageClosed = false;
  const service = new ProfileMedia(
    () => ({
      async $queryRaw(parts, account, session, digest, env, leaseId) {
        assert.match(parts[0], /discovery_media_redeem/);
        assert.deepEqual(
          [account, digest, env, leaseId],
          [viewer.accountId, viewer.accessDigest, viewer.environment, lease],
        );
        return [
          {
            result:
              session === viewer.id && !expired ? asset : { outcome: 'denied' },
          },
        ];
      },
    }),
    {
      close() {
        storageClosed = true;
      },
      async readDerivative(_path, range, signal) {
        reads.push(range);
        if (slow) {
          abortSignal = signal;
          streamed.write('start');
          return { stream: streamed };
        }
        return range
          ? {
              stream: Readable.from(['1234']),
              bytes: 4,
              contentRange: 'bytes 2-5/8',
            }
          : { stream: Readable.from(['ab1234cd']), bytes: 8 };
      },
    },
  );
  const module = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      { provide: ProfileMedia, useValue: service },
      {
        provide: AUTHENTICATION,
        useValue: {
          policy: authConfiguration(fixtureConfig),
          profileMedia: service,
          sessions: {
            async onboardingOwner(access) {
              if (access === token) return viewer;
              if (access === otherToken) return { ...viewer, id: lease };
              throw new ApplicationError('AUTHENTICATION_REQUIRED');
            },
          },
        },
      },
    ],
  }).compile();
  const adapter = new FoundationAdapter();
  const app = module.createNestApplication(adapter, {
    logger: false,
  });
  app.useGlobalFilters(new HttpErrorFilter());
  await app.init();
  let shutdown;
  t.after(async () => {
    finishDestroy.resolve();
    await (shutdown ?? app.close());
  });
  const http = app.getHttpAdapter().getInstance();

  const get = async (headers, status) => {
    const result = await http.inject({ url: path, headers });
    assert.equal(result.statusCode, status);
    assert.equal(result.headers['cache-control'], 'private, no-store');
    assert.equal(result.headers.location, undefined);
    return result;
  };
  await get({}, 401);
  await get({ authorization: 'Bearer ' + otherToken }, 404);
  await get({ ...activeSession, range: 'bytes=0-1,3-4' }, 400);
  assert.deepEqual(reads, []);
  const whole = await get(activeSession, 200);
  assert.equal(whole.headers['accept-ranges'], 'bytes');
  assert.equal(whole.body, 'ab1234cd');
  const partial = await get({ ...activeSession, range: 'bytes=2-5' }, 206);
  assert.equal(partial.headers['content-range'], 'bytes 2-5/8');
  assert.equal(partial.headers['content-length'], '4');
  assert.equal(partial.body, '1234');
  expired = true;
  await get(activeSession, 404);
  assert.deepEqual(reads, [undefined, 'bytes=2-5']);

  expired = false;
  slow = true;
  await app.listen(0, '127.0.0.1');
  const closed = once(streamed, 'close', {
    signal: globalThis.AbortSignal.timeout(5_000),
  });
  const pending = request({
    hostname: '127.0.0.1',
    port: http.server.address().port,
    path,
    headers: activeSession,
  });
  t.after(() => pending.destroy());
  const response = once(pending, 'response', {
    signal: globalThis.AbortSignal.timeout(5_000),
  });
  pending.end();
  const [reply] = await response;
  reply.resume();
  adapter.beginShutdown();
  shutdown = app.close();
  await new Promise((resolve) => globalThis.setImmediate(resolve));
  assert.equal(storageClosed, false);
  assert.equal(streamed.destroyed, false);
  pending.destroy();
  await destructionStarted.promise;
  await new Promise((resolve) => globalThis.setImmediate(resolve));
  assert.equal(storageClosed, false);
  finishDestroy.resolve();
  await closed;
  await shutdown;
  assert.equal(storageClosed, true);
  assert.ok(abortSignal.aborted);
  assert.ok(streamed.destroyed);
});

test(
  'media processing checks actual content, preserves photo shape and removes metadata from resized video',
  { timeout: 60_000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ibeseech-test-media-'));
    const makePath = (name) => join(directory, name);
    try {
      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=2200x1100:rate=1',
        '-frames:v',
        '1',
        '-c:v',
        'png',
        '-threads',
        '1',
        makePath('original.png'),
      );
      const photo = await processMedia(
        makePath('original.png'),
        makePath('output.jpg'),
        'image/png',
        'photo',
        policy,
        globalThis.AbortSignal.timeout(30_000),
      );
      assert.equal(photo.width, 1920);
      assert.equal(photo.height, 960);
      assert.ok(photo.bytes <= 500_000);
      assert.equal(photo.durationMs, null);

      await writeFile(
        makePath('malformed.png'),
        Buffer.from([
          137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 72, 68, 82,
        ]),
      );
      await assert.rejects(
        processMedia(
          makePath('malformed.png'),
          makePath('invalid.jpg'),
          'image/png',
          'photo',
          policy,
          globalThis.AbortSignal.timeout(25_000),
        ),
        InvalidMedia,
      );
      await assert.rejects(
        processMedia(
          makePath('original.png'),
          makePath('invalid.jpg'),
          'image/jpeg',
          'photo',
          policy,
          globalThis.AbortSignal.timeout(25_000),
        ),
        InvalidMedia,
      );

      ffmpeg(
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=1440x810:rate=12',
        '-t',
        '5.5',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-threads',
        '1',
        '-metadata',
        'comment=synthetic-private-canary',
        '-metadata',
        'location=+01.2000+002.3000/',
        makePath('original.mp4'),
      );
      const video = await processMedia(
        makePath('original.mp4'),
        makePath('output.mp4'),
        'video/mp4',
        'video',
        policy,
        globalThis.AbortSignal.timeout(40_000),
      );
      assert.equal(video.width, 1280);
      assert.equal(video.height, 720);
      assert.ok(video.durationMs >= 5000 && video.durationMs <= 10_000);
      assert.ok(video.bytes <= 3_000_000);
      const tags = execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'format_tags:stream_tags',
          '-of',
          'json',
          makePath('output.mp4'),
        ],
        { encoding: 'utf8' },
      );
      assert.doesNotMatch(tags, /synthetic-private-canary|location|002\.3000/i);
      await assert.rejects(
        processMedia(
          makePath('original.mp4'),
          makePath('too-short.mp4'),
          'video/mp4',
          'video',
          { ...policy, minDurationMs: 6000 },
          globalThis.AbortSignal.timeout(25_000),
        ),
        InvalidMedia,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
