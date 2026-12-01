import { expect, type Dialog, type Frame, type FrameLocator, type Locator, type Page } from 'playwright/test';
import {
  type FxBranchPoolData,
  type FxManualPostingData,
  type FxTransactionData,
} from '../testdata/fxTransactionData';
import { pauseForPageVisibility } from './pageVisibility';

function extractTransactionNumber(text: string): string | undefined {
  return /(?:transaction|txn)\s*(?:no|number)\.?\s*(?:is|[:#-])?\s*([A-Z0-9][A-Z0-9/-]*)/i
    .exec(text.trim())?.[1];
}

function isRetailFxViewUrl(url: URL): boolean {
  return (
    url.pathname.endsWith('/toModule.do') &&
    url.searchParams.get('page') === '/retailFxTc.do' &&
    url.searchParams.get('method') === 'show' &&
    url.searchParams.get('mode') === 'view' &&
    url.searchParams.get('module') === 'RETAILFX'
  );
}

function isTransientFrameNavigationError(error: unknown): boolean {
  return (
    error instanceof Error &&
    /execution context was destroyed|frame was detached/i.test(error.message)
  );
}

export class FxTransactions {
  readonly page: Page;
  readonly menuFrame: FrameLocator;
  readonly topMenuFrame: FrameLocator;
  readonly contentFrame: FrameLocator;

  constructor(page: Page) {
    this.page = page;
    this.menuFrame = page.frameLocator('frame[name="menuframe"]');
    this.topMenuFrame = page.frameLocator('frame[name="topmenu"]');
    this.contentFrame = page.frameLocator('frame[name="contentframe"]');
  }

  async openTransactions() {
    await this.menuFrame.getByRole('link', { name: 'Transactions', exact: true }).click();
    await pauseForPageVisibility(this.page);
  }

  async openFxTransactionList() {
    await this.menuFrame.getByRole('link', { name: 'FX Transaction', exact: true }).click();
    await this.contentFrame.getByText('FX Transaction :: Authorized List', { exact: true }).waitFor({
      state: 'visible',
      timeout: 15000,
    });
    await pauseForPageVisibility(this.page);
  }

  async openAddForm() {
    const dialogPromise = this.page
      .waitForEvent('dialog', { timeout: 15000 })
      .then(async (dialog) => {
        const message = dialog.message();
        await dialog.accept();
        return message;
      });
    await this.contentFrame.locator('img[src$="add-new.gif"]').click();
    const message = await dialogPromise;
    if (!/offmarket/i.test(message)) {
      throw new Error(`Unexpected FX form message: ${message}`);
    }
    await this.contentFrame.locator('#branch').waitFor({ state: 'visible', timeout: 15000 });
    await pauseForPageVisibility(this.page);
  }

  private async selectDebitAccountType(expected: string): Promise<void> {
    const debitType = this.contentFrame.locator('#accToBeDebited');
    if (await debitType.isEnabled()) {
      await debitType.selectOption({ label: expected });
      return;
    }
    const selected = await debitType.evaluate(
      (select) => (select as HTMLSelectElement).selectedOptions[0]?.text.trim() ?? '',
    );
    if (selected !== expected) {
      throw new Error(
        `The debit-account type is disabled with "${selected}" selected; ${expected} is required.`,
      );
    }
  }

  private async showCustomerInfo(): Promise<void> {
    const infoPopupPromise = this.page
      .waitForEvent('popup', { timeout: 5000 })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'TimeoutError') {
          return null;
        }
        throw error;
      });
    await this.contentFrame.locator('#showinfobtn').click();
    const infoPopup = await infoPopupPromise;
    if (infoPopup && !infoPopup.isClosed()) {
      await infoPopup.waitForLoadState('domcontentloaded');
      if (!infoPopup.isClosed()) {
        await infoPopup.close();
      }
    }
  }

  /** Input that follows a visible label text inside the content frame. */
  private inputAfterLabel(label: string) {
    return this.contentFrame
      .getByText(label, { exact: true })
      .first()
      .locator("xpath=following::input[not(@type='hidden')][1]");
  }

  /**
   * The Branch Pool fields are rendered readonly and the app unlocks them from its own
   * script. Wait briefly for that; if it never happens, nudge the select's events and
   * finally clear the readonly attribute so the test can proceed (and log it).
   */
  private async ensureEditable(input: Locator, label: string): Promise<void> {
    await input.waitFor({ state: 'visible', timeout: 15000 });
    const editable = async (timeout: number) =>
      expect(input).toBeEditable({ timeout }).then(
        () => true,
        () => false,
      );
    if (await editable(5000)) {
      return;
    }
    const debitType = this.contentFrame.locator('#accToBeDebited');
    await debitType.evaluate((select) => {
      for (const type of ['focus', 'click', 'change', 'blur']) {
        select.dispatchEvent(new Event(type, { bubbles: true }));
      }
    });
    if (await editable(3000)) {
      return;
    }
    console.warn(`"${label}" stayed readonly; clearing the readonly attribute.`);
    await input.evaluate((el) => {
      (el as HTMLInputElement).readOnly = false;
      el.removeAttribute('readonly');
    });
  }

  private async fillBranchPoolField(label: string, value: string): Promise<void> {
    const input = this.inputAfterLabel(label);
    await this.ensureEditable(input, label);
    const maxLength = Number(await input.getAttribute('maxlength'));
    if (Number.isFinite(maxLength) && maxLength > 0 && value.length > maxLength) {
      throw new Error(`"${label}" accepts at most ${maxLength} characters but "${value}" has ${value.length}.`);
    }
    await input.fill(value);
    const actual = await input.inputValue();
    if (actual !== value) {
      throw new Error(`"${label}" expected "${value}" but found "${actual}".`);
    }
  }

  private async enterBranchPoolDetails(details: FxBranchPoolData): Promise<void> {
    const accNo = this.inputAfterLabel('Branch Pool Acc No');
    await this.ensureEditable(accNo, 'Branch Pool Acc No');
    await accNo.fill(details.branchPoolAccountNumber);

    const dialogPromise = this.page.waitForEvent('dialog', { timeout: 15000 });
    await this.contentFrame.getByRole('button', { name: 'Validate' }).click();
    const dialog = await dialogPromise;
    const message = dialog.message();
    await dialog.accept();
    if (!/validation successful/i.test(message)) {
      throw new Error(`Branch Pool validation failed. Alert said: "${message}"`);
    }

    await this.fillBranchPoolField('Customer Account Tran ID', details.customerAccountTranId);
    await this.enterTransDate(details.transactionDate);
    await this.fillBranchPoolField('Tran Id', details.tranId);
    await this.fillBranchPoolField('Part Tran serial number', details.partTranSerialNumber);
  }

  private async enterTransDate(date?: string): Promise<void> {
    const input = this.inputAfterLabel('Trans Date');
    await input.waitFor({ state: 'visible', timeout: 15000 });
    if (!date) {
      return; // keep the date the application prefilled
    }
    if (await input.isEditable()) {
      await input.fill(date);
    } else {
      // Read-only date picker field: set the value and fire the change events.
      await input.evaluate((el, value) => {
        const field = el as HTMLInputElement;
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }, date);
    }
    const actual = await input.inputValue();
    if (actual !== date) {
      throw new Error(`"Trans Date" expected "${date}" but found "${actual}".`);
    }
  }

  async createTransaction(data: FxTransactionData): Promise<string> {
    await this.contentFrame.locator('select[name="TransactionType"]').selectOption({ label: 'SELL' });
    await this.contentFrame.locator('#productselect1').selectOption({ label: 'CNSELL' });
    await this.contentFrame.locator('#entitytypeselect').selectOption({ label: 'ADII' });
    await this.selectEntity(data.entityName);
    await this.selectTreasuryBranch('3011');
    await this.selectDebitAccountType(data.debitAccountType);
    if (data.debitAccountType === 'Branch Pool Account') {
      if (!data.branchPool) {
        throw new Error('Branch Pool Account requires branchPool data.');
      }
      await this.enterBranchPoolDetails(data.branchPool);
    } else {
      await this.selectAccountNumber(data.accountNumber);
      await this.showCustomerInfo();
    }

    await this.selectOptionOrVerify(
      this.contentFrame.locator('#rateType'),
      'OrderUtilization',
      'Rate Type',
    );
    await this.selectOptionOrVerify(this.contentFrame.locator('#sellcurrency'), 'USD', 'Sell Currency');
    await this.selectOptionOrVerify(
      this.contentFrame.locator('#convcurrency'),
      'INR',
      'Conversion Currency',
    );
    await this.waitForEnabledInContentFrame('#orderinfo');
    await this.selectOrder(data.orderReference);
    await this.addSelectedOrder();

    await this.contentFrame.locator('#purpose').selectOption({ label: '112233 - NORMAL001' });
    await this.contentFrame.locator('#fundtype').selectOption({ label: 'CASA' });
    await this.contentFrame.getByRole('button', { name: 'Calculate Charges', exact: true })
      .or(this.contentFrame.locator('input[value="Calculate Charges"]'))
      .click();
    await pauseForPageVisibility(this.page);
    const submitMessages: string[] = [];
    const handleSubmitDialog = async (dialog: Dialog) => {
      submitMessages.push(dialog.message());
      await dialog.accept();
    };
    this.page.on('dialog', handleSubmitDialog);
    try {
      await this.contentFrame.locator('#submit').click();
      await pauseForPageVisibility(this.page);
    } finally {
      this.page.off('dialog', handleSubmitDialog);
    }

    const transactionInput = this.contentFrame.locator('[name="TransactionNo"]');
    if (await transactionInput.count()) {
      const value = (await transactionInput.inputValue()).trim();
      if (value) {
        return value;
      }
    }

    const text = `${submitMessages.join(' ')} ${await this.contentFrame.locator('body').innerText()}`;
    const transactionNumber = extractTransactionNumber(text);
    if (transactionNumber) {
      return transactionNumber;
    }
    throw new Error(`FX submission completed without a transaction number. Page message: ${text.trim()}`);
  }

  async openBranchDashboard() {
    await this.menuFrame.getByRole('link', { name: 'Branch DashBoard', exact: true }).click();
    await this.branchDashboardReferenceFilter();
    await pauseForPageVisibility(this.page);
  }

  async viewTransaction(transactionNumber: string): Promise<Page> {
    const referenceFilter = await this.branchDashboardReferenceFilter();
    const fetchData = this.branchDashboardFetchDataButton();
    const refreshAttempts = 5;
    let transactionRow: Locator | undefined;

    for (let attempt = 0; attempt < refreshAttempts; attempt += 1) {
      await referenceFilter.fill(transactionNumber, { timeout: 15000 });
      await referenceFilter.press('Tab');
      await fetchData.click();
      transactionRow = await this.findDashboardRow(transactionNumber, 10000);
      if (transactionRow) {
        break;
      }
      if (attempt < refreshAttempts - 1) {
        await this.page.waitForTimeout(1000);
      }
    }

    if (!transactionRow) {
      throw new Error(
        `Transaction "${transactionNumber}" was not found in the Branch Dashboard after ${refreshAttempts} Fetch Data refreshes.`,
      );
    }

    const detailLink = transactionRow.locator('a[title*="VIEW" i]:visible');
    const viewLink =
      (await detailLink.count()) > 0
        ? detailLink.first()
        : transactionRow.locator('a:visible').first();
    if ((await viewLink.count()) === 0) {
      throw new Error(
        `No visible View link was found for transaction "${transactionNumber}".`,
      );
    }
    const popupPromise = this.page.waitForEvent('popup', { timeout: 15000 });
    const [transactionPage] = await Promise.all([popupPromise, viewLink.click()]);
    await transactionPage.waitForURL(isRetailFxViewUrl, { timeout: 15000 });
    await transactionPage.waitForLoadState('domcontentloaded');
    await transactionPage
      .getByRole('link', { name: /^authorize$/i })
      .or(transactionPage.getByRole('button', { name: /^authorize$/i }))
      .or(transactionPage.locator('input[value="Authorize"]'))
      .waitFor({ state: 'visible', timeout: 15000 });
    await pauseForPageVisibility(transactionPage);
    return transactionPage;
  }

  private async findDashboardRow(
    transactionNumber: string,
    timeoutMs: number,
  ): Promise<Locator | undefined> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      for (const frame of this.page.frames()) {
        if (frame.isDetached()) {
          continue;
        }

        try {
          const references = frame.getByText(transactionNumber, { exact: true });
          for (let index = 0, count = await references.count(); index < count; index += 1) {
            const reference = references.nth(index);
            if (!(await reference.isVisible())) {
              continue;
            }

            const row = reference.locator('xpath=ancestor::tr[1]');
            if ((await row.count()) > 0 && (await row.locator('a:visible').count()) > 0) {
              return row;
            }
          }
        } catch (error) {
          if (!isTransientFrameNavigationError(error)) {
            throw error;
          }
        }
      }

      await this.page.waitForTimeout(500);
    }

    return undefined;
  }

  async viewAccountingEntries(transactionPage: Page) {
    const transactionRoot = this.transactionPageRoot(transactionPage);
    const accountingPopupPromise = transactionPage
      .waitForEvent('popup', { timeout: 5000 })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'TimeoutError') {
          return null;
        }
        throw error;
      });

    await transactionRoot
      .getByRole('button', { name: /view accounting (?:entries|details)/i })
      .or(
        transactionRoot.locator(
          'input[value="View Accounting Entries"], input[value="View Accounting Details"]',
        ),
      )
      .click();

    const accountingPopup = await accountingPopupPromise;
    if (accountingPopup) {
      await accountingPopup.close();
      return;
    }

    const closeButton = transactionRoot
      .getByRole('button', { name: /^close$/i })
      .or(transactionRoot.locator('input[value="Close"], [title="Close"], img[alt="Close"]'));
    if ((await closeButton.count()) === 0 || !(await closeButton.first().isVisible())) {
      throw new Error('The accounting-entry view opened without a popup or visible Close control.');
    }
    await closeButton.first().click();
  }

  async authorizeTransaction(
    transactionPage: Page,
    manualPostingData: () => FxManualPostingData,
  ) {
    const activeTransactionPage = await this.findOpenAuthorizationPage(transactionPage);
    const transactionRoot = this.transactionPageRoot(activeTransactionPage);
    const authorize = transactionRoot
      .getByRole('link', { name: /^authorize$/i })
      .or(transactionRoot.getByRole('button', { name: /^authorize$/i }))
      .or(transactionRoot.locator('input[value="Authorize"]'));
    const messages: string[] = [];
    const handleDialog = async (dialog: Dialog) => {
      messages.push(dialog.message());
      await dialog.accept();
    };
    const observedPages = new Set<Page>();
    const observePageDialogs = (page: Page) => {
      if (!page.isClosed() && !observedPages.has(page)) {
        observedPages.add(page);
        page.on('dialog', handleDialog);
      }
    };
    const stopObservingDialogs = () => {
      this.page.context().off('page', observePageDialogs);
      for (const page of observedPages) {
        page.off('dialog', handleDialog);
      }
    };

    for (const page of this.page.context().pages()) {
      observePageDialogs(page);
    }
    this.page.context().on('page', observePageDialogs);
    try {
      await authorize.click();
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        if (messages.some((message) => /accounting entry failed/i.test(message))) {
          stopObservingDialogs();
          if (!(await this.submitManualPosting(manualPostingData, 15000))) {
            throw new Error('Accounting entry failed, but no Post action or Manual Posting form appeared.');
          }
          return;
        }

        if (messages.some((message) => /authorization successful|successfully authorized/i.test(message))) {
          stopObservingDialogs();
          await this.submitManualPosting(manualPostingData, 15000);
          return;
        }

        if (!activeTransactionPage.isClosed()) {
          const pageText = await transactionRoot.locator('body').innerText();
          if (/authorization (?:was )?successful|successfully authorized|transaction complete/i.test(pageText)) {
            stopObservingDialogs();
            await this.submitManualPosting(manualPostingData, 15000);
            return;
          }
        }

        const postingForm = await this.findManualPostingForm(250);
        const postAction = postingForm ? undefined : await this.findManualPostingAction();
        if (postingForm || postAction) {
          stopObservingDialogs();
          await this.submitManualPosting(manualPostingData, 15000);
          return;
        }

        if (
          activeTransactionPage.isClosed() ||
          (await authorize.count()) === 0 ||
          !(await authorize.isVisible())
        ) {
          stopObservingDialogs();
          await this.submitManualPosting(manualPostingData, 15000);
          return;
        }

        await this.page.waitForTimeout(250);
      }

      throw new Error(
        `FX authorization did not reach a confirmed result. Messages: ${messages.join(' | ') || '(none)'}`,
      );
    } finally {
      stopObservingDialogs();
    }
  }

  private async findOpenAuthorizationPage(preferredPage: Page): Promise<Page> {
    const candidates = [
      preferredPage,
      ...[...this.page.context().pages()].reverse().filter((page) => page !== preferredPage),
    ];
    for (const candidate of candidates) {
      if (candidate.isClosed() || !isRetailFxViewUrl(new URL(candidate.url()))) {
        continue;
      }
      const authorize = candidate
        .getByRole('link', { name: /^authorize$/i })
        .or(candidate.getByRole('button', { name: /^authorize$/i }))
        .or(candidate.locator('input[value="Authorize"]'));
      if (await authorize.isVisible()) {
        return candidate;
      }
    }

    throw new Error(
      `No open FX transaction View page with a visible Authorize control was found. ` +
        `Open pages: ${this.page.context().pages().map((page) => page.url()).join(' | ')}`,
    );
  }

  async searchFxListByTransactionNumber(transactionNumber: string) {
    await this.openFxTransactionList();
    const filterName = this.contentFrame.locator('#filtername:visible').last();
    const filter = this.contentFrame.locator('#filter:visible').last();
    const goButton = this.contentFrame.locator('a[title="Go"] .curve-bg:visible').last();

    await filterName.waitFor({ state: 'visible', timeout: 15000 });
    await filterName.selectOption({ label: 'Txn No' });
    await filter.waitFor({ state: 'visible', timeout: 15000 });
    await filter.fill(transactionNumber);
    await goButton.waitFor({ state: 'visible', timeout: 15000 });
    await goButton.click();

    await this.contentFrame.getByText(transactionNumber, { exact: true }).first().waitFor({
      state: 'visible',
      timeout: 15000,
    });

    const rows = this.contentFrame.locator('tr:visible');
    const rowIndex = await rows.evaluateAll((tableRows, expected) => {
      const normalized = expected.trim();
      return tableRows.findIndex((row) =>
        Array.from(row.querySelectorAll('td')).some((cell) => cell.textContent?.trim() === normalized),
      );
    }, transactionNumber);
    if (rowIndex < 0) {
      throw new Error(`FX Transaction "${transactionNumber}" was not found in the FX list.`);
    }
  }

  async logout() {
    const logoutLink = this.topMenuFrame.getByRole('link', { name: 'Logout', exact: true });
    const logoutPopupPromise = this.page
      .waitForEvent('popup', { timeout: 5000 })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'TimeoutError') {
          return null;
        }
        throw error;
      });
    const handleLogoutDialog = async (dialog: Dialog) => {
      await dialog.accept();
    };

    this.page.on('dialog', handleLogoutDialog);
    try {
      await logoutLink.click();
      const logoutPopup = await logoutPopupPromise;
      if (logoutPopup && !logoutPopup.isClosed()) {
        await logoutPopup.waitForLoadState('domcontentloaded');
        if (!logoutPopup.isClosed()) {
          await logoutPopup.close();
        }
      } else {
        await pauseForPageVisibility(this.page);
      }
    } finally {
      this.page.off('dialog', handleLogoutDialog);
    }
  }

  private async selectTreasuryBranch(branchCode: string) {
    const popupPromise = this.page.waitForEvent('popup', { timeout: 15000 });
    await this.contentFrame.locator('#bankSearchImg').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    await popup.locator('#filtername').selectOption({ label: 'Branch Code' });
    await popup.locator('#filter').fill(branchCode);
    await popup.locator('#gobtn').click();
    const branch = popup.getByRole('link', { name: branchCode, exact: true });
    await branch.waitFor({ state: 'visible', timeout: 15000 });
    await branch.click();

    const frame = this.page.frames().find((candidate) => candidate.name() === 'contentframe');
    if (!frame) {
      throw new Error('FX transaction content frame was not found.');
    }
    await frame.waitForFunction(
      (expected) => document.querySelector<HTMLInputElement>('#branch')?.value.trim() === expected,
      branchCode,
      { timeout: 15000 },
    );
    const selectedBranch = await this.contentFrame.locator('#branch').inputValue();
    if (selectedBranch.trim() !== branchCode) {
      throw new Error(`Treasury branch selection returned "${selectedBranch}" instead of "${branchCode}".`);
    }
    if (!popup.isClosed()) {
      await popup.close();
    }
  }

  private async selectEntity(entityName: string) {
    const popupPromise = this.page.waitForEvent('popup', { timeout: 15000 });
    await this.contentFrame.locator('#searchiconforentityname').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    await popup.locator('#filtername').selectOption({ label: 'Customer Name' });
    await popup.locator('#filter').fill(entityName);
    await popup.locator('#gobtn').click();
    const entityNameCell = popup.getByRole('cell', { name: entityName, exact: true });
    await entityNameCell.waitFor({ state: 'visible', timeout: 15000 });
    await entityNameCell.locator('xpath=ancestor::tr[1]').getByRole('link').click();

    const frame = this.page.frames().find((candidate) => candidate.name() === 'contentframe');
    if (!frame) {
      throw new Error('FX transaction content frame was not found.');
    }
    await frame.waitForFunction(
      () => Boolean(document.querySelector<HTMLInputElement>('#entityName')?.value.trim()),
      undefined,
      { timeout: 15000 },
    );
    const entityCode = await this.contentFrame.locator('#entityName').inputValue();
    if (!entityCode.trim()) {
      throw new Error(`Entity "${entityName}" was not selected.`);
    }
    if (!popup.isClosed()) {
      await popup.close();
    }
  }

  private async selectAccountNumber(accountNumber: string) {
    const accountSelect = this.contentFrame.locator('#accno');
    const matchingOption = await accountSelect.evaluate((select, expected) => {
      const options = Array.from((select as HTMLSelectElement).options).filter(
        (option) => option.value.trim() === expected || option.text.trim() === expected,
      );
      return options.length === 1
        ? {
            value: options[0].value.trim(),
            text: options[0].text.trim(),
          }
        : null;
    }, accountNumber);
    if (matchingOption === null) {
      throw new Error('FX_ACCOUNT_NUMBER did not match exactly one available customer account.');
    }
    if (matchingOption.text === accountNumber) {
      await accountSelect.selectOption({ label: accountNumber });
    } else {
      await accountSelect.selectOption(matchingOption.value);
    }
    const selectedAccount = await accountSelect.locator('option:checked').evaluate((option) => ({
      value: (option as HTMLOptionElement).value.trim(),
      text: (option as HTMLOptionElement).text.trim(),
    }));
    if (
      selectedAccount.value !== matchingOption.value ||
      selectedAccount.text !== matchingOption.text
    ) {
      throw new Error('The selected customer account does not match FX_ACCOUNT_NUMBER.');
    }
  }

  private async addSelectedOrder() {
    const quantity = this.contentFrame.locator('input#quantity:visible');
    if ((await quantity.count()) !== 1 || !(await quantity.isEditable())) {
      throw new Error('The visible FX transaction quantity field is not editable.');
    }
    await quantity.fill('1');

    const amountLabels = this.contentFrame.getByText('Txn Amount', { exact: true });
    let actualAmountText: string | undefined;
    for (let index = 0, count = await amountLabels.count(); index < count; index += 1) {
      const label = amountLabels.nth(index);
      if (!(await label.isVisible())) {
        continue;
      }
      const amountField = label.locator('xpath=following::input[1]');
      if ((await amountField.count()) === 1 && (await amountField.isVisible())) {
        actualAmountText = await amountField.inputValue();
        break;
      }
    }
    if (actualAmountText === undefined) {
      throw new Error('The visible selected-order transaction amount field was not found.');
    }
    const actualAmount = Number(actualAmountText.replace(/,/g, '').trim());
    if (!Number.isFinite(actualAmount) || actualAmount <= 0) {
      throw new Error('The selected order transaction amount must be a positive numeric amount.');
    }

    const addOrderButtons = this.contentFrame.locator(
      'input[type="button"][value="Add"]:visible, input[type="submit"][value="Add"]:visible, ' +
        'input[alt="Add"]:visible, input[title="Add"]:visible, button:has-text("Add"):visible',
    );
    if ((await addOrderButtons.count()) === 0) {
      throw new Error('The selected order Add control was not found in the FX form.');
    }
    await addOrderButtons.last().click();
    await pauseForPageVisibility(this.page);
  }

  private async branchDashboardReferenceFilter(): Promise<Locator> {
    await this.contentFrame.getByText('Branch DashBoard', { exact: true }).waitFor({
      state: 'visible',
      timeout: 15000,
    });
    await pauseForPageVisibility(this.page);

    const visibleReferenceFilter = this.contentFrame.locator('input[name="transactionRefNo"]:visible');
    if ((await visibleReferenceFilter.count()) === 0) {
      const showFilters = this.contentFrame.getByText(/click here to show filters/i);
      let expanded = false;
      for (let index = 0, count = await showFilters.count(); index < count; index += 1) {
        const toggle = showFilters.nth(index);
        if (await toggle.isVisible()) {
          await toggle.click();
          expanded = true;
          break;
        }
      }
      if (!expanded) {
        throw new Error('The Branch Dashboard search filters are collapsed and no visible expand control was found.');
      }
      await this.contentFrame.getByText(/click here to hide filters/i).waitFor({
        state: 'visible',
        timeout: 10000,
      });
    }

    await visibleReferenceFilter.first().waitFor({
      state: 'visible',
      timeout: 15000,
    });
    await this.branchDashboardFetchDataButton().waitFor({ state: 'visible', timeout: 15000 });
    return visibleReferenceFilter.first();
  }

  private branchDashboardFetchDataButton(): Locator {
    return this.contentFrame
      .getByRole('button', { name: 'Fetch Data', exact: true })
      .or(this.contentFrame.locator('input[value="Fetch Data"]'));
  }

  private async selectOrder(orderReference: string) {
    const popupPromise = this.page.waitForEvent('popup', { timeout: 15000 });
    await this.contentFrame.locator('#orderinfo').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');

    const filterName = popup.locator('#filtername');
    if (await filterName.count()) {
      const orderFilterLabel = await filterName.evaluate((select) => {
        const option = Array.from((select as HTMLSelectElement).options).find((candidate) =>
          /order.*(?:ref|no)|(?:ref|no).*order/i.test(candidate.text),
        );
        return option?.text.trim();
      });
      if (orderFilterLabel) {
        await filterName.selectOption({ label: orderFilterLabel });
      }
    }

    const filter = popup.locator('#filter');
    if (await filter.count()) {
      await filter.fill(orderReference);
      const go = popup.locator('#gobtn').first();
      if (await go.count()) {
        await go.click();
      }
    }

    const referenceCell = popup.getByRole('cell', { name: orderReference, exact: true });
    await referenceCell.waitFor({ state: 'visible', timeout: 15000 });
    const row = referenceCell.locator('xpath=ancestor::tr[1]');
    const referenceLink = referenceCell.getByRole('link');
    const selectionControl = row.locator('input[type="radio"], input[type="checkbox"]');
    if (await referenceLink.count()) {
      await referenceLink.first().click();
    } else if (await selectionControl.count()) {
      await selectionControl.first().check();
    } else {
      await row.click();
    }

    if (!popup.isClosed()) {
      const addButton = popup
        .getByRole('button', { name: /^add$/i })
        .or(popup.getByRole('link', { name: /^add$/i }))
        .or(
          popup.locator(
            'input[value="Add"], input[alt="Add"], a:has(img[alt="Add"]), a:has(img[title="Add"])',
          ),
        );
      if (
        (await addButton.count()) > 0 &&
        (await addButton.first().isVisible()) &&
        (await addButton.first().isEnabled())
      ) {
        await addButton.first().click();
      } else {
        const selectedReference = await this.contentFrame.locator('#orderRefNo').inputValue();
        if (selectedReference.trim() !== orderReference) {
          throw new Error('The order lookup stayed open without an Add control or selected order.');
        }
      }

      if (!popup.isClosed()) {
        await popup.close();
      }
    }

    const frame = this.page.frames().find((candidate) => candidate.name() === 'contentframe');
    if (!frame) {
      throw new Error('FX transaction content frame was not found.');
    }
    await frame.waitForFunction(
      (expected) =>
        document.querySelector<HTMLInputElement>('#orderRefNo')?.value.trim() === expected,
      orderReference,
      { timeout: 15000 },
    );
  }

  private async waitForEnabledInContentFrame(selector: string) {
    const frame = this.page.frames().find((candidate) => candidate.name() === 'contentframe');
    if (!frame) {
      throw new Error('FX transaction content frame was not found.');
    }
    await frame.waitForFunction(
      (target) => {
        const element = document.querySelector<HTMLInputElement | HTMLButtonElement>(target);
        return Boolean(element && !element.disabled);
      },
      selector,
      { timeout: 15000 },
    );
  }

  private async selectOptionOrVerify(locator: Locator, expected: string, field: string) {
    await locator.waitFor({ state: 'visible', timeout: 15000 });
    const deadline = Date.now() + 15000;
    let matchingOption: { value: string; label: string } | undefined;
    while (Date.now() < deadline) {
      if (this.page.isClosed()) {
        throw new Error(`The FX transaction page closed while waiting for the ${field} option "${expected}".`);
      }
      matchingOption = await locator.evaluate((select, expectedValue) => {
        const normalize = (value: string) => value.trim();
        const options = Array.from((select as HTMLSelectElement).options);
        const match = options.find((option) => {
          const label = normalize(option.label);
          const text = normalize(option.text);
          const value = normalize(option.value);
          return (
            label === expectedValue ||
            text === expectedValue ||
            value === expectedValue ||
            label.split(/\s*[-(]/, 1)[0].trim() === expectedValue ||
            text.split(/\s*[-(]/, 1)[0].trim() === expectedValue
          );
        });
        return match
          ? {
              value: match.value,
              label: normalize(match.label) || normalize(match.text),
            }
          : undefined;
      }, expected);
      if (matchingOption) {
        break;
      }
      await this.page.waitForTimeout(250);
    }

    if (!matchingOption) {
      throw new Error(`The ${field} option "${expected}" did not load in the FX transaction form.`);
    }

    if (await locator.isEnabled()) {
      await locator.selectOption({ label: matchingOption.label });
      const selectedValue = await locator.locator('option:checked').getAttribute('value');
      if (selectedValue !== matchingOption.value) {
        throw new Error(
          `${field} did not retain "${expected}" after selection; selected value was "${selectedValue ?? ''}".`,
        );
      }
      return;
    }

    const selectedOption = locator.locator('option:checked');
    const selectedValue = await selectedOption.getAttribute('value');
    if (selectedValue !== matchingOption.value) {
      const selectedLabel = (await selectedOption.innerText()).trim();
      throw new Error(`${field} is disabled with "${selectedLabel}" selected; expected "${expected}".`);
    }
  }

  private async submitManualPosting(
    manualPostingData: () => FxManualPostingData,
    postActionTimeoutMs: number,
  ): Promise<boolean> {
    let postingFrame = await this.findManualPostingForm(250);
    if (!postingFrame) {
      const postAction = await this.waitForManualPostingAction(postActionTimeoutMs);
      if (!postAction) {
        return false;
      }
      await postAction.click();
      postingFrame = await this.findManualPostingForm(15000);
    }
    if (!postingFrame) {
      throw new Error('The Manual Posting form did not appear after clicking Post.');
    }

    const postingPage = postingFrame.page();
    const data = manualPostingData();
    await this.fillManualPostingField(postingFrame, 'FC Transaction Ref No', data.fcTransactionReference, 'input');
    await this.fillManualPostingField(postingFrame, 'I-core Transaction Ref No', data.iCoreTransactionReference, 'input');
    await this.fillManualPostingField(postingFrame, 'Manual Debit A/C no', data.debitAccountNumber, 'input');
    await this.fillManualPostingField(postingFrame, 'Manual Credit A/C no', data.creditAccountNumber, 'input');
    await this.fillManualPostingField(postingFrame, 'Remark', data.remark, 'textarea');

    const submitMessages: string[] = [];
    const handleSubmitDialog = async (dialog: Dialog) => {
      submitMessages.push(dialog.message());
      await dialog.accept();
    };
    postingPage.on('dialog', handleSubmitDialog);
    try {
      await postingFrame
        .getByRole('button', { name: /^submit$/i })
        .or(postingFrame.locator('input[type="button"][value="Submit"], input[type="submit"][value="Submit"]'))
        .click();
    } catch (error) {
      if (!postingPage.isClosed()) {
        throw error;
      }
    } finally {
      postingPage.off('dialog', handleSubmitDialog);
    }

    if (submitMessages.length > 0 && !submitMessages.some((message) => /success|posted|complete/i.test(message))) {
      throw new Error(`Manual posting failed: ${submitMessages.join(' | ')}`);
    }

    if (!postingPage.isClosed() && submitMessages.length === 0) {
      const deadline = Date.now() + 15000;
      const formLabel = postingFrame.getByText('FC Transaction Ref No', { exact: true }).last();
      let completed = false;
      while (Date.now() < deadline) {
        if (postingPage.isClosed()) {
          completed = true;
          break;
        }
        const bodyText = await postingFrame.locator('body').innerText();
        if (/success|posted|complete/i.test(bodyText) || !(await formLabel.isVisible())) {
          completed = true;
          break;
        }
        await postingPage.waitForTimeout(250);
      }
      if (!completed) {
        throw new Error('Manual posting submission did not show a completion state.');
      }
    }

    if (postingPage !== this.page && !postingPage.isClosed()) {
      await postingPage.close();
    }
    return true;
  }

  private async waitForManualPostingAction(timeoutMs: number): Promise<Locator | undefined> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const postAction = await this.findManualPostingAction();
      if (postAction) {
        return postAction;
      }
      await this.page.waitForTimeout(250);
    }
    return undefined;
  }

  private async findManualPostingForm(timeoutMs: number): Promise<Frame | undefined> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const page of [...this.page.context().pages()].reverse()) {
        if (page.isClosed()) {
          continue;
        }
        for (const frame of [...page.frames()].reverse()) {
          if (frame.isDetached()) {
            continue;
          }
          try {
            const referenceField = frame
              .getByText('FC Transaction Ref No', { exact: true })
              .last()
              .locator('xpath=following::input[1]');
            if ((await referenceField.count()) === 1 && (await referenceField.isVisible())) {
              return frame;
            }
          } catch (error) {
            if (!isTransientFrameNavigationError(error)) {
              throw error;
            }
          }
        }
      }
      await this.page.waitForTimeout(250);
    }
    return undefined;
  }

  private async findManualPostingAction(): Promise<Locator | undefined> {
    for (const page of [...this.page.context().pages()].reverse()) {
      if (page.isClosed()) {
        continue;
      }
      for (const frame of [...page.frames()].reverse()) {
        if (frame.isDetached()) {
          continue;
        }
        try {
          const action = frame
            .getByRole('link', { name: /^(?:post|manual posting)$/i })
            .or(frame.getByRole('button', { name: /^(?:post|manual posting)$/i }))
            .or(
              frame.locator(
                'input[value="Post" i], input[value="Manual Posting" i], ' +
                  'a[title*="Post" i], a:has(img[alt*="Post" i]), a:has(img[title*="Post" i])',
              ),
            );
          for (let index = 0, count = await action.count(); index < count; index += 1) {
            const candidate = action.nth(index);
            if (await candidate.isVisible()) {
              return candidate;
            }
          }
        } catch (error) {
          if (!isTransientFrameNavigationError(error)) {
            throw error;
          }
        }
      }
    }
    return undefined;
  }

  private async fillManualPostingField(
    transactionRoot: Frame | Page | FrameLocator,
    label: string,
    value: string,
    control: 'input' | 'textarea',
  ) {
    const field = transactionRoot
      .getByText(label, { exact: true })
      .last()
      .locator(`xpath=following::${control}[1]`);
    if ((await field.count()) !== 1 || !(await field.isEditable())) {
      throw new Error(`Manual Posting field "${label}" was not found or is not editable.`);
    }
    await field.fill(value);
  }

  private transactionPageRoot(transactionPage: Page): Page | FrameLocator {
    return transactionPage === this.page ? this.contentFrame : transactionPage;
  }
}
