import { test, expect, type BrowserContext, type Page } from 'playwright/test';
import { FxTransactions } from '../pages/FxTransactions';
import { Loginpage } from '../pages/Loginpage';
import {
  createFxBranchPoolTransactionData,
  createFxManualPostingData,
  createFxTransactionData,
  type FxTransactionData,
} from '../testdata/fxTransactionData';

const NODE_PROCESS = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined>; loadEnvFile?: () => void };
}).process;

try {
  NODE_PROCESS?.loadEnvFile?.();
} catch (error) {
  if (
    typeof error !== 'object' ||
    error === null ||
    !('code' in error) ||
    error.code !== 'ENOENT'
  ) {
    throw error;
  }
}

const ENV = NODE_PROCESS?.env ?? {};
const MAKER_USER = ENV.DEALPRO_USER ?? '';
const MAKER_PASS = ENV.DEALPRO_PASS ?? '';
const CHECKER_USER = ENV.DEALPRO_CHECKER_USER ?? '';
const CHECKER_PASS = ENV.DEALPRO_CHECKER_PASS ?? '';
const FX_DATA_CONFIGURED = Boolean(
  ENV.FX_ENTITY_NAME && ENV.FX_ACCOUNT_NUMBER && ENV.FX_ORDER_REFERENCE,
);
const FX_BRANCH_POOL_CONFIGURED = Boolean(
  ENV.FX_ENTITY_NAME &&
    (ENV.FX_BRANCH_POOL_ORDER_REFERENCE || ENV.FX_ORDER_REFERENCE) &&
    ENV.FX_BRANCH_POOL_ACC_NO &&
    ENV.FX_CUSTOMER_ACCOUNT_TRAN_ID &&
    ENV.FX_TRAN_ID &&
    ENV.FX_PART_TRAN_SERIAL_NUMBER,
);
const RUN_FX_TRANSACTION_TEST = ENV.RUN_FX_TRANSACTION_TEST === 'true';

function hasMenuFrame(page: Page) {
  return !page.isClosed() && page.frames().some((frame) => frame.name() === 'menuframe');
}

async function login(context: BrowserContext, username: string, password: string): Promise<Page> {
  const loginPage = await context.newPage();
  const login = new Loginpage(loginPage);
  await login.goto();
  await login.login(username, password);

  await expect.poll(
    () => context.pages().some(hasMenuFrame),
    { timeout: 15000, message: 'The authenticated application menu did not open' },
  ).toBe(true);

  const appPage = [...context.pages()].reverse().find(hasMenuFrame);
  if (!appPage) {
    throw new Error('The authenticated application page was not found.');
  }
  if (appPage !== loginPage && !loginPage.isClosed()) {
    await loginPage.close();
  }
  return appPage;
}

test.describe('FX transaction maker/checker flow', () => {
  const BASE_READY =
    RUN_FX_TRANSACTION_TEST && MAKER_USER && MAKER_PASS && CHECKER_USER && CHECKER_PASS;

  async function runMakerChecker(context: BrowserContext, transactionData: FxTransactionData) {
    const makerPage = await login(context, MAKER_USER, MAKER_PASS);
    const maker = new FxTransactions(makerPage);
    await maker.openTransactions();
    await maker.openFxTransactionList();
    await maker.openAddForm();
    const transactionNumber = await maker.createTransaction(transactionData);
    await maker.logout();
    await makerPage.close();

    const pagesBeforeChecker = new Set(context.pages());
    const checkerPage = await login(context, CHECKER_USER, CHECKER_PASS);
    const checker = new FxTransactions(checkerPage);
    try {
      await checker.openTransactions();
      await checker.openBranchDashboard();
      const transactionPage = await checker.viewTransaction(transactionNumber);
      await checker.authorizeTransaction(transactionPage, () => createFxManualPostingData(ENV));
      await checker.searchFxListByTransactionNumber(transactionNumber);
    } finally {
      for (const page of context.pages()) {
        if (!pagesBeforeChecker.has(page) && !page.isClosed()) {
          await page.close();
        }
      }
    }
  }

  test('maker submits and checker authorizes a SELL CNSELL transaction (Customer Account)', async ({ context }) => {
    test.skip(
      !BASE_READY || !FX_DATA_CONFIGURED,
      'Set RUN_FX_TRANSACTION_TEST=true, maker/checker credentials, FX_ENTITY_NAME, FX_ACCOUNT_NUMBER, and FX_ORDER_REFERENCE to run this live-transaction test',
    );
    test.setTimeout(300_000);
    await runMakerChecker(context, createFxTransactionData(ENV));
  });

  test('maker submits and checker authorizes a SELL CNSELL transaction (Branch Pool Account)', async ({ context }) => {
    test.skip(
      !BASE_READY || !FX_BRANCH_POOL_CONFIGURED,
      'Set RUN_FX_TRANSACTION_TEST=true, maker/checker credentials, FX_ENTITY_NAME, FX_BRANCH_POOL_ACC_NO, FX_CUSTOMER_ACCOUNT_TRAN_ID, FX_TRAN_ID, FX_PART_TRAN_SERIAL_NUMBER and an order reference to run the Branch Pool test',
    );
    test.setTimeout(300_000);
    await runMakerChecker(context, createFxBranchPoolTransactionData(ENV));
  });
});
