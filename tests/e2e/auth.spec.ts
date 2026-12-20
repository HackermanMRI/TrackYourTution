/**
 * Sign-in edge cases (PROJECT_PLAN §6): wrong password, sign out everywhere, lockout after 5 tries.
 * These end sessions and lock the (local) IP for 15 minutes, so this project runs last; the next
 * run starts from a fresh database.
 */
import { devPassword, expect, test } from './fixtures';

test.describe.configure({ mode: 'serial' });

test.describe('Sign-in', () => {
  test('sign out everywhere ends this session too', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Password', { exact: true }).fill(devPassword());
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();

    await page.goto('/settings');
    await page.getByRole('button', { name: /Sign out everywhere/ }).click();
    await page.getByRole('dialog', { name: 'Sign out everywhere?' }).getByRole('button', { name: 'Sign out all' }).click();
    await expect(page.getByRole('button', { name: 'Unlock' })).toBeVisible();

    const me = await page.request.get('/api/auth/session');
    expect(me.status()).toBe(401);
  });

  test('wrong passwords warn, then lock Unlock with a countdown', async ({ page }) => {
    await page.goto('/');
    const password = page.getByLabel('Password', { exact: true });
    const unlock = page.getByRole('button', { name: 'Unlock' });
    const alert = page.getByRole('alert');

    for (let i = 1; i <= 4; i++) {
      await password.fill(`not the password ${i}`);
      await unlock.click();
      await expect(alert).toContainText(i < 3 ? /^Wrong password$/ : `Wrong password · ${5 - i} ${5 - i === 1 ? 'try' : 'tries'} left`);
      await expect(password).toHaveValue('');
      await expect(password).toBeFocused();
    }
    await password.fill('not the password 5');
    await unlock.click();
    await expect(alert).toContainText(/Too many tries\. Try again in \d+ (min|s)/);
    await expect(unlock).toBeDisabled();

    // even the right password is refused while locked
    const res = await page.request.post('/api/auth/login', { data: { password: devPassword() }, headers: { origin: new URL(page.url()).origin } });
    expect(res.status()).toBe(429);
  });
});
