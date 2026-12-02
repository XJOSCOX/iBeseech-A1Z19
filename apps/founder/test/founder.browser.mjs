import assert from 'node:assert/strict';
import { URL } from 'node:url';

export async function verifyFounderShell(
  parent,
  browser,
  origin,
  sessionCookies,
) {
  async function open(t, options = {}) {
    const context = await browser.newContext(options);
    await context.addCookies(sessionCookies);
    t.after(() => context.close());
    const external = [];
    const errors = [];
    await context.route('**/*', async (route) => {
      const address = new URL(route.request().url());
      if (address.origin !== origin) {
        external.push(address.origin);
        await route.abort();
      } else {
        await route.continue();
      }
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    const response = await page.goto(origin);
    assert.equal(response.status(), 200);
    return { page, external, errors };
  }

  await parent.test(
    'desktop navigation displays only working sections without external services',
    async (t) => {
      const { page, external, errors } = await open(t, {
        viewport: { width: 1920, height: 1080 },
      });
      await page
        .getByRole('heading', { name: 'Overview', exact: true })
        .waitFor();
      const header = page.getByRole('banner');
      await header
        .getByRole('link', { name: 'Account and security for Fixture staff' })
        .waitFor();
      await header
        .getByRole('button', { name: 'Sign out', exact: true })
        .waitFor();
      assert.equal(await header.locator('.header-avatar').innerText(), 'FS');
      const logo = header.locator('img');
      await logo.waitFor();
      assert.ok(
        await logo.evaluate(
          (image) => image.complete && image.naturalWidth > 0,
        ),
      );
      const main = page.getByRole('main');
      await main.getByText('Your sessions', { exact: true }).waitFor();
      await main.getByText('Backend status', { exact: true }).waitFor();
      assert.equal(await main.getByRole('link').count(), 0);
      assert.equal(
        await main.getByText('Member accounts', { exact: true }).count(),
        0,
      );
      assert.equal(
        await main.getByText('Staff accounts', { exact: true }).count(),
        0,
      );
      const side = await page.locator('#founder-sidebar').boundingBox();
      const content = await main.boundingBox();
      assert.ok(
        side && content && Math.round(side.width + content.width) === 1920,
      );
      assert.match(
        await page
          .locator('body')
          .evaluate(
            (body) => globalThis.getComputedStyle(body).backgroundImage,
          ),
        /radial-gradient/,
      );
      assert.ok(
        (await page
          .getByRole('navigation', { name: 'Administration Center navigation' })
          .getByRole('link')
          .count()) >= 4,
      );
      assert.equal(
        await page
          .getByRole('navigation', { name: 'Administration Center navigation' })
          .getByRole('link', { name: 'Verification' })
          .count(),
        0,
      );
      await page.getByRole('button', { name: 'Collapse sidebar' }).click();
      await page.waitForSelector('.shell[data-collapsed=true]');
      await page.reload();
      await page.waitForSelector('.shell[data-collapsed=true]');
      await page.getByRole('button', { name: 'Expand sidebar' }).click();
      const nav = page.getByRole('navigation', {
        name: 'Administration Center navigation',
      });
      await nav.getByRole('link', { name: 'System status' }).click();
      const readiness = main.getByRole('region', { name: 'Backend readiness' });
      await readiness
        .getByRole('heading', { name: 'Backend readiness' })
        .waitFor();
      assert.match(await readiness.getAttribute('class'), /\bcard\b/);
      await readiness.getByText('Local fixture', { exact: true }).waitFor();
      await readiness.getByText('Verified', { exact: true }).waitFor();
      assert.equal(
        await main.getByRole('navigation', { name: 'Breadcrumb' }).count(),
        0,
      );
      assert.equal(
        await main.getByText('Backend build', { exact: true }).count(),
        0,
      );
      assert.equal(
        await main
          .getByText('Readiness response time', { exact: true })
          .count(),
        0,
      );
      assert.equal(
        await main.locator('.overview-intro h1').innerText(),
        'System status',
      );
      const missing = await page.goto(origin + '/not-a-destination');
      assert.equal(missing.status(), 404);
      await page.getByText('Page not found', { exact: true }).waitFor();
      assert.deepEqual(external, []);
      assert.deepEqual(errors, []);
    },
  );

  await parent.test(
    'local appearance persists and System responds to OS appearance',
    async (t) => {
      const { page, errors } = await open(t, {
        colorScheme: 'dark',
        reducedMotion: 'reduce',
      });
      const mode = () =>
        page.evaluate(
          () =>
            globalThis.getComputedStyle(globalThis.document.documentElement)
              .colorScheme,
        );
      assert.equal(await mode(), 'dark');
      assert.equal(
        await page.evaluate(() =>
          Number.parseFloat(
            globalThis
              .getComputedStyle(globalThis.document.documentElement)
              .getPropertyValue('--motion-fast'),
          ),
        ),
        0,
      );
      const theme = page.getByRole('switch', { name: 'Dark theme' });
      await theme.click();
      assert.equal(await mode(), 'light');
      await page.reload();
      assert.equal(await mode(), 'light');
      await theme.click();
      assert.equal(await mode(), 'dark');
      assert.equal(
        await page
          .getByRole('navigation', { name: 'Administration Center navigation' })
          .getByRole('link', { name: 'Appearance' })
          .count(),
        0,
      );
      await page.goto(origin + '/settings');
      const appearance = page
        .getByRole('main')
        .getByRole('combobox', { name: 'Appearance' });
      await appearance.selectOption('system');
      await page.emulateMedia({ colorScheme: 'light' });
      assert.equal(await mode(), 'light');
      await page.emulateMedia({ colorScheme: 'dark' });
      assert.equal(await mode(), 'dark');
      assert.deepEqual(errors, []);
    },
  );

  await parent.test(
    'mobile navigation opens with the keyboard, closes on Escape, and has no horizontal overflow',
    async (t) => {
      const { page } = await open(t, {
        viewport: { width: 320, height: 800 },
        isMobile: true,
      });
      const openNavigation = page.getByRole('button', {
        name: 'Open navigation',
      });
      await page
        .getByRole('banner')
        .getByRole('button', { name: 'Sign out', exact: true })
        .waitFor();
      await page
        .getByRole('banner')
        .getByRole('switch', { name: 'Dark theme' })
        .waitFor();
      await openNavigation.focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog');
      await drawer.waitFor();
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      assert.equal(
        await openNavigation.evaluate(
          (element) => element === globalThis.document.activeElement,
        ),
        true,
      );
      await openNavigation.click();
      await drawer.getByRole('link', { name: 'Account and security' }).click();
      await page
        .getByRole('heading', { name: 'Account and security' })
        .waitFor();
      await drawer.waitFor({ state: 'hidden' });
      assert.equal(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.window.innerWidth,
        ),
        true,
      );
    },
  );

  await parent.test(
    'appearance settings contain a working theme control without sample controls',
    async (t) => {
      const { page, errors } = await open(t);
      await page.goto(origin + '/settings');
      const main = page.getByRole('main');
      await main
        .getByRole('heading', { name: 'Appearance', exact: true })
        .waitFor();
      const appearance = main.getByRole('combobox', {
        name: 'Appearance',
        exact: true,
      });
      await appearance.selectOption('dark');
      assert.equal(await appearance.inputValue(), 'dark');
      assert.equal(await main.getByText('Component preview').count(), 0);
      assert.deepEqual(errors, []);
    },
  );
}
