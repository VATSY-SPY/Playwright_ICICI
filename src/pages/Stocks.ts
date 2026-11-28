import { type FrameLocator, type Locator, type Page } from 'playwright/test';
import type { StockDetailsData } from '../testdata/stockEntryData';
import { pauseForPageVisibility } from './pageVisibility';

function extractBillNumber(message: string): string | undefined {
  return /^Record saved successfully,\s*Bill Number is\s+(\d+)$/i.exec(message.trim())?.[1];
}

export class Stocks {
  readonly page: Page;
  readonly menuFrame: FrameLocator;
  readonly topMenuFrame: FrameLocator;
  readonly contentFrame: FrameLocator;
  readonly tabListFrame: FrameLocator;
  readonly stockDataFrame: FrameLocator;
  readonly authorizationDataFrame: FrameLocator;
  readonly loginid: Locator;
  readonly uipassword: Locator;
  readonly buttonLogin: Locator;
  readonly linkTransactions: Locator;
  readonly linkStock: Locator;
  readonly stockTab: Locator;
  readonly buttonAddNewEntry: Locator;
  readonly comboboxTransactionType: Locator;
  readonly buttonAdd: Locator;
  readonly comboboxProduct: Locator;
  readonly comboboxCurrency: Locator;
  readonly issuer: Locator;
  readonly amexCode: Locator;
  readonly prefix: Locator;
  readonly denomination: Locator;
  readonly inventoryType: Locator;
  readonly bookSize: Locator;
  readonly numberOfBooks: Locator;
  readonly quantity: Locator;
  readonly from: Locator;
  readonly to: Locator;
  readonly consignmentRefNo: Locator;
  readonly indentRefNo: Locator;
  readonly remarks: Locator;
  readonly modalDoneSubmit: Locator;
  readonly buttonSubmit: Locator;
  readonly logoutLink: Locator;
  readonly linkSourceAuthorization: Locator;
  readonly linkDestinationAuthorization: Locator;
  readonly linkCnStockInHand: Locator;
  readonly tellerRadio: Locator;
  readonly tellerSearch: Locator;

  constructor(page: Page) {
    this.page = page;
    this.menuFrame = page.frameLocator('frame[name="menuframe"]');
    this.topMenuFrame = page.frameLocator('frame[name="topmenu"]');
    this.contentFrame = page.frameLocator('frame[name="contentframe"]');
    this.tabListFrame = this.contentFrame.frameLocator('iframe[name="TabList"]');
    this.stockDataFrame = this.tabListFrame.frameLocator('iframe[name="fetchDataFrame"]');
    this.authorizationDataFrame = this.tabListFrame.frameLocator('iframe[name="dealdashboarddetails"]');
    this.loginid = page.locator('#loginidField').or(page.locator('[name="loginid"]'));
    this.uipassword = page.locator('#passwordField').or(page.locator('[name="uipassword"]'));
    this.buttonLogin = page
      .getByRole('button', { name: 'Login' })
      .or(page.locator('[name="submit"]'));
    this.linkTransactions = this.menuFrame.getByRole('link', { name: 'Transactions', exact: true });
    this.linkStock = this.menuFrame.getByRole('link', { name: 'Stock', exact: true });
    this.stockTab = this.contentFrame.getByRole('link', { name: 'Stock', exact: true });
    this.buttonAddNewEntry = this.stockDataFrame.getByRole('button', { name: 'Add New Entry' });
    this.comboboxTransactionType = page.locator('#txtTypeElm');
    this.buttonAdd = page.locator('#addMoreEntry');
    this.comboboxProduct = page.locator('#product_select');
    this.comboboxCurrency = page.locator('select[title="Currency"]');
    this.issuer = page.locator('select[tabindex="8"]');
    this.amexCode = page.locator('#amexauthcode');
    this.prefix = page.locator('select[tabindex="9"]');
    this.denomination = page.locator('select[tabindex="10"]');
    this.inventoryType = page.locator('select[title="InventoryType"]');
    this.bookSize = page.locator('#booksize');
    this.numberOfBooks = page.locator('input[name="Number of Books"]');
    this.quantity = page.locator('input[name="Quantity"]');
    this.from = page.locator('input[name="From"]');
    this.to = page.locator('input[name="To"]');
    this.consignmentRefNo = page.locator('input[name="Consignment Ref No"]');
    this.indentRefNo = page.locator('input[name="Indent Ref No"]');
    this.remarks = page.locator('#remarks');
    this.modalDoneSubmit = page.locator('#modalDoneSubmit');
    this.buttonSubmit = page.locator('#submitStockEntry');
    this.logoutLink = this.topMenuFrame.getByRole('link', { name: 'Logout', exact: true });
    this.linkSourceAuthorization = this.contentFrame.getByRole('link', {
      name: 'Source Authorization',
      exact: true,
    });
    this.linkDestinationAuthorization = this.contentFrame.getByRole('link', {
      name: 'Destination Authorization',
      exact: true,
    });
    this.linkCnStockInHand = this.contentFrame.getByRole('link', {
      name: 'CN Stock InHand',
      exact: true,
    });
    this.tellerRadio = page.locator('#teller');
    this.tellerSearch = page.locator('#searchDstBranchIcon');
  }

  async goto() {
    await this.page.goto('http://172.16.2.49:7005/DealProWeb/');
    await pauseForPageVisibility(this.page);
  }

  async login(username: string, password: string) {
    await this.loginid.fill(username);
    await this.uipassword.fill(password);
    await this.buttonLogin.click();
    await pauseForPageVisibility(this.page);
  }

  async openTransactions() {
    await this.linkTransactions.click();
    await pauseForPageVisibility(this.page);
  }

  async openStock() {
    await this.linkStock.click();
    await pauseForPageVisibility(this.page);
  }

  async openStockTab() {
    await this.stockTab.click();
    await pauseForPageVisibility(this.page);
  }

  async openAddNewEntry(): Promise<Stocks> {
    const popupPromise = this.page.waitForEvent('popup', { timeout: 15000 });
    await this.buttonAddNewEntry.click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    await pauseForPageVisibility(popup);
    return new Stocks(popup);
  }

  async selectTransactionType(transactionType: string) {
    await this.comboboxTransactionType.selectOption(transactionType);
  }

  async selectTeller(tellerLoginId: string) {
    await this.tellerRadio.check();
    const popupPromise = this.page.waitForEvent('popup', { timeout: 10000 });
    await this.tellerSearch.click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    await pauseForPageVisibility(popup);
    await popup.locator('#tellerFilter').selectOption('logid');
    await popup.locator('#tellerFilterText').fill(tellerLoginId);
    const resultsLoaded = popup.waitForURL(/hitType=fetch/, { timeout: 15000 });
    await popup.locator('#searchButton').click();
    await resultsLoaded;
    await popup.waitForLoadState('domcontentloaded');
    await pauseForPageVisibility(popup);
    const tellerOptions = popup.locator('a[loginid]');
    const tellerOptionIndex = await tellerOptions.evaluateAll(
      (options, expectedLoginId) =>
        options.findIndex((option) => option.getAttribute('loginid') === expectedLoginId),
      tellerLoginId,
    );
    if (tellerOptionIndex === -1) {
      throw new Error(`Teller "${tellerLoginId}" was not found in the branch lookup.`);
    }
    await tellerOptions.nth(tellerOptionIndex).click();
  }

  async openDetailsForm() {
    await this.buttonAdd.click();
    await this.modalDoneSubmit.waitFor({ state: 'visible' });
  }

  async fillStockDetails(details: StockDetailsData) {
    await this.comboboxProduct.selectOption({ label: details.product });
    await this.comboboxCurrency.selectOption({ label: details.currency });
    await this.denomination.selectOption({ label: details.denomination });
    await this.fillConfiguredText(this.quantity, details.quantity, 'Quantity');
    await this.fillConfiguredText(this.numberOfBooks, details.numberOfBooks, 'Number of Books');
    await this.selectConfiguredOption(this.issuer, details.issuer, 'Issuer');
    await this.fillConfiguredText(this.amexCode, details.amexCode, 'Amex Code');
    await this.selectConfiguredOption(this.prefix, details.prefix, 'Prefix');
    await this.selectConfiguredOption(this.inventoryType, details.inventoryType, 'Inventory Type');
    await this.selectConfiguredOption(this.bookSize, details.bookSize, 'Book Size');
    await this.fillConfiguredText(this.from, details.from, 'From');
    await this.fillConfiguredText(this.to, details.to, 'To');
    await this.fillOptionalReferenceNumbers(details);
    await this.remarks.fill(details.remarks);
  }

  async addEntryDetails() {
    await this.modalDoneSubmit.click();
    await this.modalDoneSubmit.waitFor({ state: 'hidden' });
  }

  async submitEntry(): Promise<string> {
    const responsePromise = this.page.waitForResponse(
      (response) => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'POST' &&
          url.searchParams.get('page') === '/addStock.do' &&
          url.searchParams.get('method') === 'maintainStock'
        );
      },
      { timeout: 30000 },
    );
    const dialogPromise = this.page
      .waitForEvent('dialog', { timeout: 30000 })
      .then(async (dialog) => {
        const message = dialog.message();
        await dialog.accept();
        return message;
      });

    const [response, message] = await Promise.all([
      responsePromise,
      dialogPromise,
      this.buttonSubmit.click(),
    ]);

    if (!response.ok()) {
      throw new Error(`Stock submission failed with HTTP ${response.status()}: ${message}`);
    }
    const savedBillNumber = extractBillNumber(message);
    if (savedBillNumber) {
      return savedBillNumber;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await response.text());
    } catch {
      throw new Error(`Stock submission returned an invalid response: ${message}`);
    }
    if (
      typeof payload !== 'object' ||
      payload === null ||
      Array.isArray(payload) ||
      !('errorCode' in payload)
    ) {
      throw new Error(`Stock submission response was missing its error code: ${message}`);
    }
    const responseData = payload as Record<string, unknown>;
    const errorCode = responseData.errorCode;
    if (
      (typeof errorCode !== 'number' && typeof errorCode !== 'string') ||
      !Number.isFinite(Number(errorCode))
    ) {
      throw new Error(`Stock submission returned an invalid error code: ${message}`);
    }
    if (Number(errorCode) === 1) {
      const errorMessage =
        typeof responseData.errorMesg === 'string'
          ? responseData.errorMesg
          : message;
      throw new Error(`Stock submission failed: ${errorMessage}`);
    }

    const responseBillNumber =
      typeof responseData.billReferenceNo === 'string' ||
      typeof responseData.billReferenceNo === 'number'
        ? String(responseData.billReferenceNo)
        : typeof responseData.billNumber === 'string' || typeof responseData.billNumber === 'number'
          ? String(responseData.billNumber)
          : undefined;
    if (responseBillNumber) {
      return responseBillNumber;
    }

    throw new Error(`Stock submission succeeded without returning a bill number: ${message}`);
  }

  async openSourceAuthorization() {
    await this.linkSourceAuthorization.click();
    await pauseForPageVisibility(this.page);
  }

  async openDestinationAuthorization() {
    await this.linkDestinationAuthorization.click();
    await pauseForPageVisibility(this.page);
  }

  async openCnStockInHand() {
    await this.linkCnStockInHand.click();
    await pauseForPageVisibility(this.page);
  }

  async viewEntryByBillNumber(billNumber: string): Promise<Stocks> {
    await this.waitForAuthorizationList();
    const rows = this.authorizationDataFrame.locator('tr.DataRow');
    const entryCount = await rows.count();
    const entryIndex = await rows.evaluateAll(
      (authorizationRows, expectedBillNumber) =>
        authorizationRows.findIndex((row) =>
          Array.from(row.querySelectorAll('td')).some(
            (cell) => cell.textContent?.trim() === expectedBillNumber,
          ),
        ),
      billNumber,
    );
    if (entryIndex === -1) {
      throw new Error(
        `Authorization entry with bill number "${billNumber}" was not found in ${entryCount} pending entries.`,
      );
    }

    const popupPromise = this.page.waitForEvent('popup', { timeout: 15000 });
    await rows.nth(entryIndex).getByRole('link', { name: 'View', exact: true }).click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    const billNumberInput = popup.locator('input[name="billNumber"]');
    await popup.waitForFunction(
      () => Boolean(document.querySelector<HTMLInputElement>('input[name="billNumber"]')?.value),
      undefined,
      { timeout: 15000 },
    );
    const popupBillNumber = await billNumberInput.inputValue();
    if (popupBillNumber !== billNumber) {
      await popup.close();
      throw new Error(
        `Opened authorization entry "${popupBillNumber}" instead of "${billNumber}".`,
      );
    }

    await popup.locator('#authorize').waitFor({ state: 'visible' });
    await pauseForPageVisibility(popup);
    return new Stocks(popup);
  }

  private async waitForAuthorizationList() {
    await this.authorizationDataFrame.locator('body').waitFor({
      state: 'attached',
      timeout: 15000,
    });

    const listFrame = this.page.frames().find((frame) => frame.name() === 'dealdashboarddetails');
    if (!listFrame) {
      throw new Error('The authorization list frame was not found.');
    }

    await listFrame.waitForFunction(
      () => {
        const text = document.body?.innerText ?? '';
        const rows = document.querySelectorAll('tr.DataRow').length;
        return !/Loading data/i.test(text) && (rows > 0 || /No data found/i.test(text));
      },
      undefined,
      { timeout: 15000 },
    );
  }

  async authorizeEntry() {
    let authorize: Locator | undefined;
    for (const frame of this.page.frames()) {
      const frameAuthorize = frame
        .getByRole('button', { name: /authorize/i })
        .or(frame.locator('#authorize'));
      if (await frameAuthorize.isVisible()) {
        authorize = frameAuthorize;
        break;
      }
    }
    if (!authorize) {
      throw new Error('Authorize control was not found on the entry page.');
    }

    const dialogPromise = this.page.waitForEvent('dialog', { timeout: 30000 }).then(async (dialog) => {
      const message = dialog.message();
      await dialog.accept();
      return message;
    });
    const [, message] = await Promise.all([authorize.click(), dialogPromise]);
    if (!/^Authorization Successful\.?$/i.test(message.trim())) {
      throw new Error(`Authorization failed: ${message}`);
    }
  }

  async logout() {
    await this.logoutLink.click();
    await this.page.waitForFunction(
      () => !Array.from(window.frames).some((frame) => frame.name === 'menuframe'),
      undefined,
      { timeout: 15000 },
    );
    await pauseForPageVisibility(this.page);
  }

  private async fillConfiguredText(locator: Locator, value: string | undefined, field: string) {
    if (value === undefined) {
      return;
    }
    if ((await locator.count()) === 0) {
      throw new Error(`Configured ${field} field was not found.`);
    }
    if (!(await locator.isEditable())) {
      throw new Error(`Configured ${field} field is not editable.`);
    }
    await locator.fill(value);
  }

  private async fillOptionalReferenceNumbers(details: StockDetailsData) {
    const [consignmentVisible, indentVisible] = await Promise.all([
      this.consignmentRefNo.isVisible(),
      this.indentRefNo.isVisible(),
    ]);
    if (!consignmentVisible && !indentVisible) {
      return;
    }
    if (!consignmentVisible || !indentVisible) {
      throw new Error('The stock form must show both reference-number fields or neither.');
    }
    if (details.consignmentRefNo === undefined || details.indentRefNo === undefined) {
      throw new Error('Both stock reference numbers must be configured when the fields are present.');
    }

    await this.fillConfiguredText(
      this.consignmentRefNo,
      details.consignmentRefNo,
      'Consignment Ref No',
    );
    await this.fillConfiguredText(this.indentRefNo, details.indentRefNo, 'Indent Ref No');
  }

  private async selectConfiguredOption(locator: Locator, value: string | undefined, field: string) {
    if (value === undefined) {
      return;
    }
    if ((await locator.count()) === 0) {
      throw new Error(`Configured ${field} field was not found.`);
    }
    if (!(await locator.isEnabled())) {
      throw new Error(`Configured ${field} field is disabled.`);
    }
    await locator.selectOption({ label: value });
  }
}
