/** Unlocks once through the real Login screen and saves the session for the other projects. */
import { AUTH_STATE } from '../../playwright.config';
import { devPassword, expect, test } from './fixtures';

test('unlock with the password', async ({ page }) => {
  await page.goto('/');
  const password = page.getByLabel('Password', { exact: true });
  await expect(password).toBeVisible();
  await password.fill(devPassword());
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.context().storageState({ path: AUTH_STATE });
});
