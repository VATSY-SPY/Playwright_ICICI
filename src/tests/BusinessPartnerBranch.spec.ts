import { test, expect, type BrowserContext, type Page } from 'playwright/test';
import { BusinessPartnerBranch } from '../pages/BusinessPartnerBranch';
import { Loginpage } from '../pages/Loginpage';
import {
  createBusinessPartnerBranchData,
  requiredBusinessPartnerBranchEnvironment,
} from '../testdata/businessPartnerBranchData';

const NODE_PROCESS = (globalThis as typeof globalThis & {
  process?: {
    env?: Record<string, string | undefined>;
    loadEnvFile?: () => void;
  };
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
const MAKER_USERNAME = ENV.DEALPRO_USER ?? '';
const MAKER_PASSWORD = ENV.DEALPRO_PASS ?? '';
const CHECKER_USERNAME = ENV.DEALPRO_CHECKER_USER ?? '';
const CHECKER_PASSWORD = ENV.DEALPRO_CHECKER_PASS ?? '';
// Label of the Branch entry in the "Business Partner Type" dropdown (override with BRANCH_PARTNER_TYPE in .env)
const PARTNER_TYPE = ENV.BRANCH_PARTNER_TYPE?.trim() || 'Branch';
const missingBranchConfiguration = requiredBusinessPartnerBranchEnvironment.filter(
  (key) => !ENV[key]?.trim(),
);

type Data = ReturnType<typeof createBusinessPartnerBranchData>;
type DialogRecord = { type: string; message: string };

function hasMenuFrame(page: Page) {
  return !page.isClosed() && page.frames().some((frame) => frame.name() === 'menuframe');
}

async function login(
  context: BrowserContext,
  username: string,
  password: string,
): Promise<Page> {
  const loginTab = await context.newPage();
  const loginPage = new Loginpage(loginTab);
  await loginPage.goto();
  await loginPage.login(username, password);

  await expect.poll(
    () => context.pages().some(hasMenuFrame),
    { timeout: 15000, message: 'The authenticated application menu did not open' },
  ).toBe(true);

  const app = [...context.pages()].reverse().find(hasMenuFrame);
  if (!app) {
    throw new Error('The authenticated application page was not found.');
  }
  return app;
}

/**
 * Accept and record every alert/confirm the app raises. The app reports validation
 * errors with alerts, so recording them shows exactly why a step did not work.
 */
function trackDialogs(page: Page): DialogRecord[] {
  const records: DialogRecord[] = [];
  page.on('dialog', async (dialog) => {
    records.push({ type: dialog.type(), message: dialog.message() });
    await dialog.accept();
  });
  return records;
}

/** Alerts that report a problem. "success" / "added" / "updated" alerts are normal. */
function errorAlerts(dialogs: DialogRecord[]): DialogRecord[] {
  return dialogs.filter((dialog) => !/success|updated|added|saved/i.test(dialog.message));
}

/** Fail with the application's own message if it complained during this step. */
type RequestRecord = {
  url: string;
  status: number;
  postData: string | null;
  response: string;
};

/** Record every POST the window makes (what was sent, what came back). */
function trackRequests(page: Page): RequestRecord[] {
  const records: RequestRecord[] = [];
  page.on('response', async (response) => {
    const request = response.request();
    if (request.method() !== 'POST') {
      return;
    }
    let body = '(unavailable)';
    try {
      body = (await response.text()).slice(0, 6000);
    } catch {
      /* redirects and aborted requests have no body */
    }
    records.push({
      url: response.url(),
      status: response.status(),
      postData: request.postData(),
      response: body,
    });
  });
  return records;
}

/** Every form field in every frame, as the browser would submit it. */
async function snapshotForms(app: Page) {
  const frames: Array<{ frame: string; url: string; forms: unknown }> = [];
  for (const frame of app.frames()) {
    if (frame.url() === 'about:blank') {
      continue;
    }
    try {
      const forms = await frame.evaluate(() =>
        Array.from(document.forms).map((form) => ({
          form: form.name || form.id || form.action,
          fields: Array.from(form.elements)
            .map((element) => {
              const control = element as unknown as {
                name: string;
                id: string;
                type: string;
                value: string;
                checked: boolean;
                selectedOptions: ArrayLike<{ text: string }>;
              };
              const name = control.name || control.id;
              if (!name) {
                return '';
              }
              if (control.type === 'checkbox' || control.type === 'radio') {
                return `${name}=${control.checked ? 'checked' : 'unchecked'}`;
              }
              if (control.type === 'select-multiple') {
                const selected = Array.from(control.selectedOptions).map((option) => option.text);
                return `${name}=[${selected.join(', ')}]`;
              }
              return `${name}=${control.value}`;
            })
            .filter(Boolean),
        })),
      );
      frames.push({ frame: frame.name() || '(main)', url: frame.url(), forms });
    } catch {
      /* frame is reloading */
    }
  }
  return frames;
}

function expectNoAlerts(dialogs: DialogRecord[], step: string) {
  const errors = errorAlerts(dialogs);
  expect(
    errors,
    `The application raised an alert during "${step}": ${errors.map((d) => d.message).join(' | ')}`,
  ).toEqual([]);
  dialogs.splice(0); // forget the harmless ones so each step starts clean
}

/** Click Add in a grid and wait until the row appears (or the app shows an error alert). */
async function addRow(
  partner: BusinessPartnerBranch,
  section: 'mapping' | 'communication',
  dialogs: DialogRecord[],
  step: string,
) {
  await partner.add(section);
  await expect
    .poll(
      async () => (errorAlerts(dialogs).length > 0 ? 'alert' : (await partner.hasRows(section)) ? 'added' : 'waiting'),
      { timeout: 12000, message: `No row appeared in the grid after "${step}"` },
    )
    .not.toBe('waiting');
  expectNoAlerts(dialogs, step);
}

/** Fill an optional text field only when a value was configured. */
async function fillIfProvided(partner: BusinessPartnerBranch, label: string, value: string) {
  if (value) {
    await partner.fillField(label, value);
  }
}

/** Optional drop-down: select the configured value, otherwise leave it alone. */
async function selectIfProvided(partner: BusinessPartnerBranch, label: string, value: string) {
  if (value) {
    await partner.selectField(label, value);
  }
}

/** Business Partner :: Details (partner name, address, country/state/city, pin, tel, fax). */
async function enterBusinessPartnerDetails(partner: BusinessPartnerBranch, data: Data) {
  partner.useSection('content');
  await partner.fillField('Business Partner Name', data.partnerName);
  for (const [index, address] of data.addressLines.entries()) {
    await partner.fillAddressLine(index, address);
  }
  await partner.selectCountryStateCity(data.country, data.state, data.city);
  await partner.fillField('Pin/Zip Code', data.pinCode);
  await partner.fillField('Tel No.', data.telephone);
  await partner.fillFieldIfEditable('Fax No.', data.fax);
}

/** "Add : Branch" > Details section. Mandatory (yellow) fields first, optional ones only if configured. */
async function enterBranchDetails(partner: BusinessPartnerBranch, data: Data, dialogs: DialogRecord[]) {
  partner.useSection('details');

  // Mandatory
  await partner.fillField('Branch Code', data.branchCode);
  await partner.fillField('Person Name', data.personName);
  await partner.fillField('Designation', data.designation);
  await partner.fillField('To Email Ids', data.toEmailIds);
  await partner.fillField('Tel No.', data.branchTelephone);
  await partner.selectFieldOrFirst('Branch Type', data.branchType);
  if (data.allowAddStock) {
    await partner.setFieldCheckbox('Allow Add Stock', true, 0);
  }
  if (data.allowAddCurrencyNote) {
    await partner.setFieldCheckbox('Allow Add Stock', true, 1); // same cell, second box
  }

  // Licence
  await partner.selectFieldOrFirst('License Authority', data.licenseAuthority);
  await partner.fillField('License Details', data.licenseDetails);
  await partner.fillDateField('License From Date', data.licenseFromDate);
  await partner.fillDateField('License Till Date', data.licenseTillDate);
  await selectIfProvided(partner, 'Category', data.category);

  // Parent / reporting / treasury / back office
  if (data.isParentBranch) {
    await partner.setFieldCheckbox('Is Parent Branch');
  }
  await selectIfProvided(partner, 'Reporting Branch', data.reportingBranch);
  if (data.isTreasuryBranch) {
    await partner.setFieldCheckbox('Is Treasury Branch');
  }
  await selectIfProvided(partner, 'Treasury Branch', data.treasuryBranch);
  await partner.selectFieldOrFirst('Treasury Type', data.treasuryType);
  if (data.skipAtrs) {
    await partner.setFieldCheckbox('Skip ATRS');
  }
  await fillIfProvided(partner, 'ATRS Dealer Name', data.atrsDealerName);
  if (data.isBackOffice) {
    await partner.setFieldCheckbox('Is Back Office');
  }
  await partner.selectFieldIfEnabled('Back Office Branch', data.backOfficeBranch);

  // Transaction permissions (radios default to NO: only touch them to switch to YES)
  if (data.allowTranForNonAccHolder === 'YES') {
    await partner.setYesNo('Allow Tran For Non Acc Holder', 'YES');
  }
  if (data.allowTranForAccHolder === 'YES') {
    await partner.setYesNo('Allow Tran For Acc Holder', 'YES');
  }
  if (data.systemHandOff) {
    await partner.setFieldCheckbox('System HandOff');
  }
  if (data.isMigrated) {
    await partner.setFieldCheckbox('Is Migrated');
  }

  // Cut-off times are mandatory: the app rejects 00:00 with "Please Enter Cut Off Time"
  if (data.cutOffHour && data.cutOffMinute) {
    await partner.selectTime('Cut-Off Time', data.cutOffHour, data.cutOffMinute);
  }
  if (data.offMarketCutOffHour && data.offMarketCutOffMinute) {
    await partner.selectTime('Off Market Cut-Off Time', data.offMarketCutOffHour, data.offMarketCutOffMinute);
  }

  // Other details
  await fillIfProvided(partner, 'Treasury Region', data.treasuryRegion);
  await fillIfProvided(partner, 'Ordered Product Code', data.orderedProductCode);
  await partner.fillField('Remarks', data.remarks);
  await fillIfProvided(partner, 'Branch RET Code', data.branchRetCode);
  if (data.isRbiReportingBranch) {
    await partner.setFieldCheckbox('Is RBI Reporting branch');
  }
  if (data.isNostroBranch) {
    await partner.setFieldCheckbox('Is Nostro Branch');
  }
  if (data.transactionLimitAmount) {
    await partner.fillNumberField('Transaction Limit Amount (INR)', data.transactionLimitAmount);
  }
  await partner.fillNumberField('Branch CCY Limit (INR)', data.branchCcyLimit); // mandatory
  if (data.branchWiseVaultingLimit) {
    await partner.fillNumberField('Branch Wise Vaulting Limit (INR)', data.branchWiseVaultingLimit);
  }
  if (data.nonAccountHolderTranNotPermitted) {
    await partner.setFieldCheckbox('Non-Account Holder Transaction Not Permitted');
  }
  if (data.highPriorityBranch) {
    await partner.setFieldCheckbox('High Priority Branch.');
  }
  await fillIfProvided(partner, 'Branch Pool Account', data.branchPoolAccount);
  expectNoAlerts(dialogs, 'branch details');
}

/** Update, then the Mapping and Communication grids, then (if the form has them) location and dates. */
async function enterMappingCommunicationAndLocation(
  partner: BusinessPartnerBranch,
  data: Data,
  dialogs: DialogRecord[],
) {
  // Update validates the details, answers with an alert and reloads the grids below
  await partner.update();
  await expect
    .poll(() => dialogs.length > 0, { timeout: 8000 })
    .toBe(true)
    .catch(() => undefined);
  expectNoAlerts(dialogs, 'Update');

  // Mapping :: Details (Product Code / Currency default to "Select All")
  partner.useSection('mapping');
  await selectIfProvided(partner, 'Product Code', data.mappingProduct);
  await selectIfProvided(partner, 'Currency', data.mappingCurrency);
  await addRow(partner, 'mapping', dialogs, 'Mapping :: Details > Add');

  // Communication :: Details
  partner.useSection('communication');
  await partner.selectFieldOrFirst('Communication', data.communication);
  // SWIFT needs a code of exactly 8 or 11 characters; the other types take the configured code / e-mail
  const communicationType = await partner.selectedOptionText('Communication');
  await partner.fillField('Code', /swift/i.test(communicationType) ? data.swiftCode : data.communicationCode);
  await addRow(partner, 'communication', dialogs, 'Communication :: Details > Add');

  // Location Mapping and effective dates exist on some partner forms: handle them if present
  partner.useSection('content');
  if (data.location && (await partner.hasLabel('Location', 2000))) {
    await partner.assignLocation(data.location, () => dialogs.map((d) => d.message));
  }
  if (await partner.hasLabel('Effective From', 1500)) {
    await partner.fillDateField('Effective From', data.effectiveFrom);
    await partner.fillDateField('Effective Till', data.effectiveTill);
  }
  expectNoAlerts(dialogs, 'Location Mapping');
  partner.useSection(); // back to searching every frame
}

async function submitAndVerify(
  partner: BusinessPartnerBranch,
  app: Page,
  dialogs: DialogRecord[],
  requests: RequestRecord[],
) {
  // What the browser holds just before Submit (compare with a manual run that succeeds)
  await test.info().attach('form-state-before-submit.json', {
    body: JSON.stringify(await snapshotForms(app), null, 2),
    contentType: 'application/json',
  });

  const alertsBefore = dialogs.length;
  const requestsBefore = requests.length;
  await partner.submit();

  // The app answers with an alert, or with its "Errors List" page when validation fails
  await expect
    .poll(async () => dialogs.length > alertsBefore || (await partner.readErrorList()) !== null, {
      timeout: 10000,
    })
    .toBe(true)
    .catch(() => undefined);

  const errorPage = await partner.readErrorList();
  if (errorPage) {
    await test.info().attach('submit-error-list.html', {
      body: errorPage.html,
      contentType: 'text/html',
    });
    await test.info().attach('submit-error-list.png', {
      body: await app.screenshot(),
      contentType: 'image/png',
    });
    const submitted = requests.slice(requestsBefore);
    await test.info().attach('submit-requests.json', {
      body: JSON.stringify(submitted, null, 2),
      contentType: 'application/json',
    });
    const last = submitted[submitted.length - 1];
    throw new Error(
      `Submit was rejected by the application ("Errors List" page).\n` +
        `Page text: "${errorPage.text}"\n` +
        `Error list markup: ${errorPage.lists.join(' ') || '(none)'}\n` +
        `Last POST: ${last ? `${last.status} ${last.url}` : '(none captured)'}\n` +
        `Attached to the report: submit-error-list.html/.png, submit-requests.json ` +
        `(what was sent and returned), form-state-before-submit.json and ` +
        `business-partner-data.json (this run's values).`,
    );
  }

  const responses = dialogs.slice(alertsBefore);
  if (responses.length > 0) {
    const text = responses.map((d) => d.message).join(' | ');
    expect(text, `Submit response: ${text}`).toMatch(
      /success|saved|submitted|added|created|authori[sz]|pending|sent/i,
    );
  } else {
    // No alert: a successful save normally leaves the "Add" form
    await expect(
      partner.contentFrame.getByText('Business Partner :: Add'),
      'The Add form is still showing after Submit',
    ).toBeHidden({ timeout: 15000 });
  }
  await app.waitForLoadState('domcontentloaded');
}

test.describe('Business Partner Branch maker/checker workflow', () => {
  test.skip(
    !MAKER_USERNAME ||
      !MAKER_PASSWORD ||
      !CHECKER_USERNAME ||
      !CHECKER_PASSWORD ||
      missingBranchConfiguration.length > 0,
    `Configure maker/checker credentials and BRANCH values in .env. Missing: ${missingBranchConfiguration.join(', ')}`,
  );

  test('maker creates a Branch partner for checker authorization', async ({ context }) => {
    test.setTimeout(300_000);

    // ---- Maker: create the partner ----
    const makerApp = await login(context, MAKER_USERNAME, MAKER_PASSWORD);
    const maker = new BusinessPartnerBranch(makerApp);

    // Use the application's business date (header banner "Date: dd-Mon-yyyy"), not the PC clock.
    const applicationDate = (await maker.readApplicationDate()) ?? new Date();
    const data = createBusinessPartnerBranchData(ENV, Date.now().toString(), applicationDate);
    await test.info().attach('business-partner-data.json', {
      body: JSON.stringify({ applicationDate: applicationDate.toDateString(), ...data }, null, 2),
      contentType: 'application/json',
    });

    const dialogs = trackDialogs(makerApp);
    const requests = trackRequests(makerApp);

    await maker.openGeneralMaster();
    await maker.openBusinessPartner();
    await maker.openNewBranchEntry(PARTNER_TYPE);
    await enterBusinessPartnerDetails(maker, data);
    expectNoAlerts(dialogs, 'business partner details');
    await enterBranchDetails(maker, data, dialogs);
    await enterMappingCommunicationAndLocation(maker, data, dialogs);
    await submitAndVerify(maker, makerApp, dialogs, requests);
    await maker.logout();

    // ---- Checker: authorize the pending partner ----
    const checkerApp = await login(context, CHECKER_USERNAME, CHECKER_PASSWORD);
    const checker = new BusinessPartnerBranch(checkerApp);
    await checker.openGeneralMaster();
    await checker.openBusinessPartner();
    await checker.openPendingEntries();
    await checker.searchByPartnerName(data.partnerName, PARTNER_TYPE);
    await expect(checker.partnerCell(data.partnerName)).toBeVisible({ timeout: 15000 });
    await checker.authorizePendingEntry(data.partnerName);

    // ---- Verify it now appears under Authorized Entries ----
    await checker.openAuthorizedEntries();
    await checker.searchByPartnerName(data.partnerName, PARTNER_TYPE);
    await expect(checker.partnerCell(data.partnerName)).toBeVisible({ timeout: 15000 });
  });
});
