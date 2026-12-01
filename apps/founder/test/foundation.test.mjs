import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server.js';
import { founderConfig, localAddress } from '../src/config/founder.ts';
import { securityHeaders } from '../src/config/security.ts';
import { proxy } from '../src/proxy.ts';

test('Founder Center only accepts the approved loopback endpoint', () => {
  assert.equal(founderConfig.address.origin, 'http://127.0.0.1:3200');
  assert.throws(() => localAddress('0.0.0.0', 3200));
  assert.throws(() => localAddress('127.0.0.1', 3201));
  assert.equal(founderConfig.backend, 'disconnected');
  assert.equal(founderConfig.admin, 'unavailable');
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

test('localhost browser navigation preserves the canonical staff origin', () => {
  const request = (host, method = 'GET') =>
    new NextRequest(`http://${host}/example?tab=1`, {
      headers: { host },
      method,
    });
  const response = proxy(request('localhost:3200'));
  assert.equal(response.status, 307);
  assert.equal(
    response.headers.get('location'),
    'http://127.0.0.1:3200/example?tab=1',
  );
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(
    proxy(request('localhost:3200', 'POST')).headers.get('location'),
    null,
  );
  assert.equal(proxy(request('127.0.0.1:3200')).headers.get('location'), null);
  assert.equal(
    proxy(request('localhost.example:3200')).headers.get('location'),
    null,
  );
});
