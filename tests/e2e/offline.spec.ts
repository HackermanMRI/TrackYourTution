/**
 * Offline (production build, service worker): the app shell opens without a network, /api is
 * never cached, and money buttons pause while offline (UI_PLAN §6.4). Runs on the preview server.
 */
import { devPassword, expect, test } from './fixtures';

test.describe('Offline', () => {
  test('signed in: offline banner, money actions paused, back online resumes', async ({ page, context }) => {
    await page.goto('/');
    await page.getByLabel('Password', { exact: true }).fill(devPassword());
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);

    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: /^Students/ }).click();
    const addNew = page.getByRole('button', { name: /^New$/ });
    await expect(addNew).toBeEnabled();

    await context.setOffline(true);
    await expect(page.getByText('You’re offline, changes are paused')).toBeVisible();
    await expect(addNew).toBeDisabled();

    await context.setOffline(false);
    await expect(page.getByText('You’re offline, changes are paused')).toHaveCount(0);
    await expect(addNew).toBeEnabled();
  });

  test('a cold start offline opens the cached shell, not a browser error', async ({ page, context }) => {
    await page.goto('/');
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return reg.active?.state;
    });
    // wait until the worker controls the page (the shell is precached by then)
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

    const apiCached = await page.evaluate(async () => {
      const names = await caches.keys();
      for (const n of names) {
        const keys = await (await caches.open(n)).keys();
        if (keys.some((r) => new URL(r.url).pathname.startsWith('/api'))) return true;
      }
      return false;
    });
    expect(apiCached).toBe(false);
    await context.setOffline(false);
  });
});
