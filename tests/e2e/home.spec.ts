/** Home: income this month, overdue card → Salary (UI_PLAN §5.2). */
import { expect, test } from './fixtures';

const incomeOf = async (page: import('@playwright/test').Page) => {
  const text = await page.getByText(/^Income this month: ৳/).textContent();
  return Number(text!.replace(/[^\d]/g, ''));
};

test.describe('Home', () => {
  test('a payment received today adds to Income this month', async ({ page, api, unique, open }) => {
    const name = unique('Inc');
    const s = await api.addStudent({ name, start: '2026-11-25', salary: 2700 });
    await open('/');
    const before = await incomeOf(page);

    await api.pay(s.cycles.find((c) => c.period_month === '2026-11')!.id); // paid today
    await page.reload();
    await expect.poll(() => incomeOf(page)).toBe(before + 2700);
  });

  test('overdue students are listed and open the Unpaid list', async ({ page, api, unique, open }) => {
    const name = unique('Late');
    // August, September and October are past their grace window on 21 Dec; November is not yet
    await api.addStudent({ name, start: '2026-08-15', salary: 3000 });

    await open('/');
    const card = page.getByRole('region', { name: 'Overdue students' });
    const entry = card.getByRole('button', { name: new RegExp(`^${name}\\s+3 months overdue.*Aug.*Sep.*Oct.*৳9,000.*Open in Salary`) });
    await expect(entry).toBeVisible();
    await entry.click();

    await expect(page).toHaveURL(/\/salary\?tab=unpaid/);
    await expect(page.getByRole('button', { name: `Mark ${name}’s August salary paid` })).toBeVisible();
  });
});
