import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, request } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { RealtimeGateway } = await import(
  pathToFileURL(resolve('.tmp/rt4-build18/apps/api/dist/realtime/gateway.js'))
    .href
);
import { test } from 'node:test';

const endpoints = ['api-dev.ibeseech.com', 'ibeseech-api-dev.onrender.com'];
test('exact Build 18 blocks hosted upgrades before valid fixture session verification in approved shared mode', async (t) => {
  const server = createServer((_req, res) => res.end('rest'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let verifiedSessions = 0;
  let claims = 0;
  const auth = {
    sharedDevelopmentBudget: true,
    sessions: {
      onboardingOwner: async (token) => {
        assert.equal(token, 'valid-local-fixture');
        verifiedSessions++;
        return {
          id: 'session',
          accountId: 'member',
          accessDigest: 'isolated-digest',
        };
      },
    },
  };
  const store = {
    connect: async () => {
      claims++;
      return null;
    },
    sweep: async () => undefined,
    scan: async () => [],
    claim: async () => [],
  };
  const gateway = new RealtimeGateway(server, auth, store, 24, true, {
    wait: () => 30000,
  });
  t.after(async () => {
    await gateway.close();
    await new Promise((resolve) => server.close(resolve));
  });
  for (const host of endpoints) {
    const status = await new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path: '/auth/realtime',
          headers: {
            Host: host,
            Connection: 'Upgrade',
            Upgrade: 'websocket',
            'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
            'Sec-WebSocket-Version': '13',
            'Sec-WebSocket-Protocol': 'ibeseech.rt.v1',
            'X-Forwarded-Proto': 'https',
            Authorization: 'Bearer valid-local-fixture',
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.once('upgrade', (_, socket) => {
        socket.destroy();
        reject(new Error('Unexpected fixture upgrade'));
      });
      req.once('error', reject);
      req.end();
    });
    assert.equal(status, 403);
  }
  assert.equal(verifiedSessions, 0);
  assert.equal(claims, 0);
});
