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
    'desktop navigation, collapse, and placeholders work without external services',
    async (t) => {
      const { page, external, errors } = await open(t);
      await page
        .getByRole('heading', { name: 'Overview', exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole('navigation', { name: 'Founder Center navigation' })
          .getByRole('link')
          .count(),
        10,
      );
      assert.equal(
        await page.getByText('Activity feed unavailable').count(),
        1,
      );
      await page.getByRole('button', { name: 'Collapse sidebar' }).click();
      await page.waitForSelector('.shell[data-collapsed=true]');
      await page.reload();
      await page.waitForSelector('.shell[data-collapsed=true]');
      await page.getByRole('button', { name: 'Expand sidebar' }).click();
      for (const destination of ['Legal', 'Configuration']) {
        const nav = page.getByRole('navigation', {
          name: 'Founder Center navigation',
        });
        await nav.getByRole('link', { name: destination }).click();
        await page
          .getByRole('heading', { name: destination, exact: true })
          .waitFor();
        assert.equal(
          await page.getByText('This area is unavailable').count(),
          1,
        );
        assert.equal(await page.getByRole('switch').count(), 0);
      }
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
      const appearance = page.getByLabel('Appearance');
      assert.equal(await appearance.inputValue(), 'system');
      await appearance.selectOption('light');
      assert.equal(await mode(), 'light');
      await page.reload();
      assert.equal(await mode(), 'light');
      await appearance.selectOption('dark');
      assert.equal(await mode(), 'dark');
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
        viewport: { width: 375, height: 800 },
        isMobile: true,
      });
      const openNavigation = page.getByRole('button', {
        name: 'Open navigation',
      });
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
      await drawer.getByRole('link', { name: 'Members' }).click();
      await page.getByRole('heading', { name: 'Members' }).waitFor();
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
    'component preview supports focus, input, selection, switch, table, dialog, and disclosure',
    async (t) => {
      const { page, errors } = await open(t);
      await page.getByRole('link', { name: 'Settings' }).click();
      await page.getByRole('heading', { name: 'Settings' }).waitFor();
      await page.keyboard.press('Tab');
      assert.notEqual(
        await page.evaluate(
          () =>
            globalThis.getComputedStyle(globalThis.document.activeElement)
              .outlineStyle,
        ),
        'none',
      );
      const input = page.getByLabel('Sample text');
      await input.fill('Preview only');
      assert.equal(await input.inputValue(), 'Preview only');
      await page.getByLabel('Sample category').selectOption('Support');
      await page
        .getByRole('checkbox', { name: 'Include sample details' })
        .check();
      await page.getByRole('switch', { name: 'Show sample accent' }).check();
      assert.equal(
        await page.getByRole('table').getByText('On', { exact: true }).count(),
        1,
      );
      await page.getByRole('button', { name: 'Preview dialog' }).click();
      const dialog = page.getByRole('dialog', { name: 'Preview dialog' });
      await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByText('More options', { exact: true }).click();
      assert.equal(await page.locator('details').getAttribute('open'), '');
      assert.deepEqual(errors, []);
    },
  );
}
