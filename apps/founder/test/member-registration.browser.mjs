import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export async function verifyMemberAdministration(
  t,
  { gateway, founderSession, openStaff, browserKey, pool },
) {
  const founder = (operation, input) =>
    gateway.admin(founderSession, operation, input);
  const email = 'capacity-reviewer@fixture.invalid';
  const invite = await gateway.invite(founderSession, email, 'administrator');
  assert.ok(invite.ok);
  const { token } = await openStaff(email, invite.invitation, browserKey);
  const reviewer = (operation, input) => gateway.admin(token, operation, input);
  const staff = (await gateway.session(token)).staff;
  const account = (await pool.query('SELECT id FROM ibeseech.accounts')).rows[0]
    .id;
  const another = (
    await pool.query(
      "INSERT INTO ibeseech.accounts(lifecycle) VALUES('SUSPENDED') RETURNING id",
    )
  ).rows[0].id;
  const reference = (
    await pool.query(`INSERT INTO ibeseech.legal_policy_references(policy_key,version,language,digest,kind)
    VALUES('fixture','1','en',repeat('a',64),'ACCEPTANCE') RETURNING id`)
  ).rows[0].id;
  await pool.query(
    "INSERT INTO ibeseech.required_legal_policies VALUES('fixture','en',$1)",
    [reference],
  );
  await pool.query(
    'UPDATE ibeseech.accounts SET eligible=true,onboarding_completed_at=clock_timestamp() WHERE id=$1',
    [account],
  );
  await pool.query(
    "INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_method) VALUES($1,'fixture-issuer','fixture-subject','PASSWORD')",
    [account],
  );
  await pool.query(
    'INSERT INTO ibeseech.legal_receipts(account_id,reference_id) VALUES($1,$2)',
    [account, reference],
  );
  await pool.query(`INSERT INTO ibeseech.admission_policy(id,enabled,password_enabled,operational_maximum,required_policy_keys,environment)
    VALUES(true,true,true,4,ARRAY['fixture'],'local')
    ON CONFLICT(id) DO UPDATE SET enabled=true,password_enabled=true,operational_maximum=4,required_policy_keys=ARRAY['fixture'],environment='local'`);

  await t.test(
    'scoped directory, conflict isolation and minimum member fields',
    async () => {
      assert.equal((await reviewer('member.list')).ok, false);
      const resource = randomUUID();
      await pool.query(
        "INSERT INTO ibeseech.authorization_resources(id,environment,scope_kind,scope_id,owner_account_id,assigned_staff_id) VALUES($1,'local','resource',$1,$2,$3)",
        [resource, account, staff],
      );
      assert.equal(
        (
          await founder('grant.issue', {
            id: staff,
            capability: 'member.view',
            scope: 'resource',
            scopeId: resource,
          })
        ).ok,
        true,
      );
      const list = await reviewer('member.list');
      assert.deepEqual(
        list.rows.map((row) => row.id),
        [account],
      );
      assert.equal(
        (await reviewer('member.detail', { id: another })).ok,
        false,
      );
      const detail = await reviewer('member.detail', { id: account });
      assert.deepEqual(Object.keys(detail.member).sort(), [
        'eligible',
        'id',
        'onboardingCompletedAt',
        'onboardingStatus',
        'registeredAt',
        'status',
      ]);
      assert.equal(detail.member.onboardingStatus, 'complete');
      assert.equal(
        (await reviewer('member.identity', { id: account })).ok,
        false,
      );
      const audit = await pool.query(
        "SELECT outcome,before_state,after_state FROM ibeseech.authorization_audit WHERE object_id=$1 AND operation='member.onboarding.status'",
        [account],
      );
      assert.deepEqual(audit.rows, [
        { outcome: 'allowed', before_state: null, after_state: null },
      ]);
      assert.deepEqual(
        (
          await founder('member.list', {
            status: 'SUSPENDED',
            query: another.slice(0, 8),
          })
        ).rows.map((row) => row.id),
        [another],
      );
      await pool.query(
        "INSERT INTO ibeseech.authorization_conflicts VALUES('local',$1,$2)",
        [resource, staff],
      );
      assert.equal(
        (await reviewer('member.detail', { id: account })).ok,
        false,
      );
    },
  );

  await t.test(
    'only a recent Founder can open and audit individual member identity',
    async () => {
      const identity = (
        await pool.query(
          `INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_method)
         VALUES($1,'https://fixture.supabase.co/auth/v1','4d5e5fa1-4524-4f7f-8207-52bdc52992c6','PASSWORD') RETURNING id`,
          [another],
        )
      ).rows[0].id;
      const signIn = new Date('2025-01-02T03:04:05.000Z');
      await pool.query(
        `INSERT INTO ibeseech.account_sessions(account_id,identity_id,provider_session_id,original_method,environment,state,created_at,revoked_at)
       VALUES($1,$2,'fixture-member-identity','PASSWORD','local','REVOKED',$3,now())`,
        [another, identity, signIn],
      );
      await pool.query(
        `WITH profile AS (
         INSERT INTO ibeseech.member_profiles(account_id) VALUES($1) RETURNING id
       ) INSERT INTO ibeseech.onboarding_drafts(profile_id,revision,requirements_version,answers)
       SELECT id,1,1,'{"firstName":"Fixture Member","biography":"Private fixture answer"}' FROM profile`,
        [another],
      );
      assert.equal(
        (await reviewer('member.identity', { id: another })).ok,
        false,
      );
      const result = await founder('member.identity', {
        id: another,
        subject: 'ignored',
      });
      assert.equal(result.ok, true);
      assert.equal(result.name, 'Fixture Member');
      assert.equal(result.email, 'member@example.invalid');
      assert.equal(
        new Date(result.lastSignInAt).toISOString(),
        signIn.toISOString(),
      );
      assert.ok(result.remainingMs > 0 && result.remainingMs <= 300_000);
      assert.deepEqual(Object.keys(result).sort(), [
        'email',
        'lastSignInAt',
        'name',
        'ok',
        'remainingMs',
      ]);
      const standard = await founder('member.detail', { id: another });
      assert.equal(Object.hasOwn(standard.member, 'email'), false);
      assert.equal(Object.hasOwn(standard.member, 'name'), false);
      const { rows: audit } = await pool.query(
        `SELECT outcome,before_state,after_state FROM ibeseech.authorization_audit
       WHERE operation='member.identity.view' AND object_id=$1`,
        [another],
      );
      assert.deepEqual(audit, [
        { outcome: 'allowed', before_state: null, after_state: null },
      ]);
      const founderId = (await gateway.session(founderSession)).staff;
      const conflicting = randomUUID();
      await pool.query(
        `INSERT INTO ibeseech.authorization_resources(id,environment,scope_kind,scope_id,owner_account_id)
         VALUES($1,'local','resource',$1,$2)`,
        [conflicting, another],
      );
      await pool.query(
        "INSERT INTO ibeseech.authorization_conflicts VALUES('local',$1,$2)",
        [conflicting, founderId],
      );
      try {
        assert.equal(
          (await founder('member.identity', { id: another })).ok,
          false,
        );
      } finally {
        await pool.query(
          'DELETE FROM ibeseech.authorization_conflicts WHERE resource_id=$1',
          [conflicting],
        );
        await pool.query(
          'DELETE FROM ibeseech.authorization_resources WHERE id=$1',
          [conflicting],
        );
      }
    },
  );

  await t.test(
    'independent publication serializes with admission, preserves sign-in and rejects stale proposals',
    async () => {
      assert.equal((await reviewer('registration.status')).ok, false);
      assert.equal(
        (
          await founder('grant.issue', {
            id: staff,
            capability: 'registration.capacity.approve',
            scope: 'global',
          })
        ).ok,
        true,
      );
      const before = await founder('registration.status');
      assert.equal(before.environmentMaximum, 4);
      assert.equal(before.slots, 2);
      assert.equal(before.effectiveOpen, true);
      assert.equal(
        (await founder('registration.preview', { enabled: true, maximum: 5 }))
          .ok,
        false,
      );
      const lower = {
        enabled: false,
        maximum: 1,
        revision: before.policy.revision,
      };
      const preview = await founder('registration.preview', lower);
      assert.equal(preview.overCapacity, true);
      assert.equal(preview.slots, 0);
      assert.equal((await founder('registration.propose', lower)).ok, true);
      const id = (await founder('registration.proposals')).rows[0].id;
      assert.equal(
        (await founder('registration.propose', { ...lower, maximum: 0 })).ok,
        true,
      );
      const stale = (await founder('registration.proposals')).rows.find(
        (row) => row.id !== id,
      ).id;
      assert.equal((await founder('registration.approve', { id })).ok, false);
      assert.equal((await founder('registration.publish', { id })).ok, false);
      assert.equal((await reviewer('registration.approve', { id })).ok, true);
      assert.equal((await reviewer('registration.publish', { id })).ok, false);
      const lock = await pool.connect();
      const attempt = randomUUID();
      const binding = 'v1.' + 'a'.repeat(64);
      const evidence = JSON.stringify([
        {
          policyKey: 'fixture',
          referenceId: reference,
          version: '1',
          digest: 'a'.repeat(64),
          kind: 'ACCEPTANCE',
        },
      ]);
      try {
        await lock.query('BEGIN');
        const reservation = await lock.query(
          "SELECT ibeseech.reserve_registration('local',4,$1,$2,'en',$3) AS status",
          [attempt, binding, evidence],
        );
        assert.equal(reservation.rows[0].status, 'reserved');
        let finished = false;
        const publish = founder('registration.publish', { id }).finally(() => {
          finished = true;
        });
        await delay(120);
        assert.equal(finished, false);
        await lock.query('COMMIT');
        assert.equal((await publish).ok, true);
      } finally {
        await lock.query('ROLLBACK');
        lock.release();
      }
      await pool.query(
        "SELECT ibeseech.finish_registration('local',4,$1,$2,'en',$3,'verified','fixture-issuer','new-fixture-subject')",
        [attempt, binding, evidence],
      );
      assert.equal(
        (
          await pool.query(
            'SELECT state FROM ibeseech.registration_attempts WHERE id=$1',
            [attempt],
          )
        ).rows[0].state,
        'reconcile',
      );
      assert.equal(
        (await reviewer('registration.approve', { id: stale })).ok,
        false,
      );
      const after = await founder('registration.status');
      assert.equal(after.overCapacity, true);
      assert.equal(after.effectiveOpen, false);
      assert.equal(after.admitted, 2);
      assert.equal(after.policy.operationalMaximum, 1);
      assert.equal(
        (
          await pool.query(
            "SELECT ibeseech.find_password_account('local','fixture-issuer','fixture-subject') AS id",
          )
        ).rows[0].id,
        account,
      );
      const history = await founder('registration.history');
      assert.equal(history.rows[0].before.operationalMaximum, 4);
      assert.equal(history.rows[0].after.operationalMaximum, 1);
      const restore = {
        enabled: true,
        maximum: 4,
        revision: after.policy.revision,
      };
      assert.equal((await founder('registration.propose', restore)).ok, true);
      const reopen = (await founder('registration.proposals')).rows[0].id;
      assert.equal(
        (await reviewer('registration.approve', { id: reopen })).ok,
        true,
      );
      assert.equal(
        (await founder('registration.publish', { id: reopen })).ok,
        true,
      );
      assert.equal((await founder('registration.status')).effectiveOpen, true);
      assert.equal((await founder('audit.verify')).verified, true);
    },
  );
}

export async function verifyMemberScreens(page, origin) {
  await page.goto(origin + '/members');
  await page.getByRole('heading', { name: 'Member directory' }).waitFor();
  await page.getByRole('columnheader', { name: 'Registered' }).waitFor();
  await page.getByRole('columnheader', { name: 'Onboarding' }).waitFor();
  await page.getByRole('columnheader', { name: 'Eligible' }).waitFor();
  const viewport = page.viewportSize();
  assert.ok(viewport);
  const filterButton = page.getByRole('button', { name: /^Filters/ });
  const statuses = page.getByRole('group', { name: 'Account status' });
  const table = page.getByRole('table');
  assert.equal(await filterButton.getAttribute('aria-expanded'), 'false');
  assert.equal(await statuses.count(), 0);
  const before = await table.boundingBox();
  await filterButton.click();
  const dropdown = await statuses.boundingBox();
  assert.ok(dropdown && dropdown.width <= 220);
  assert.equal((await table.boundingBox())?.y, before?.y);
  await page.keyboard.press('Escape');
  assert.equal(await statuses.count(), 0);
  await page.setViewportSize({ width: 320, height: 780 });
  const member = page.getByRole('button', { name: /^View member / }).first();
  const accountId = await member.innerText();
  await page.getByLabel('Account ID', { exact: true }).fill(accountId);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page
    .getByRole('button', { name: 'View member ' + accountId, exact: true })
    .waitFor();
  await filterButton.click();
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.window.innerWidth,
    ),
  );
  await statuses.getByRole('button', { name: 'Active', exact: true }).click();
  await page.getByRole('button', { name: /^Filters.*Active/ }).waitFor();
  assert.equal(await filterButton.getAttribute('aria-expanded'), 'false');
  assert.equal(
    await page.getByLabel('Account ID', { exact: true }).inputValue(),
    accountId,
  );
  await filterButton.click();
  await statuses
    .getByRole('button', { name: 'Active', exact: true, pressed: true })
    .waitFor();
  await page.getByRole('heading', { name: 'Member directory' }).click();
  assert.equal(await statuses.count(), 0);
  await filterButton.click();
  await statuses
    .getByRole('button', { name: 'All statuses', exact: true })
    .click();
  await page.getByRole('button', { name: 'Filters', exact: true }).waitFor();
  await page
    .getByRole('button', { name: /^View member / })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Member details' }).waitFor();
  const identity = page.getByRole('region', {
    name: 'Member identity',
    exact: true,
  });
  await identity.getByText('Profile name', { exact: true }).waitFor();
  await identity.getByText('Last sign-in', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Account record' }).waitFor();
  await page.getByText('Onboarding completed', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Administrative history' }).waitFor();
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.window.innerWidth,
    ),
  );
  await page.getByRole('button', { name: 'Back to members' }).click();
  await page.setViewportSize(viewport);
  await page.getByRole('columnheader', { name: 'Registered' }).waitFor();
  await page.goto(origin + '/configuration');
  const registrationTabs = page.getByRole('tablist', {
    name: 'Registration sections',
  });
  const currentPolicy = page.getByRole('tabpanel', { name: 'Current policy' });
  await currentPolicy
    .getByText('Environment ceiling', { exact: true })
    .waitFor();
  await currentPolicy.getByText('Available slots', { exact: true }).waitFor();
  await registrationTabs
    .getByRole('tab', { name: 'Current policy' })
    .press('ArrowRight');
  const proposals = page.getByRole('tabpanel', { name: 'Proposals' });
  const capacity = proposals.getByLabel('Proposed operational capacity');
  await capacity.fill('2');
  await registrationTabs.getByRole('tab', { name: 'Policy history' }).click();
  await page
    .getByRole('tabpanel', { name: 'Policy history' })
    .getByRole('columnheader', { name: 'Published' })
    .waitFor();
  await registrationTabs.getByRole('tab', { name: 'Proposals' }).click();
  assert.equal(await capacity.inputValue(), '2');
  await page.getByRole('button', { name: 'Review change' }).click();
  await page.getByRole('heading', { name: 'Projected impact' }).waitFor();
  await page.setViewportSize({ width: 320, height: 850 });
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.window.innerWidth,
    ),
  );
  await page.setViewportSize(viewport);
  await page
    .getByRole('button', { name: 'Submit for independent approval' })
    .click();
  await page.getByRole('dialog').waitFor();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm' })
    .click();
  await page
    .getByRole('cell', { name: 'Pending review', exact: true })
    .waitFor();
  await registrationTabs.getByRole('tab', { name: 'Policy history' }).click();
  await page.getByRole('columnheader', { name: 'Published' }).waitFor();
}
