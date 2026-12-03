import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL, URL } from 'node:url';
import { fixtureConfig } from './password-fixture.mjs';

const legacyDirectory = process.argv[2];
if (!legacyDirectory)
  throw new Error('Pass the compiled, exact Build 11 API directory.');
const legacy = pathToFileURL(resolve(legacyDirectory) + '/');
const candidate = new URL('../../dist/', import.meta.url);
const member = {
  accountId: '352be9a4-6f3f-4f28-afaf-57370cbec693',
  id: '4cd3d658-b5ef-4ccf-9ed9-570ad6887a59',
  accessDigest: 'synthetic session',
  environment: 'development',
};
const memberId = '0ecbd114-a9e8-453e-a23b-f70f4c208b94';
const mediaId = 'efecfa22-a8c0-4f12-a73c-ef5216faae99';
const leaseId = '10c8ce7a-6631-4c05-a454-ec591e20c621';
const token = 'a'.repeat(80);
const storageUrl = 'https://fixture.storage.supabase.co/synthetic.jpg';
const contentPath = '/auth/discovery/content/' + leaseId;
let authorizations = 0;
let storedOutgoing = false;
let privacyRevision = 0;

async function exerciseRuntime(directory, build) {
  const [
    { AuthController, AUTHENTICATION },
    { authConfiguration },
    { FoundationAdapter },
    { HttpErrorFilter },
    { ProfileMedia },
    { OnboardingDrafts },
    { versionPayload },
  ] = await Promise.all(
    [
      'auth/auth-controller.js',
      'auth/auth-policy.js',
      'common/errors/foundation-adapter.js',
      'common/errors/http-error-handler.js',
      'media/profile-media.js',
      'auth/onboarding-drafts.js',
      'version.js',
    ].map((path) => import(new URL(path, directory).href)),
  );
  assert.equal(
    versionPayload({ environment: 'local', name: 'iBeseech' }, {}).build,
    build,
  );
  const asset = {
    outcome: 'ok',
    id: mediaId,
    accountId: memberId,
    kind: 'photo',
    attemptId: leaseId,
    memberStorage: true,
  };
  const media = new ProfileMedia(
    () => ({
      async $queryRaw(strings, owner, session, digest, environment, id) {
        assert.deepEqual(
          [owner, session, digest, environment],
          Object.values(member),
        );
        authorizations++;
        if (build === 11) {
          assert.match(strings[0], /discovery_media_authorize/);
        } else if (id === leaseId) {
          assert.match(strings[0], /discovery_media_redeem/);
        } else {
          assert.match(strings[0], /discovery_media_issue/);
          return [
            {
              result: {
                outcome: 'ok',
                id: mediaId,
                leaseId,
                expiresInSeconds: 60,
              },
            },
          ];
        }
        return [{ result: asset }];
      },
    }),
    {
      async readGrant(_key, mime, expiry) {
        assert.equal(build, 11);
        assert.equal(mime, 'image/jpeg');
        assert.equal(expiry, 60);
        return storageUrl;
      },
      async readDerivative(_key, range) {
        assert.equal(build, 12);
        assert.equal(range, 'bytes=0-3');
        return {
          stream: Readable.from(['test']),
          bytes: 4,
          contentRange: 'bytes 0-3/8',
        };
      },
    },
  );
  const onboarding = new OnboardingDrafts(() => ({
    async $queryRaw(strings, ...args) {
      assert.match(strings.join(' '), /profile_privacy_presence/);
      const mutation = args[5] === null ? null : JSON.parse(args[5]);
      if (mutation) {
        assert.equal(mutation.revision, privacyRevision);
        storedOutgoing = mutation.resultsIdentityOnly ?? storedOutgoing;
        privacyRevision++;
      }
      return [
        {
          result: {
            outcome: 'ok',
            revision: privacyRevision,
            resultsIdentityOnly: storedOutgoing,
          },
        },
      ];
    },
  }));
  const module = await Test.createTestingModule({
    controllers: [AuthController],
    providers: [
      {
        provide: AUTHENTICATION,
        useValue: {
          policy: authConfiguration(fixtureConfig),
          profileMedia: media,
          onboarding,
          sessions: {
            async onboardingOwner(access) {
              assert.equal(access, token);
              return member;
            },
          },
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication(new FoundationAdapter(), {
    logger: false,
  });
  app.useGlobalFilters(new HttpErrorFilter());
  try {
    await app.init();
    const http = app.getHttpAdapter().getInstance();
    const headers = { authorization: 'Bearer ' + token };
    const privacy = await http.inject({
      url: '/auth/onboarding/privacy',
      headers,
    });
    assert.equal(privacy.statusCode, 200);
    assert.equal(privacy.json().resultsIdentityOnly, storedOutgoing);
    const mutation = {
      version: 1,
      revision: privacy.json().revision,
      operationId: randomUUID(),
      mode: 'standard',
      verifiedOnly: false,
      paused: false,
      shown: [],
      ...(build === 12 ? { resultsIdentityOnly: true } : {}),
    };
    const saved = await http.inject({
      method: 'POST',
      url: '/auth/onboarding/privacy',
      headers,
      payload: mutation,
    });
    assert.equal(saved.statusCode, 200);
    assert.equal(
      saved.json().resultsIdentityOnly,
      build === 12 || privacy.json().resultsIdentityOnly,
    );
    const grant = await http.inject({
      method: 'POST',
      url: '/auth/discovery/media',
      headers,
      payload: { memberId, mediaId },
    });
    assert.equal(grant.statusCode, 200);
    assert.deepEqual(grant.json(), {
      id: mediaId,
      url: build === 11 ? storageUrl : contentPath,
      expiresInSeconds: 60,
    });
    if (build === 12) {
      const content = await http.inject({
        url: contentPath,
        headers: { ...headers, range: 'bytes=0-3' },
      });
      assert.equal(content.statusCode, 206);
      assert.equal(content.headers['cache-control'], 'private, no-store');
      assert.equal(content.headers['content-range'], 'bytes 0-3/8');
      assert.equal(content.body, 'test');
    }
  } finally {
    await app.close();
    await media.onApplicationShutdown();
  }
}

await exerciseRuntime(legacy, 11);
await exerciseRuntime(candidate, 12);
await exerciseRuntime(legacy, 11);
assert.equal(authorizations, 4);
assert.equal(privacyRevision, 3);
assert.equal(storedOutgoing, true);
process.stdout.write(
  'Build 11 → Build 12 → Build 11 HTTP media and privacy contract rehearsal passed.\n',
);
