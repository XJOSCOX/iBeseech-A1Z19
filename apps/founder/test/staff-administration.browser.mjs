import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyStaffAdministration(
  t,
  { gateway, founderSession, openStaff, browserKey },
) {
  const call = (op, input = {}) => gateway.admin(founderSession, op, input);
  const department = randomUUID();
  const invited = await gateway.invite(
    founderSession,
    'admin@fixture.invalid',
    'administrator',
    department,
  );
  assert.equal(invited.ok, true);
  const administrator = await openStaff(
    'admin@fixture.invalid',
    invited.invitation,
    browserKey,
  );
  const adminSession = administrator.token;
  const admin = (op, input = {}) => gateway.admin(adminSession, op, input);
  const staffId = (await gateway.session(adminSession)).staff;
  const extra = await gateway.invite(
    founderSession,
    'review@fixture.invalid',
    'reviewer',
    department,
  );
  assert.equal(extra.ok, true);
  const reviewer = await openStaff(
    'review@fixture.invalid',
    extra.invitation,
    browserKey,
  );
  const reviewerId = (await gateway.session(reviewer.token)).staff;

  await t.test(
    'scoped search, delegated administration and immediate staff revocation',
    async () => {
      const [listed] = (
        await call('staff.list', {
          query: 'admin@fixture.invalid',
        })
      ).rows;
      assert.equal(listed.id, staffId);
      assert.equal(listed.name, 'Fixture staff');
      assert.equal(listed.email, 'admin@fixture.invalid');
      assert.ok(Number.isFinite(Date.parse(listed.lastSignInAt)));
      assert.equal(Object.hasOwn(listed, 'contactSealed'), false);
      assert.equal((await admin('staff.detail', { id: reviewerId })).ok, false);
      assert.equal(
        (
          await call('grant.issue', {
            id: staffId,
            capability: 'staff.effective.view',
            scope: 'department',
            scopeId: department,
          })
        ).ok,
        true,
      );
      const readOnly = await admin('staff.detail', { id: reviewerId });
      assert.equal(readOnly.ok, true);
      for (const field of ['name', 'email', 'lastSignInAt', 'contactSealed'])
        assert.equal(Object.hasOwn(readOnly.staff, field), false);
      assert.equal(
        (await admin('staff.role', { id: staffId, role: 'administrator' })).ok,
        false,
      );
      assert.equal(
        (
          await admin('grant.issue', {
            id: reviewerId,
            capability: 'audit.records.view',
            scope: 'global',
          })
        ).ok,
        false,
      );
      assert.equal(
        (
          await call('grant.issue', {
            id: staffId,
            capability: 'security.session.revoke',
            scope: 'department',
            scopeId: department,
          })
        ).ok,
        true,
      );
      assert.equal(
        (await admin('staff.sessions', { id: reviewerId })).ok,
        true,
      );
      assert.equal((await gateway.session(reviewer.token)).ok, false);
      assert.equal(
        (await call('staff.role', { id: reviewerId, role: 'moderator' })).ok,
        true,
      );
      assert.equal((await call('staff.disable', { id: reviewerId })).ok, true);
      assert.equal((await call('staff.enable', { id: reviewerId })).ok, true);
    },
  );

  await t.test(
    'independent package review, publication, versioning and multiple assignments',
    async () => {
      const before = await call('packages.list');
      assert.equal(before.rows.filter((row) => row.predefined).length, 15);
      assert.equal(
        (await call('catalog')).rows.find(
          (row) => row.id === 'finance.refund.authorize',
        )?.enabled,
        false,
      );
      assert.equal(
        (
          await call('grant.issue', {
            id: reviewerId,
            capability: 'finance.refund.authorize',
            scope: 'global',
          })
        ).ok,
        false,
      );
      assert.equal(
        (
          await call('grant.issue', {
            id: staffId,
            capability: 'staff.package.approve',
            scope: 'global',
          })
        ).ok,
        true,
      );
      const created = await call('package.draft', {
        key: 'custom-fixture-review',
        capabilities: ['audit.records.view'],
      });
      assert.equal(created.ok, true);
      const row = (await call('packages.list', { query: 'fixture-review' }))
        .rows[0];
      const v = (await call('package.detail', { id: row.id })).versions[0];
      const input = { id: row.id, version: v.id };
      assert.equal((await call('package.approve', input)).ok, false);
      assert.equal((await call('package.publish', input)).ok, false);
      assert.equal((await admin('package.approve', input)).ok, true);
      assert.equal((await admin('package.publish', input)).ok, false);
      assert.equal((await call('package.publish', input)).ok, true);
      const auditor = before.rows.find((item) => item.key === 'auditor');
      assert.equal(
        (
          await call('package.draft', {
            id: auditor.id,
            capabilities: ['audit.records.view'],
          })
        ).ok,
        true,
      );
      const auditV = (await call('package.detail', { id: auditor.id }))
        .versions[0];
      assert.equal(
        (await admin('package.approve', { id: auditor.id, version: auditV.id }))
          .ok,
        true,
      );
      assert.equal(
        (await call('package.publish', { id: auditor.id, version: auditV.id }))
          .ok,
        true,
      );
      for (const version of [v.id, auditV.id])
        assert.equal(
          (
            await call('grant.issue', {
              id: reviewerId,
              version,
              scope: 'global',
            })
          ).ok,
          true,
        );
      const next = (await call('staff.detail', { id: reviewerId })).effective;
      assert.equal(
        next.filter((grant) => grant.capability === 'audit.records.view')
          .length,
        2,
      );
      assert.equal(
        (await call('package.detail', { id: row.id })).pinnedStaff,
        1,
      );
      assert.equal(
        (
          await call('package.duplicate', {
            ...input,
            key: 'custom-fixture-copy',
          })
        ).ok,
        true,
      );
      assert.equal((await call('package.disable', { id: row.id })).ok, true);
      const remaining = (await call('staff.detail', { id: reviewerId }))
        .effective;
      assert.equal(
        remaining.filter((grant) => grant.capability === 'audit.records.view')
          .length,
        1,
      );
      assert.equal((await call('package.archive', { id: row.id })).ok, true);
      const detail = await call('staff.detail', { id: reviewerId });
      const grant = detail.grants.find((item) => item.version === auditV.id);
      assert.equal((await call('grant.revoke', { id: grant.id })).ok, true);
      assert.deepEqual(
        (await call('staff.detail', { id: reviewerId })).effective,
        [],
      );
      assert.equal((await call('audit.verify')).verified, true);
      assert.ok(
        (
          await call('audit.list', {
            query: 'staff.package',
            status: 'applied',
          })
        ).rows.length >= 1,
      );
    },
  );
}

export async function verifyAdminScreens(page, origin) {
  await page.goto(origin + '/staff');
  await page
    .getByRole('heading', { name: 'Staff directory', exact: true })
    .waitFor();
  await page.getByRole('heading', { name: 'Staff accounts' }).waitFor();
  const tabs = page.getByRole('tablist', { name: 'Staff directory views' });
  const directoryTab = tabs.getByRole('tab', {
    name: 'Directory',
    selected: true,
  });
  await directoryTab.waitFor();
  await page
    .getByLabel('Staff ID, role, or exact email')
    .fill('admin@fixture.invalid');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page
    .getByRole('table')
    .getByText('administrator', { exact: true })
    .waitFor();
  await page.getByRole('columnheader', { name: 'Enrolled' }).waitFor();
  await page.getByRole('columnheader', { name: 'Access expires' }).waitFor();
  await page.getByRole('columnheader', { name: 'Last sign-in' }).waitFor();
  const table = page.getByRole('table');
  await table.getByText('Fixture staff', { exact: true }).waitFor();
  await table.getByText('admin@fixture.invalid', { exact: true }).waitFor();
  const viewport = page.viewportSize();
  assert.ok(viewport);
  await page.setViewportSize({ width: 320, height: 780 });
  await directoryTab.press('ArrowRight');
  const permissions = page.getByRole('tabpanel', { name: 'Permissions' });
  await permissions
    .getByRole('heading', { name: 'Permission catalog' })
    .waitFor();
  await permissions
    .getByRole('columnheader', { name: 'Authentication' })
    .waitFor();
  assert.equal(
    await page.getByRole('heading', { name: 'Staff accounts' }).count(),
    0,
  );
  await tabs
    .getByRole('tab', { name: 'Permissions', selected: true })
    .press('Home');
  assert.equal(
    await page.getByLabel('Staff ID, role, or exact email').inputValue(),
    'admin@fixture.invalid',
  );
  await page.getByRole('button', { name: /^View staff account / }).click();
  await page
    .getByRole('heading', { name: 'Staff account', exact: true })
    .waitFor();
  await page
    .getByRole('heading', { name: 'Staff record', exact: true })
    .waitFor();
  await page.getByText('Effective permissions', { exact: true }).waitFor();
  await page.getByText('admin@fixture.invalid', { exact: true }).waitFor();
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.window.innerWidth,
    ),
  );
  await page.getByRole('button', { name: 'Back to staff directory' }).click();
  assert.equal(
    await page.getByLabel('Staff ID, role, or exact email').inputValue(),
    'admin@fixture.invalid',
  );
  await page.setViewportSize(viewport);
  await page
    .getByRole('navigation', { name: 'Administration Center navigation' })
    .getByRole('link', { name: 'Invitations', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Invitation history' }).waitFor();
  const invitationTabs = page.getByRole('tablist', {
    name: 'Invitations views',
  });
  await invitationTabs.getByRole('tab', { name: 'Applications' }).click();
  await page.getByRole('heading', { name: 'Staff applications' }).waitFor();
  assert.equal(
    await page.getByRole('heading', { name: 'Invitation history' }).count(),
    0,
  );
  await invitationTabs.getByRole('tab', { name: 'Capacity' }).click();
  await page
    .getByRole('heading', { name: 'Staff registration and capacity' })
    .waitFor();
  await page
    .getByRole('button', { name: 'Create invitation', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Create invitation' });
  await dialog.getByLabel('Staff email').fill('browser@fixture.invalid');
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByText('Share this code privately', { exact: false }).waitFor();
  await invitationTabs
    .getByRole('tab', { name: 'History', selected: true })
    .waitFor();
  await page.evaluate(() => {
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (value) => {
          if (
            value !==
            globalThis.document.querySelector('.admin-invitation-code code')
              ?.textContent
          )
            return Promise.reject(new Error('Unexpected invitation code.'));
          return Promise.resolve();
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copy code', exact: true }).click();
  await page.getByText('Invitation code copied.', { exact: true }).waitFor();
  await page.setViewportSize({ width: 320, height: 780 });
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.window.innerWidth,
    ),
  );
  await page.setViewportSize(viewport);
  await page.goto(origin + '/packages');
  await page.getByRole('heading', { name: 'Access packages' }).waitFor();
  await page.setViewportSize({ width: 320, height: 780 });
  const packageSearch = page.getByLabel('Search packages', { exact: true });
  await packageSearch.fill('auditor');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const auditor = page.getByRole('button', { name: 'Auditor', exact: true });
  await auditor.click();
  await page
    .getByRole('heading', { name: 'Version history', exact: true })
    .waitFor();
  await page.getByRole('heading', { name: 'Assignment history' }).waitFor();
  assert.equal(await page.locator(':focus').textContent(), 'Auditor');
  assert.ok(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.window.innerWidth,
    ),
  );
  await page.getByRole('button', { name: 'Back to access packages' }).click();
  assert.equal(await packageSearch.inputValue(), 'auditor');
  assert.equal(await page.locator(':focus').textContent(), 'Auditor');
  await page.setViewportSize(viewport);
  await page.goto(origin + '/audit-logs');
  await page.getByRole('heading', { name: 'Audit events' }).waitFor();
  await page
    .getByRole('button', { name: 'Verify audit integrity', exact: true })
    .click();
  await page.getByText('Audit chain verified.', { exact: true }).waitFor();

  await page.setViewportSize({ width: 320, height: 780 });
  for (const [path, title, panel] of [
    ['/audit-logs', 'Audit history', 'Audit events'],
    ['/configuration', 'Registration settings', 'Member capacity'],
    ['/onboarding', 'Onboarding', 'About questions'],
    ['/discovery', 'Discovery Management', 'Published revision 1'],
    ['/account', 'Account and security', 'Staff profile'],
    ['/settings', 'Appearance', 'Display preferences'],
  ]) {
    await page.goto(origin + path);
    await page
      .locator('.overview-intro')
      .getByRole('heading', { name: title })
      .waitFor();
    await page.getByRole('heading', { name: panel, exact: true }).waitFor();
    if (path === '/onboarding') {
      const tabs = page.getByRole('tablist', { name: 'Onboarding sections' });
      await tabs.getByRole('tab', { name: 'Biography' }).click();
      await page
        .getByRole('tabpanel', { name: 'Biography' })
        .getByLabel('Biography requirement')
        .waitFor();
      await tabs.getByRole('tab', { name: 'Preferences' }).click();
      await page
        .getByRole('tabpanel', { name: 'Preferences' })
        .getByLabel('Default (mi)')
        .waitFor();
    }
    if (path === '/discovery') {
      await page.getByText('No saved draft').waitFor();
      const tabs = page.getByRole('tablist', { name: 'Discovery settings' });
      await tabs.getByRole('tab', { name: 'Filters' }).click();
      await page
        .getByRole('heading', { name: 'Available search filters' })
        .waitFor();
      for (const field of ['cannabis', 'pets', 'recentlyActive']) {
        const row = page.locator('.discovery-filter-row').filter({
          has: page
            .locator('strong')
            .filter({ hasText: new RegExp(`^${field}$`) }),
        });
        await row.getByRole('checkbox', { name: 'Available' }).waitFor();
        assert.equal(
          await row
            .getByRole('checkbox', { name: 'free', exact: true })
            .isEnabled(),
          field === 'cannabis',
        );
      }
      await tabs.getByRole('tab', { name: 'Operations' }).click();
      await page.getByText('Discovery available').waitFor();
    }
    if (path === '/account') {
      const tabs = page.getByRole('tablist', { name: 'Account sections' });
      const profile = page.getByRole('tabpanel', { name: 'Profile' });
      await profile.getByLabel('Full name').waitFor();
      assert.equal(
        await profile.getByLabel('Staff email').getAttribute('readonly'),
        '',
      );
      await tabs.getByRole('tab', { name: 'Profile' }).press('ArrowRight');
      const password = page.getByRole('tabpanel', { name: 'Password' });
      assert.equal(
        await password
          .getByLabel('Current password', { exact: true })
          .getAttribute('type'),
        'password',
      );
      await tabs.getByRole('tab', { name: 'Sessions' }).click();
      const sessions = page.getByRole('tabpanel', { name: 'Sessions' });
      await sessions.getByRole('heading', { name: 'This session' }).waitFor();
      await sessions
        .getByRole('button', { name: 'Sign out on all devices' })
        .waitFor();
    }
    assert.ok(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth <=
          globalThis.window.innerWidth,
      ),
      path + ' fits a 320 px viewport',
    );
  }
  await page.setViewportSize(viewport);
}
