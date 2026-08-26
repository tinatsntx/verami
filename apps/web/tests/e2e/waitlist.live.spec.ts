import { expect, test } from '@playwright/test';

test.describe('Live waitlist smoke', () => {
  test('submits the public waitlist form against the local backend', async ({ page }) => {
    test.skip(
      !process.env.DATABASE_URL,
      'Live waitlist smoke requires an explicit non-production DATABASE_URL because the form writes real rows.',
    );

    await page.goto('/waitlist');

    await expect(page.getByRole('heading', { name: 'Join the waitlist' })).toBeVisible();

    await page.getByRole('textbox', { name: 'Email' }).fill(`live-smoke-${Date.now()}@example.com`);
    await page.getByRole('textbox', { name: 'ZIP code' }).fill('60601');
    await page
      .getByRole('combobox', { name: 'What are you looking for?' })
      .selectOption('Dating intentionally');
    await page.getByLabel('Email me when Verami launches near me.').check();
    await page.getByRole('button', { name: 'Join the waitlist' }).click();

    await expect(page.getByText('You’re on the list ✅')).toBeVisible();
    await expect(
      page.getByText('We’ll email you when Verami opens outside Texas or access changes in your area.'),
    ).toBeVisible();
  });
});
