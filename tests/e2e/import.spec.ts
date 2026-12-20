/** Settings → Import history: preview, errors block Confirm, import, Remove imported data (§3.6). */
import { expect, test, toastIn } from './fixtures';

const HEADER = 'name,class_range,gender,address,from_month,to_month,monthly_salary,unpaid_months,note';

test.describe('Import history', () => {
  test('a row running into the current month is reported and blocks Confirm', async ({ page, unique, open }) => {
    const name = unique('Bad');
    await open('/settings');
    await page.getByRole('button', { name: 'Import history' }).click();
    const sheet = page.getByRole('dialog', { name: 'Import history' });
    await sheet.getByLabel('CSV').fill(`${HEADER}\n${name},Class 5,male,Road 1,2026-06,2026-12,2000,,\n`);
    await sheet.getByRole('button', { name: 'Preview' }).click();

    await expect(sheet).toContainText('Row 2:');
    await expect(sheet).toContainText('runs into the current month');
    await expect(sheet.getByRole('button', { name: /Confirm/ })).toBeDisabled();
  });

  test('import, see it in Lifetime, then remove only the imported data', async ({ page, unique, open }) => {
    const name = unique('Hist');
    await open('/settings');
    await page.getByRole('button', { name: 'Import history' }).click();
    const sheet = page.getByRole('dialog', { name: 'Import history' });
    await sheet.getByLabel('CSV').fill(`${HEADER}\n"${name}, Jr",Class 6–7,female,"Road ""B""",2025-01,2025-06,2000,2025-03,\n`);
    await sheet.getByRole('button', { name: 'Preview' }).click();
    await expect(sheet).toContainText('6 · 1 unpaid');
    await expect(sheet).toContainText('৳10,000');
    await sheet.getByRole('button', { name: 'Confirm · import 6 months' }).click();
    await expect(sheet.getByRole('status')).toContainText('months imported');
    await sheet.getByRole('button', { name: 'Done' }).click();

    await open('/lifetime');
    await expect(page.getByText('Includes imported history from Jan 2025')).toBeVisible();

    await open('/settings');
    await page.getByRole('button', { name: /Remove imported data/ }).click();
    const confirm = page.getByRole('dialog', { name: 'Remove imported data?' });
    await confirm.getByRole('button', { name: 'Delete 6 months' }).click();
    await expect(toastIn(page)).toContainText('Imported data removed');
    await expect(page.getByRole('button', { name: /Remove imported data/ })).toHaveCount(0);
  });
});
