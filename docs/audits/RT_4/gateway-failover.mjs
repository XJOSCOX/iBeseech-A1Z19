import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

async function eventually(check, description, max = 8000) {
  const until = performance.now() + max;
  while (performance.now() < until) {
    const value = check();
    if (value) return value;
    await delay(80);
  }
  throw new Error(description);
}

async function subscribe(port, certificate, access) {
  const socket = new WebSocket(
    'wss://127.0.0.1:' + port + '/auth/realtime',
    'ibeseech.rt.v1',
    {
      ca: certificate,
      headers: { authorization: 'Bearer ' + access },
      handshakeTimeout: 4000,
    },
  );
  const frames = [];
  socket.on('message', (raw) => frames.push(JSON.parse(raw)));
  socket.on('error', () => undefined);
  try {
    await eventually(
      () => frames.some((frame) => frame.type === 'welcome'),
      'Expected the approved gateway welcome.',
    );
    socket.send(
      JSON.stringify({
        v: 1,
        kind: 'control',
        type: 'subscribe',
        scope: 'sync',
      }),
    );
    await eventually(
      () => frames.some((frame) => frame.type === 'subscribed'),
      'Expected the protected Discovery subscription.',
    );
    return {
      socket,
      frames,
      waitForHint: (previous = 0, limit = 8000) =>
        eventually(
          () =>
            frames.filter((frame) => frame.type === 'resync.required').length >
            previous,
          'Expected a generic Discovery invalidation.',
          limit,
        ),
      hints: () =>
        frames.filter((frame) => frame.type === 'resync.required').length,
    };
  } catch (error) {
    socket.terminate();
    throw error;
  }
}

function databaseWorker(container, sql, marker) {
  assert.match(container, /^[a-f0-9]{64}$/);
  const worker = spawn(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-XqAt',
      '-U',
      'postgres',
      '-d',
      'audit_schema',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    {
      windowsHide: true,
    },
  );
  const done = once(worker, 'exit').then(([status]) => assert.equal(status, 0));
  worker.stderr.resume();
  const ready = marker
    ? Promise.race([
        new Promise((resolve) =>
          worker.stdout.on('data', (data) => {
            if (data.toString().includes(marker)) resolve();
          }),
        ),
        done.then(() => {
          throw new Error('Independent database worker lock was not observed.');
        }),
      ])
    : done;
  worker.stdout.resume();
  worker.stdin.end('SET ROLE ibeseech_migrator;\n' + sql);
  return { ready, done };
}

export async function verifyIndependentGateways({
  owner,
  container,
  primary,
  secondary,
  certificate,
  viewer,
  outside,
  arrival,
  read,
  stopSecondary,
}) {
  const account = (id) => {
    assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    return "'" + id + "'";
  };
  const search = (access, scope = {}) =>
    read(
      primary,
      certificate,
      '/auth/discovery/query',
      {
        pageSize: 10,
        filters: {},
        live: true,
        ...scope,
      },
      access,
    );
  const active = [];
  try {
    const [left, right] = await Promise.all([
      subscribe(primary, certificate, viewer.access),
      subscribe(secondary, certificate, outside.access),
    ]);
    active.push(left.socket, right.socket);
    await eventually(
      () =>
        owner(
          'SELECT count(*) FROM ibeseech.rt_connection WHERE generation=discovery_generation AND lease_until>clock_timestamp();',
        ) === '2',
      'Both independent gateways must own live Discovery subscriptions.',
    );
    assert.deepEqual((await search(viewer.access)).body.items, []);
    const count = right.hints();
    owner(
      `UPDATE ibeseech.accounts SET onboarding_completed_at=now() WHERE id=${account(arrival)};`,
    );
    await left.waitForHint();
    assert.equal((await search(viewer.access)).body.items.length, 1);
    await delay(1200);
    assert.equal(right.hints(), count);
    const shape = left.frames.find((frame) => frame.type === 'resync.required');
    assert.deepEqual(Object.keys(shape).sort(), [
      'epoch',
      'kind',
      'stream',
      'type',
      'v',
    ]);

    const firstGeneration = owner(
      `SELECT c.generation FROM ibeseech.rt_connection c JOIN ibeseech.account_sessions s ON s.id=c.session_id WHERE s.account_id=${account(outside.account)};`,
    );
    const baseline = left.hints();
    const blocked = databaseWorker(
      container,
      "BEGIN; SELECT pg_advisory_xact_lock(30573,1); SELECT 'lock held'; SELECT pg_sleep(6); COMMIT;",
      'lock held',
    );
    await blocked.ready;
    const discovery = databaseWorker(
      container,
      `
      WITH next AS (INSERT INTO ibeseech.discovery_policy_versions(settings,previous_revision,reason)
        SELECT jsonb_set(ibeseech.discovery_effective_policy(v.revision),'{presence,onlineTimeoutSeconds}',
          to_jsonb((ibeseech.discovery_effective_policy(v.revision) #>> '{presence,onlineTimeoutSeconds}')::integer+1)),
          v.revision,'RT.4 synthetic concurrent publication'
        FROM ibeseech.discovery_policy_head h JOIN ibeseech.discovery_policy_versions v USING(revision) RETURNING revision)
      UPDATE ibeseech.discovery_policy_head h SET revision=next.revision FROM next;`,
    );
    const location = databaseWorker(
      container,
      `
      INSERT INTO ibeseech.location_policy_versions(environment,revision,settings,action)
        SELECT 'local',revision+1,jsonb_set(settings,'{recentEvidenceMinutes}',to_jsonb((settings->>'recentEvidenceMinutes')::integer+1)),'publish'
        FROM ibeseech.location_policy('local');`,
    );
    await Promise.all([discovery.done, location.done]);
    assert.equal(
      owner('SELECT count(*) FROM ibeseech.rt_discovery_change WHERE slot=0;'),
      '1',
    );
    const lost = once(right.socket, 'close', {
      signal: AbortSignal.timeout(5000),
    });
    await stopSecondary();
    await lost;
    await blocked.done;
    await left.waitForHint(baseline);
    assert.equal((await search(viewer.access)).body.items.length, 1);

    await eventually(
      () =>
        owner(
          `SELECT count(*) FROM ibeseech.rt_connection WHERE generation='${firstGeneration}' AND lease_until>clock_timestamp();`,
        ) === '0',
      'The lost worker lease must expire before reconnection.',
      18_000,
    );
    const recovered = await subscribe(primary, certificate, outside.access);
    active.push(recovered.socket);
    const resumed = await search(outside.access);
    assert.equal(resumed.status, 409);

    // Create paid viewing scope and then let it expire without any write at the deadline.
    const profile =
      '(SELECT id FROM ibeseech.member_profiles WHERE account_id=' +
      account(viewer.account) +
      ')';
    const previous = left.hints();
    owner(`UPDATE ibeseech.member_accepted_current
        SET coarse_cell=extensions.st_geogfromtext('POINT(-96.1 31.8)') WHERE profile_id=${profile};
      DELETE FROM ibeseech.device_dating_location WHERE profile_id=${profile};
      INSERT INTO ibeseech.discovery_entitlement_evidence(account_id,environment,tier,issuer,expires_at)
        VALUES(${account(viewer.account)},'local','gold','development_attestation',now()+interval '8 seconds');
      INSERT INTO ibeseech.discovery_selected_locations(profile_id,slot,version,city_id)
        VALUES(${profile},1,'audit-fixture',1);`);
    await left.waitForHint(previous);
    assert.equal(
      (await search(viewer.access, { selectedSlot: 1 })).body.items.length,
      1,
    );
    const beforeExpiry = left.hints();
    await eventually(
      () =>
        owner(`SELECT count(*) FROM ibeseech.discovery_entitlement_evidence
        WHERE account_id=${account(viewer.account)} AND expires_at>clock_timestamp();`) ===
        '0',
      'Paid fixture evidence must expire.',
      10_000,
    );
    await left.waitForHint(beforeExpiry);
    assert.equal(
      (await search(viewer.access, { selectedSlot: 1 })).status,
      400,
    );
    assert.deepEqual((await search(viewer.access)).body.items, []);
    return {
      independentGatewayProcesses: 2,
      ordinaryArrivalSignal: true,
      unrelatedRecipientSuppressed: true,
      pendingWorkSurvivedWorkerLoss: true,
      competingPolicyPublications: 2,
      staleWorkerLeaseExpired: true,
      reconnectAndAuthoritativeRead: true,
      explicitSlotExpirySignal: true,
    };
  } finally {
    for (const socket of active) socket.terminate();
  }
}
