import { expect, test } from '@playwright/test';
test('student1 creates a booking and sees it', async ({ page }) => {
  await page.goto('/login');
  await page.getByPlaceholder('Username').fill('student1');
  await page.getByPlaceholder('Password').fill('pass1234');
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByLabel('Event').selectOption({ label: 'AI Workshop' });
  const saved = page.waitForResponse((r) => r.url().includes('/api/bookings') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Book' }).click();
  expect((await saved).status()).toBe(201); // needs a fresh booking: one per event per student
  await expect(page.getByRole('listitem').filter({ hasText: 'AI Workshop' }).first()).toBeVisible();
});
