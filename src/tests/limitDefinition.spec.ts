import { test, type Browser, type BrowserContext, type Page } from 'playwright/test';
import { Loginpage } from '../pages/Loginpage';
import { LimitDefinitionPage, type LimitData } from '../pages/LimitDefinitionPage';
import { readTestData } from '../utils/testData';

const NODE_PROCESS = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined>; loadEnvFile?: () => void };
}).process;

try {
  NODE_PROCESS?.loadEnvFile?.();
} catch {
  // Use environment variables when no local .env file is available.
}

const ENV = NODE_PROCESS?.env ?? {};
const MAKER_USER = ENV.DEALPRO_USER ?? '';
const MAKER_PASSWORD = ENV.DEALPRO_PASS ?? '';
const CHECKER_USER = ENV.DEALPRO_CHECKER_USER ?? '';
const CHECKER_PASSWORD = ENV.DEALPRO_CHECKER_PASS ?? '';
const DATA_FILE = ENV.DATA_FILE ?? 'src/testdata/LimitDefinationVatsy.csv'; // or .csv

/**
 * DealPro opens the menu in a NEW window after login (newWindow=Y).
 * Start listening for it BEFORE clicking login; fall back to the login page if none opens.
 */
async function loginAndGetMenuPage(
  ctx: BrowserContext,
  loginPage: Page,
  doLogin: () => Promise<void>,
): Promise<Page> {
  const newWindow = ctx.waitForEvent('page', { timeout: 15_000 }).catch(() => null);
  await doLogin();
  const menuPage = (await newWindow) ?? loginPage;
  await menuPage.waitForLoadState('domcontentloaded');
  return menuPage;
}

test.describe.configure({ mode: 'serial' });

async function runLimitScenario(browser: Browser, data: LimitData) {
  const templateName = `VATSY${Date.now().toString().slice(-8)}`;

  // ---------------- MAKER ----------------
  const makerCtx = await browser.newContext();
  const makerLoginPage = await makerCtx.newPage();
  const makerLogin = new Loginpage(makerLoginPage);
  let makerLimit!: LimitDefinitionPage;

  await test.step('Maker: login', async () => {
    await makerLogin.goto();
    const menuPage = await loginAndGetMenuPage(makerCtx, makerLoginPage, () =>
      makerLogin.login(MAKER_USER, MAKER_PASSWORD),
    );
    makerLimit = new LimitDefinitionPage(menuPage); // page object bound to the MENU window
  });
  await test.step('Maker: navigate to Limit Definition', async () => {
    await makerLimit.navigateToLimitDefinition();
  });
  await test.step('Maker: add new entry and submit', async () => {
    await makerLimit.clickAddNewEntry();
    await makerLimit.createLimitDefinition(templateName, data);
  });
  await makerCtx.close();

  // ---------------- CHECKER ----------------
  const checkerCtx = await browser.newContext();
  const checkerLoginPage = await checkerCtx.newPage();
  const checkerLogin = new Loginpage(checkerLoginPage);
  let checkerLimit!: LimitDefinitionPage;

  await test.step('Checker: login', async () => {
    await checkerLogin.goto();
    const menuPage = await loginAndGetMenuPage(checkerCtx, checkerLoginPage, () =>
      checkerLogin.login(CHECKER_USER, CHECKER_PASSWORD),
    );
    checkerLimit = new LimitDefinitionPage(menuPage);
  });
  await test.step('Checker: open Pending Entries and search record', async () => {
    await checkerLimit.navigateToLimitDefinition();
    await checkerLimit.openPendingEntries();
    await checkerLimit.searchByTemplateName(templateName);
    await checkerLimit.expectRowVisible(templateName);
  });
  await test.step('Checker: authorize', async () => {
    await checkerLimit.authorize(templateName);
  });
  await test.step('Checker: verify record in Authorized list', async () => {
    await checkerLimit.expectInAuthorizedList(templateName);
  });
  await checkerCtx.close();
}

test('Limit Definition maker-checker | data-driven scenarios', async ({ browser }) => {
  test.skip(
    !MAKER_USER || !MAKER_PASSWORD || !CHECKER_USER || !CHECKER_PASSWORD,
    'Set DEALPRO_USER, DEALPRO_PASS, DEALPRO_CHECKER_USER and DEALPRO_CHECKER_PASS to run this test',
  );

  const limitTestData = await readTestData<LimitData>(DATA_FILE, {
    sheet: ENV.DATA_SHEET || undefined,
    required: ['scenario', 'bpType', 'customer', 'duration', 'monitoringLimitAmount'],
  });
  if (!limitTestData.length) {
    throw new Error(`${DATA_FILE}: no enabled test data rows found.`);
  }
  test.setTimeout(180_000 * limitTestData.length);

  for (const data of limitTestData) {
    await test.step(`Scenario: ${data.scenario}`, () => runLimitScenario(browser, data));
  }
});
