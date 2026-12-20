/** Salary page: Paid + Undo, partial payment, Adjust, multi-select (UI_PLAN §5.4, §10). */
import { expect, test, toastIn } from './fixtures';

// Started 10 Nov → November cycle 10 Nov – 9 Dec, due 10 Dec, overdue after the 10-day grace (today 21 Dec).
const NOV_START = '2026-11-10';

test.describe('Salary', () => {
  test('Paid marks the month, Undo brings it back', async ({ page, api, unique, open }) => {
    const name = unique('Paid');
    const s = await api.addStudent({ name, start: NOV_START });
    const nov = s.cycles.find((c) => c.period_month === '2026-11')!;

    await open('/salary?month=2026-11');
    await page.getByRole('button', { name: `Mark ${name}’s November salary paid` }).click();

    await expect(toastIn(page)).toContainText(`${name}’s November marked paid`);
    await expect(page.getByRole('region', { name: /^Paid \(/ })).toContainText(name);
    expect((await api.student(s.student_id)).cycles.find((c) => c.id === nov.id)!.status).toBe('paid');

    await toastIn(page).getByRole('button', { name: 'Undo' }).click();
    await expect(toastIn(page)).toContainText(`Undone: ${name}’s November is unpaid again`);
    await expect(page.getByRole('button', { name: `Mark ${name}’s November salary paid` })).toBeVisible();
    expect((await api.student(s.student_id)).cycles.find((c) => c.id === nov.id)!.paid).toBe(0);
  });

  test('a partial payment shows what is left', async ({ page, api, unique, open }) => {
    const name = unique('Part');
    await api.addStudent({ name, start: NOV_START, salary: 3000 });

    await open('/salary?month=2026-11');
    await page.getByRole('button', { name: `More options for ${name}’s November` }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Partial payment/ }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Amount received').fill('1000');
    await sheet.getByRole('button', { name: 'Save partial payment' }).click();

    await expect(toastIn(page)).toContainText(`${name}’s November: ৳1,000 received · ৳2,000 left`);
    const row = page.getByRole('listitem').filter({ hasText: name });
    await expect(row).toContainText('৳2,000 left');
    await expect(row.getByRole('button', { name: `Mark ${name}’s November salary paid` })).toBeVisible();
  });

  test('Adjust halves a month with a reason', async ({ page, api, unique, open }) => {
    const name = unique('Adj');
    const s = await api.addStudent({ name, start: NOV_START, salary: 3000 });

    await open('/salary?month=2026-11');
    await page.getByRole('button', { name: `Adjust ${name}’s November amount` }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('radio', { name: /Half/ }).click();
    await sheet.getByRole('radio', { name: 'Exams' }).click();
    await sheet.getByRole('button', { name: 'Save · ৳1,500' }).click();

    await expect(toastIn(page)).toContainText(`${name}’s November adjusted to ৳1,500`);
    const row = page.getByRole('listitem').filter({ hasText: name });
    await expect(row).toContainText('৳1,500');
    await expect(row).toContainText('Adjusted');
    const nov = (await api.student(s.student_id)).cycles.find((c) => c.period_month === '2026-11')!;
    expect(nov.amount_due).toBe(1500);
  });

  test('Select several unpaid months and mark them paid together', async ({ page, api, unique, open }) => {
    const name = unique('Batch');
    // added today with a September start: September, October and November are backfilled unpaid
    const s = await api.addStudent({ name, start: '2026-09-05', clock: '2026-12-21', salary: 2000 });
    const months = ['September', 'October', 'November'];

    await open('/salary?tab=unpaid');
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    for (const m of months) await page.getByRole('checkbox', { name: `Select ${name}’s ${m}` }).check();
    await page.getByRole('button', { name: 'Mark 3 selected months paid' }).click();

    await expect(toastIn(page)).toContainText(`3 months of ${name} marked paid`);
    const after = await api.student(s.student_id);
    for (const m of ['2026-09', '2026-10', '2026-11']) expect(after.cycles.find((c) => c.period_month === m)!.status).toBe('paid');
  });
});
