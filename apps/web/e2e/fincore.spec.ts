import { test, expect } from '@playwright/test';

test.describe('FinCore End-to-End Customer & Ops Flow', () => {
  test('landing page displays simulated environment banner and customer can sign in', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/SIMULATED DIGITAL BANKING ENVIRONMENT/i)).toBeVisible();
    await page.getByRole('link', { name: /Launch App/i }).click();
    await expect(page.getByText('Sign in to FinCore')).toBeVisible();

    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/SIMULATED FUNDS/i).first()).toBeVisible();
  });
});
