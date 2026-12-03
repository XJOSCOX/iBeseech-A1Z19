import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { InvalidMedia, processMedia } from '../dist/media/media-processor.js';
import {
  parseMediaCommand,
  ProfileMedia,
} from '../dist/media/profile-media.js';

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
