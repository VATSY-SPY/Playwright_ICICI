import { test, expect, type Page } from 'playwright/test';
import { UserCreation } from '../pages/UserCreation';
import { userCreationData } from '../testdata/userCreationData';

const NODE_PROCESS = (globalThis as typeof globalThis & {
  process?: {
    env?: Record<string, string | undefined>;
    loadEnvFile?: () => void;
  };
}).process;

if (!NODE_PROCESS?.loadEnvFile) {
  throw new Error('Loading .env requires Node.js 20.12 or later.');
}

NODE_PROCESS.loadEnvFile();

const ENV = NODE_PROCESS.env ?? {};
const USERNAME = ENV.DEALPRO_USER ?? '';
const PASSWORD = ENV.DEALPRO_PASS ?? '';
const CHECKER_USERNAME = ENV.DEALPRO_CHECKER_USER ?? '';
const CHECKER_PASSWORD = ENV.DEALPRO_CHECKER_PASS ?? '';

function hasMenuFrame(candidate: Page) {
  return candidate.frames().some((frame) => frame.name() === 'menuframe');
}

test.describe('User Creation (data driven)', () => {
  test.skip(
    !USERNAME || !PASSWORD || !CHECKER_USERNAME || !CHECKER_PASSWORD,
    'Set DEALPRO_USER, DEALPRO_PASS, DEALPRO_CHECKER_USER, and DEALPRO_CHECKER_PASS to run this test',
  );

  // The same maker/checker logins are used by every row, so run rows one after another
  test.describe.configure({ mode: 'default' });

  userCreationData.forEach((data, index) => {
    test(`create and authorize a bank user - ${data.scenario}`, async ({ page, context }) => {
      test.setTimeout(90_000);

      // Unique per row and per run (the app rejects duplicate login IDs)
      const unique = `${Date.now().toString().slice(-6)}${index}`;
      const newUser = {
        loginId: `VATSY${unique}`,
        password: 'test1234',
        firstName: 'Vatsal',
        lastName: `THALA${unique}`,
        employeeCode: `E${unique}`,
        email: `auto${unique}@example.com`,
        externalUserCode: `X${unique}`,
      };

      // ---- Maker login (the app opens in its own window) ----
      const loginPage = new UserCreation(page);
      await loginPage.goto();
      await loginPage.login(USERNAME, PASSWORD);

      await expect.poll(
        () => context.pages().some(hasMenuFrame),
        { timeout: 15000, message: 'The authenticated application window did not open' },
      ).toBe(true);

      const app = context.pages().find(hasMenuFrame);
      if (!app) {
        throw new Error('The authenticated application window was not found');
      }
      await app.waitForLoadState('domcontentloaded');

      // Re-bind the POM to whichever window holds the app
      const bankUserPage = new UserCreation(app);

      // ---- Navigate: Security > Bank > User > Add ----
      await bankUserPage.openSecurity();
      await bankUserPage.openBank();
      await bankUserPage.openUser();

      await expect(bankUserPage.contentFrame.getByText('Bank User :: Authorized List')).toBeVisible();
      await bankUserPage.clickAddNewEntry();
      await expect(bankUserPage.contentFrame.getByText('Bank User :: Add')).toBeVisible();

      // ---- Fill user details ----
      await bankUserPage.radio.nth(1).check(); // LDAP Authentication = NO
      await bankUserPage.loginIdInput.fill(newUser.loginId);
      await bankUserPage.loginIdInput.press('Tab');
      await expect(bankUserPage.passwordInput).toBeEnabled();
      await bankUserPage.passwordInput.fill(newUser.password);
      await bankUserPage.passwordInput.press('Tab');
      await bankUserPage.confirmPasswordInput.fill(newUser.password);
      await bankUserPage.firstNameInput.fill(newUser.firstName);
      await bankUserPage.lastNameInput.fill(newUser.lastName);
      await bankUserPage.employeeCodeInput.fill(newUser.employeeCode);
      await bankUserPage.emailInput.fill(newUser.email);
      await bankUserPage.designationInput.fill(data.designation);
      await bankUserPage.departmentInput.fill(data.department);
      await bankUserPage.externalUserCodeInput.fill(newUser.externalUserCode);
      await bankUserPage.selectCategory(data.category);
      await bankUserPage.sexSelect.selectOption({ label: data.sex });

      // ---- Assign role, branch and profile ----
      await bankUserPage.selectRole(data.roleLabel);
      await bankUserPage.assign();
      await expect(
        bankUserPage.assignedRoleSelect.getByRole('option', { name: data.roleLabel, exact: true }),
      ).toBeAttached();

      await bankUserPage.selectBranchCode(data.branchCode);
      await bankUserPage.selectProfileName(data.profileName);

      // ---- Verify the form before submitting ----
      await expect(bankUserPage.passwordInput).toHaveValue(newUser.password);
      await expect(bankUserPage.confirmPasswordInput).toHaveValue(newUser.password);
      await expect(bankUserPage.firstNameInput).toHaveValue(newUser.firstName.toUpperCase());
      await expect(bankUserPage.lastNameInput).toHaveValue(newUser.lastName.toUpperCase());
      await expect(bankUserPage.employeeCodeInput).toHaveValue(newUser.employeeCode);
      await expect(bankUserPage.emailInput).toHaveValue(newUser.email);
      await expect(bankUserPage.designationInput).toHaveValue(data.designation);
      await expect(bankUserPage.departmentInput).toHaveValue(data.department);
      await expect(bankUserPage.externalUserCodeInput).toHaveValue(newUser.externalUserCode);
      await expect(bankUserPage.branchCodeInput).toHaveValue(data.branchCode);
      await expect(bankUserPage.comboboxProfileName.locator('option:checked')).toHaveText(data.profileName);

      // ---- Submit and confirm it is pending ----
      await bankUserPage.submit();
      await bankUserPage.openPendingEntries();
      await bankUserPage.searchPendingEntryByLoginId(newUser.loginId);
      await expect(bankUserPage.pendingLoginIdCell(newUser.loginId)).toBeVisible({ timeout: 15000 });

      await bankUserPage.logout();

      // ---- Checker login and authorization ----
      const checkerLoginPage = new UserCreation(await context.newPage());
      await checkerLoginPage.goto();
      await checkerLoginPage.login(CHECKER_USERNAME, CHECKER_PASSWORD);

      await expect.poll(
        () => context.pages().some(hasMenuFrame),
        { timeout: 15000, message: 'The checker application window did not open' },
      ).toBe(true);

      const checkerApp = context.pages().find(hasMenuFrame);
      if (!checkerApp) {
        throw new Error('The checker application window was not found');
      }

      const checkerBankUserPage = new UserCreation(checkerApp);
      await checkerBankUserPage.openSecurity();
      await checkerBankUserPage.openBank();
      await checkerBankUserPage.openUser();
      await expect(checkerBankUserPage.contentFrame.getByText('Bank User :: Authorized List')).toBeVisible();

      await checkerBankUserPage.openPendingEntries();
      await checkerBankUserPage.searchEntryByLoginId(newUser.loginId);
      await expect(checkerBankUserPage.pendingLoginIdCell(newUser.loginId)).toBeVisible({ timeout: 15000 });
      await checkerBankUserPage.authorizePendingEntry(newUser.loginId);

      await checkerBankUserPage.openAuthorizedEntries();
      await checkerBankUserPage.searchEntryByLoginId(newUser.loginId);
      await expect(checkerBankUserPage.loginIdCell(newUser.loginId)).toBeVisible({ timeout: 15000 });
    });
  });
});
