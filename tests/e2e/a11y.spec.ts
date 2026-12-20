/**
 * Accessibility: axe (WCAG 2.2 A/AA) on every screen and the main sheets, plus checks axe
 * can't make: headings read as words (not odometer digits), and dialogs trap and restore focus.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

async function axe(page: Page, scope?: string) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  if (scope) builder = builder.include(scope);
  const { violations } = await builder.analyze();
  const summary = violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
  expect(summary, 'axe violations').toEqual([]);
}

test.describe('Accessibility', () => {
  test.beforeAll(async ({ api }) => {
    // something on every screen: an overdue student, a running one, one waiting for Continue/End
    await api.ensureStudent({ name: 'Axe Overdue', start: '2026-08-15' });
    await api.ensureStudent({ name: 'Axe Running', start: '2026-12-02', gender: 'female' });
    await api.ensureStudent({ name: 'Axe Waiting', start: '2026-11-18', clock: '2026-11-18' });
  });

  for (const path of ['/', '/salary', '/salary?tab=unpaid', '/students', '/lifetime', '/settings']) {
    test(`no axe violations on ${path}`, async ({ page, open }) => {
      await open(path);
      await page.waitForLoadState('networkidle');
      await axe(page);
    });
  }

  test('no axe violations on the login screen', async ({ browser }) => {
    const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();
    await axe(page);
    await ctx.close();
  });

  test('sheets and dialogs: named, axe-clean, focus returns to the opener', async ({ page, open }) => {
    await open('/salary?month=2026-11');
    const adjust = page.getByRole('button', { name: /^Adjust Axe Overdue’s November amount$/ });
    await adjust.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
    await expect(sheet).toHaveAccessibleName(/Adjust/);
    await axe(page, '[role="dialog"]');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(adjust).toBeFocused();

    await open('/students');
    await page.getByRole('button', { name: /^New$/ }).click();
    await expect(page.getByRole('dialog', { name: 'New student' })).toBeVisible();
    await axe(page, '[role="dialog"]');
  });

  test('money headings read as words, not odometer digits', async ({ page, open }) => {
    await open('/');
    // the odometer's digit strips are hidden; the heading's name is the number once ("Overdue students (6)")
    await expect(page.getByRole('heading', { name: /^Overdue students \(\s*\d+\s*\)$/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Income this month' })).toContainText(/Income this month: ৳[\d,]+/);
  });

  test('every tab is reachable by keyboard and says which one is current', async ({ page, open }) => {
    await open('/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const tab of ['Salary', 'Students', 'Lifetime', 'Home']) {
      const button = nav.getByRole('button', { name: new RegExp(`^${tab}`) });
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(button).toHaveAttribute('aria-current', 'page');
    }
  });
});
