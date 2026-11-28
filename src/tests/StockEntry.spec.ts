import { test, expect, type BrowserContext, type Page } from 'playwright/test';
import { Loginpage } from '../pages/Loginpage';
import { Stocks } from '../pages/Stocks';
import { pauseForPageVisibility } from '../pages/pageVisibility';
import { createStockEntryData } from '../testdata/stockEntryData';

const NODE_PROCESS = (globalThis as typeof globalThis & {
  process?: { env?: Record<string, string | undefined>; loadEnvFile?: () => void };
}).process;

try {
  NODE_PROCESS?.loadEnvFile?.(); // loads .env if present (Node 20.12+)
} catch {
  /* no .env file: fall back to real environment variables */
}

const ENV = NODE_PROCESS?.env ?? {};
const MAKER_USER = ENV.DEALPRO_USER ?? '';
const MAKER_PASS = ENV.DEALPRO_PASS ?? '';
const CHECKER_USER = ENV.DEALPRO_CHECKER_USER ?? '';
const CHECKER_PASS = ENV.DEALPRO_CHECKER_PASS ?? '';
const TELLER_LOGIN_ID = ENV.DEALPRO_TELLER_USER ?? 'NILAMM1';

function hasMenuFrame(page: Page) {
  return !page.isClosed() && page.frames().some((frame) => frame.name() === 'menuframe');
}

async function login(context: BrowserContext, user: string, pass: string): Promise<Stocks> {
  const loginPage = await context.newPage();
  await new Loginpage(loginPage).goto();
  const login = new Loginpage(loginPage);
  await login.loginidfield.fill(user);
  await login.passwordfield.fill(pass);
  await login.buttonLogin.click();

  await expect.poll(
    () => context.pages().some(hasMenuFrame),
    { timeout: 15000, message: 'The authenticated application menu did not open' },
  ).toBe(true);

  const appPage = [...context.pages()].reverse().find(hasMenuFrame);
  if (!appPage) {
    throw new Error('The authenticated application page was not found.');
  }
  await pauseForPageVisibility(appPage);
  return new Stocks(appPage);
}

test.describe('Stock module', () => {
  test.skip(
    !MAKER_USER || !MAKER_PASS || !CHECKER_USER || !CHECKER_PASS,
    'Set DEALPRO_USER, DEALPRO_PASS, DEALPRO_CHECKER_USER and DEALPRO_CHECKER_PASS to run this test',
  );

  test('maker creates and checker transfers stock to a teller', async ({ context }) => {
    test.setTimeout(900_000);
    const data = createStockEntryData(Date.now().toString().slice(-8), TELLER_LOGIN_ID);

    // Maker creates AddStock.
    const maker = await login(context, MAKER_USER, MAKER_PASS);
    await maker.openTransactions();
    await maker.openStock();
    await maker.openStockTab();
    const addStock = await maker.openAddNewEntry();
    await addStock.selectTransactionType(data.addStock.transactionType);
    await addStock.openDetailsForm();
    await addStock.fillStockDetails(data.addStock.details);
    await addStock.addEntryDetails();
    const addStockBillNumber = await addStock.submitEntry();
    await maker.logout();

    // Checker authorizes the source stock and transfers it to the configured teller.
    const checker = await login(context, CHECKER_USER, CHECKER_PASS);
    await checker.openTransactions();
    await checker.openStock();
    await checker.openSourceAuthorization();
    const sourceEntry = await checker.viewEntryByBillNumber(addStockBillNumber);
    await sourceEntry.authorizeEntry();
    await checker.openCnStockInHand();

    await checker.openStockTab();
    const transferOut = await checker.openAddNewEntry();
    await transferOut.selectTransactionType(data.transferOutToTeller.transactionType);
    await transferOut.selectTeller(data.transferOutToTeller.tellerLoginId);
    await transferOut.openDetailsForm();
    await transferOut.fillStockDetails(data.transferOutToTeller.details);
    await transferOut.addEntryDetails();
    const transferBillNumber = await transferOut.submitEntry();
    await checker.logout();

    // Maker authorizes the destination transfer.
    const makerAgain = await login(context, MAKER_USER, MAKER_PASS);
    await makerAgain.openTransactions();
    await makerAgain.openStock();
    await makerAgain.openDestinationAuthorization();
    const destinationEntry = await makerAgain.viewEntryByBillNumber(transferBillNumber);
    await destinationEntry.authorizeEntry();
    await makerAgain.openCnStockInHand();
  });
});
