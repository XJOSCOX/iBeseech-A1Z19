import 'reflect-metadata';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL, URL } from 'node:url';
import { Test } from '@nestjs/testing';
import { fixtureConfig } from './password-fixture.mjs';

const candidate = new URL('../../dist/', import.meta.url).href;
const sessionToken = 'x'.repeat(80);

export async function verifyLocationRollout({
  legacyDirectory,
  sql,
  owner,
  location,
  effectiveOrigin,
}) {
  const baseline = pathToFileURL(resolve(legacyDirectory) + '/').href;
  for (const [directory, build] of [
    [baseline, 12],
    [candidate, 13],
    [baseline, 12],
    [candidate, 13],
  ]) {
    const [
      { AuthController, AUTHENTICATION },
      { authConfiguration },
      { OnboardingDrafts },
      { FoundationAdapter },
      { HttpErrorFilter },
      { versionPayload },
    ] = await Promise.all(
      [
        'auth/auth-controller.js',
        'auth/auth-policy.js',
        'auth/onboarding-drafts.js',
        'common/errors/foundation-adapter.js',
        'common/errors/http-error-handler.js',
        'version.js',
      ].map((path) => import(new URL(path, directory).href)),
    );
    assert.equal(
      versionPayload({ environment: 'local', name: 'iBeseech' }, {}).build,
      build,
    );
    const onboarding = new OnboardingDrafts(
      () => ({
        async $queryRaw(parts, ...values) {
          const literal = (value) => {
            if (
              value === null ||
              typeof value === 'boolean' ||
              typeof value === 'number'
            )
              return String(value);
            assert.equal(typeof value, 'string');
            return "'" + value.replaceAll("'", "''") + "'";
          };
          const query = parts.reduce(
            (text, part, index) =>
              text + (index ? literal(values[index - 1]) : '') + part,
            '',
          );
          assert.match(query.trim(), /^SELECT (CASE WHEN|ibeseech\.)/);
          return [{ result: JSON.parse(sql(query)) }];
        },
      }),
      location,
    );
    const testing = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AUTHENTICATION,
          useValue: {
            policy: authConfiguration(fixtureConfig),
            onboarding,
            sessions: {
              async onboardingOwner(access) {
                assert.equal(access, sessionToken);
                return owner;
              },
            },
          },
        },
      ],
    }).compile();
    const app = testing.createNestApplication(new FoundationAdapter(), {
      logger: false,
    });
    app.useGlobalFilters(new HttpErrorFilter());
    try {
      await app.init();
      const http = app.getHttpAdapter().getInstance();
      const headers = {
        authorization: 'Bearer ' + sessionToken,
        'x-ibeseech-profile-catalog': '2',
      };
      const legacyPreferences = await http.inject({
        url: '/auth/onboarding/preferences',
        headers,
      });
      assert.equal(legacyPreferences.statusCode, 200);
      assert.ok(legacyPreferences.json().deviceCity?.label);
      assert.ok(legacyPreferences.json().deviceCity.expiresAt);
      const legacyReview = await http.inject({
        url: '/auth/onboarding/review',
        headers,
      });
      assert.equal(legacyReview.statusCode, 200);
      assert.equal(legacyReview.json().locationManagement, undefined);
      const modern = { ...headers, 'x-ibeseech-location-management': '2' };
      const updatedSettings = await http.inject({
        url: '/auth/member/location',
        headers: modern,
      });
      assert.equal(updatedSettings.statusCode, build === 13 ? 200 : 404);
      if (build === 13) {
        assert.deepEqual(
          updatedSettings.json().location.dating,
          effectiveOrigin(),
        );
        const upgradedReview = await http.inject({
          url: '/auth/onboarding/review',
          headers: modern,
        });
        assert.equal(upgradedReview.statusCode, 200);
        assert.deepEqual(
          upgradedReview.json().locationManagement.dating,
          effectiveOrigin(),
        );
      }
      assert.equal(effectiveOrigin().kind, 'home');
    } finally {
      await app.close();
    }
  }
}
