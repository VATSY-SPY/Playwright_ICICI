import { test, expect } from 'playwright/test';
import { Loginpage } from '../pages/Loginpage';

declare const process: {
  env: Record<string, string | undefined>;
  loadEnvFile(): void;
};

process.loadEnvFile();

// Keep credentials out of source control: set these in your shell or a .env file
const USERNAME = process.env.DEALPRO_USER ?? '';
const PASSWORD = process.env.DEALPRO_PASS ?? '';

test.describe('DealPro login', () => {
  test.skip(!USERNAME || !PASSWORD, 'Set DEALPRO_USER and DEALPRO_PASS to run this test');

  test('valid credentials log the user in', async ({ page }) => {
    const loginPage = new Loginpage(page);

    await loginPage.goto();

    // Login form is displayed before logging in
    await expect(loginPage.loginidfield).toBeVisible();
    await expect(loginPage.passwordfield).toBeVisible();
    await expect(loginPage.buttonLogin).toBeVisible();

    await loginPage.login(USERNAME, PASSWORD);

    await page.waitForLoadState('networkidle');

    // The login form should no longer be shown after a successful login
    await expect(loginPage.loginidfield).toBeHidden();
    await expect(loginPage.passwordfield).toBeHidden();
  });
});