import assert from 'node:assert/strict';
import test from 'node:test';
import {
  founderConfig,
  founderLoopbackOrigin,
  localAddress,
} from '../src/config/founder.ts';
import { securityHeaders } from '../src/config/security.ts';
import { visibleNavigation } from '../src/config/navigation.ts';

test('Founder Center only accepts the approved loopback endpoint', () => {
  assert.equal(founderConfig.address.origin, 'http://127.0.0.1:3200');
  assert.throws(() => localAddress('0.0.0.0', 3200));
  assert.throws(() => localAddress('127.0.0.1', 3201));
  assert.equal(founderConfig.backend, 'disconnected');
  assert.equal(founderConfig.admin, 'unavailable');
});

test('navigation exposes only permitted implemented destinations', () => {
  assert.deepEqual(
    visibleNavigation([
      'members',
      'account',
      'settings',
      'verification',
      'events',
      'moderation',
    ]).map(({ slug }) => slug),
    ['members', 'account'],
  );
  assert.deepEqual(visibleNavigation([]), []);
});

test('security headers restrict browser origins and scope live reload to development', () => {
  const production = Object.fromEntries(
    securityHeaders(false).map(({ key, value }) => [key, value]),
  );
  const development = securityHeaders(true).find(
    ({ key }) => key === 'Content-Security-Policy',
  );
  assert.equal(production['X-Frame-Options'], 'DENY');
  assert.match(production['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.match(production['Content-Security-Policy'], /form-action 'none'/);
  assert.doesNotMatch(production['Content-Security-Policy'], /unsafe-eval|ws:/);
  assert.match(development.value, /ws:\/\/127\.0\.0\.1:3200/);
  assert.match(development.value, /'unsafe-eval'/);
});

test('each approved loopback host uses its own exact browser origin', () => {
  assert.equal(
    founderLoopbackOrigin('localhost:3200'),
    'http://localhost:3200',
  );
  assert.equal(
    founderLoopbackOrigin('127.0.0.1:3200'),
    'http://127.0.0.1:3200',
  );
  for (const host of [
    null,
    'localhost.example:3200',
    'localhost:3201',
    '127.0.0.1:3200, localhost:3200',
  ])
    assert.equal(founderLoopbackOrigin(host), undefined);
});
