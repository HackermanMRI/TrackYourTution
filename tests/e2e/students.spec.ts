/** Students page: add New/Old, Continue/End, Undo end, End partway, auto-end (UI_PLAN §5.3, D1–D3). */
import type { Page } from '@playwright/test';
import { expect, shift, test, TODAY, toastIn } from './fixtures';

/** The New / Old buttons (student names elsewhere on the page can start with "Old"). */
const addSection = (page: Page) => page.getByRole('region', { name: 'Add student' });
const continueTo = (month: string, name: string) => new RegExp(`^Continue to ${month}\\s*,\\s*${name}$`);

// A cycle that ended on 17 Dec: on 21 Dec it is waiting for Continue/End (auto-ends after 22 Dec).
const AWAITING = '2026-11-18';

test.describe('Students', () => {
  test('a New student with a past start gets every month since then, unpaid (D1)', async ({ page, unique, open }) => {
    const name = unique('New');
    await open('/students');
    await addSection(page).getByRole('button', { name: /^New$/ }).click();
    const dialog = page.getByRole('dialog', { name: 'New student' });
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByRole('radio', { name: /Female/ }).click();
    await dialog.getByLabel('Class').fill('Class 7');
    await dialog.getByLabel('Salary / month').fill('2500');
    await dialog.getByLabel('Address').fill('Dhanmondi');
    await dialog.getByLabel('Start date').fill('2026-10-03');
    await expect(dialog).toContainText('Past start: every month since then is added as unpaid');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();

    await expect(toastIn(page)).toContainText(`${name} added`);
    await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('৳2,500');

    await open('/salary?tab=unpaid');
    for (const m of ['October', 'November']) {
      await expect(page.getByRole('button', { name: `Mark ${name}’s ${m} salary paid` })).toBeVisible();
    }
  });

  test('Continue starts the next cycle', async ({ page, api, unique, open }) => {
    const name = unique('Cont');
    const s = await api.addStudent({ name, start: AWAITING, clock: AWAITING });

    await open('/students');
    const row = page.getByRole('listitem').filter({ hasText: name });
    await expect(row).toContainText('auto-ends in');
    await row.getByRole('button', { name: continueTo('Dec', name) }).click();

    await expect(toastIn(page)).toContainText(`${name} continues to December`);
    await expect(row.getByRole('button', { name: `End ${name}` })).toBeVisible();
    expect((await api.student(s.student_id)).cycles[0]!.period_month).toBe('2026-12');
  });

  test('End after the cycle, then undo it from the Old list (D2, D3)', async ({ page, api, unique, open }) => {
    const name = unique('EndA');
    await api.addStudent({ name, start: AWAITING, clock: AWAITING });

    await open('/students');
    const row = page.getByRole('listitem').filter({ hasText: name });
    await row.getByRole('button', { name: `End ${name}` }).click();
    await expect(row.getByRole('group', { name: `End ${name} after November?` })).toBeVisible();
    await row.getByRole('button', { name: `Confirm: end ${name} after November` }).click();
    await expect(toastIn(page)).toContainText(`${name} ended`);
    // its last day (17 Dec) has passed, so they leave December's list; Undo is in the Old list until 22 Dec
    await expect(page.getByRole('listitem').filter({ hasText: name })).toHaveCount(0);

    await addSection(page).getByRole('button', { name: /^Old/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Old student' });
    await dialog.getByRole('searchbox', { name: 'Search old students' }).fill(name);
    await dialog.getByRole('option', { name: new RegExp(name) }).click();
    await dialog.getByRole('button', { name: /Undo the end instead/ }).click();
    await expect(toastIn(page)).toContainText(`${name} is back`);
    await expect(page.getByRole('button', { name: continueTo('Dec', name) })).toBeVisible();
  });

  test('End partway with a future last day shows "Ending" with Undo end in the row (D3)', async ({ page, api, unique, open }) => {
    const name = unique('EndF');
    const s = await api.addStudent({ name, start: '2026-12-06' });

    await open('/students');
    await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: `End ${name}` }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Last day taught').fill('2026-12-28');
    await sheet.getByRole('radio', { name: /Take amount/ }).click();
    await sheet.getByLabel('Amount you take').fill('2000');
    // a future last day: the money hasn't come in yet, so "Already received" starts off
    await expect(sheet.getByRole('switch', { name: /Already received/ })).not.toBeChecked();
    await sheet.getByRole('button', { name: 'Confirm' }).click();
    await expect(toastIn(page)).toContainText(`${name} ended`);

    const row = page.getByRole('listitem').filter({ hasText: name });
    await row.getByRole('button', { name: `Undo end for ${name}` }).click();
    await expect(toastIn(page)).toContainText(`${name} is back`);
    await expect(row.getByRole('button', { name: `End ${name}` })).toBeVisible();
    expect((await api.student(s.student_id)).cycles[0]!.amount_due).toBe(3000);
  });

  test('End partway and take an amount already received (D2)', async ({ page, api, unique, open }) => {
    const name = unique('EndP');
    const s = await api.addStudent({ name, start: '2026-12-06', salary: 3000 });

    await open('/students');
    await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: `End ${name}` }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Last day taught').fill('2026-12-15');
    await sheet.getByRole('radio', { name: /Take amount/ }).click();
    await sheet.getByLabel('Amount you take').fill('1200');
    await expect(sheet.getByRole('switch', { name: /Already received/ })).toBeChecked();
    await sheet.getByRole('button', { name: 'Confirm' }).click();

    await expect(toastIn(page)).toContainText(`${name} ended`);
    const dec = (await api.student(s.student_id)).cycles[0]!;
    expect(dec).toMatchObject({ amount_due: 1200, paid: 1200, status: 'paid' });
  });

  test('End partway and let them go free: the shortened cycle is waived', async ({ page, api, unique, open }) => {
    const name = unique('Free');
    const s = await api.addStudent({ name, start: '2026-12-06' });

    await open('/students');
    await page.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: `End ${name}` }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Last day taught').fill('2026-12-12');
    await sheet.getByRole('radio', { name: /Let go free/ }).click();
    await sheet.getByRole('button', { name: 'Confirm' }).click();

    await expect(toastIn(page)).toContainText(`${name} ended`);
    expect((await api.student(s.student_id)).cycles[0]!).toMatchObject({ amount_due: 0, status: 'waived' });
  });

  test('an Old student comes back with a new cycle starting today', async ({ page, api, unique, open }) => {
    const name = unique('Old');
    const s = await api.addStudent({ name, start: '2026-06-01', clock: '2026-06-01' });
    await api.pay(s.cycles[0]!.id, { paid_on: '2026-06-28' }, '2026-06-28');
    await api.call('POST', `/tuitions/${s.tuition_id}/end`, { mode: 'after_cycle' }, '2026-07-02');

    await open('/students');
    await addSection(page).getByRole('button', { name: /^Old/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Old student' });
    await dialog.getByRole('searchbox', { name: 'Search old students' }).fill(name);
    await dialog.getByRole('option', { name: new RegExp(name) }).click();
    await dialog.getByRole('button', { name: `Add ${name}` }).click();

    await expect(toastIn(page)).toContainText(`Welcome back, ${name}`);
    const latest = (await api.student(s.student_id)).cycles[0]!;
    expect(latest.period_month).toBe('2026-12');
    expect((await api.call<{ tuitions: { start_date: string }[] }>('GET', `/students/${s.student_id}`)).tuitions.some((t) => t.start_date === TODAY)).toBe(true);
  });

  test('a student left undecided for 5 days is auto-ended, and Bring back re-adds them', async ({ page, api, unique, open }) => {
    const name = unique('Auto');
    const start = shift(TODAY, -81); // one cycle, ended weeks ago, never decided
    await api.addStudent({ name, start, clock: start });

    await open('/students');
    await expect(toastIn(page)).toContainText(`${name} auto-ended (no update for 5 days)`);
    await toastIn(page).getByRole('button', { name: 'Bring back' }).click();

    const dialog = page.getByRole('dialog', { name: 'Old student' });
    await expect(dialog.getByRole('button', { name: `Add ${name}` })).toBeVisible();
    await dialog.getByRole('button', { name: `Add ${name}` }).click();
    await expect(toastIn(page)).toContainText(`Welcome back, ${name}`);
  });
});
