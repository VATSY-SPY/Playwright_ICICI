import { test, expect, type BrowserContext, type Page } from 'playwright/test';
import { BusinessPartnerCorp, type GridSection } from '../pages/BusinessPartnerCorp';
import { Loginpage } from '../pages/Loginpage';
import {
  createBusinessPartnerCorpData,
  requiredBusinessPartnerCorpEnvironment,
} from '../testdata/businessPartnerCorpData';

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
// Label of the Corp entry in the "Business Partner Type" dropdown (override with CORP_PARTNER_TYPE in .env)
const PARTNER_TYPE = ENV.CORP_PARTNER_TYPE?.trim() || 'Corp';
const missingCorpConfiguration = requiredBusinessPartnerCorpEnvironment.filter(
  (key) => !ENV[key]?.trim(),
);

type Data = ReturnType<typeof createBusinessPartnerCorpData>;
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

/** Fail with the application's own message if it complained during this step. */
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
  partner: BusinessPartnerCorp,
  section: GridSection,
  dialogs: DialogRecord[],
  step: string,
) {
  await partner.add(section);
  await expect
    .poll(
      async () =>
        errorAlerts(dialogs).length > 0 ? 'alert' : (await partner.hasRows(section)) ? 'added' : 'waiting',
      { timeout: 12000, message: `No row appeared in the grid after "${step}"` },
    )
    .not.toBe('waiting');
  expectNoAlerts(dialogs, step);
}

/** Business Partner :: Details (name, address, country / state / city, pin, phone, fax). */
async function enterBusinessPartnerDetails(partner: BusinessPartnerCorp, data: Data) {
  partner.useSection('content');
  await partner.fillField('Business Partner Name', data.partnerName);
  for (const [index, address] of data.addressLines.entries()) {
    await partner.fillAddressLine(index, address);
  }
  await partner.selectCountryStateCity(data.country, data.state, data.city);
  await partner.fillField('Pin/Zip Code', data.pinCode);
  if (data.telephone) {
    await partner.fillFieldIfEditable('Tel No.', data.telephone);
  }
  if (data.fax) {
    await partner.fillFieldIfEditable('Fax No.', data.fax);
  }
}

/** "Add : Corp" details: customer code, contact, branches, LEI, counter party, remarks. */
async function enterCorpDetails(
  partner: BusinessPartnerCorp,
  data: Data,
  dialogs: DialogRecord[],
) {
  partner.useSection('details');
  await partner.fillField('Customer Code', data.customerCode);
  if (data.retMurexCode) {
    await partner.fillField('RET / Murex Code', data.retMurexCode);
  }
  if (data.retMurexDefaultDealer) {
    await partner.fillField('RET / Murex Default Dealer', data.retMurexDefaultDealer);
  }
  await partner.fillField('Person Name', data.personName);
  await partner.fillField('Designation', data.designation);
  await partner.fillField('To Email Ids', data.toEmailIds);
  await partner.fillField('Mobile No.', data.mobileNumber);
  await partner.setFieldCheckbox('SMS Notification');
  await partner.fillField('CC Email Ids', data.ccEmailIds);
  await partner.fillField('BCC Email Ids', data.bccEmailIds);
  // "Is Group" / "Customer Group Name" / "Is Dummy Customer" are intentionally left as they are.

  await partner.selectHomeBankBranch(data.homeBranchCode);
  expect(await partner.fieldValue('Home Branch'), 'Home Branch was not filled by the lookup').not.toBe('');
  if (data.treasuryBranchCode) {
    await partner.selectTreasuryBranch(data.treasuryBranchCode);
    expect(await partner.fieldValue('Treasury Branch'), 'Treasury Branch was not filled by the lookup').not.toBe('');
  }

  // "Default Product" keeps its default ("Select All").
  if (data.leiCode) {
    await partner.fillField('LEI CODE', data.leiCode);
    await partner.fillDateField('LEI Expiry Date', data.leiExpiryDate);
  }
  await partner.fillField('Counter Party Code', data.counterPartyCode);
  await partner.setFieldCheckbox('Allow Pool Account Debit');
  await partner.fillField('Remarks', data.remark);
  expectNoAlerts(dialogs, 'Corp details');
}

/** Account, Mapping and Communication grids, then location and effective dates. */
async function enterAccountMappingCommunicationAndLocation(
  partner: BusinessPartnerCorp,
  data: Data,
  dialogs: DialogRecord[],
) {
  // Update validates the details, answers "success" and reloads the grids below
  await partner.update();
  await expect
    .poll(() => dialogs.length > 0, { timeout: 8000 })
    .toBe(true)
    .catch(() => undefined);
  expectNoAlerts(dialogs, 'Update');

  // Account :: Details > Customer Account : Details (Set As Default is ticked by default)
  partner.useSection('account');
  await partner.fillField('Account No', data.accountNumber);
  await partner.selectFieldOrFirst('Account Type', data.accountType);
  await partner.selectFieldOrFirst('Currency', data.accountCurrency);
  if (data.accountProductCode) {
    await partner.fillField('Product Code', data.accountProductCode);
  }
  await partner.fillField('Customer ID', data.accountCustomerId);
  await partner.setFieldCheckbox('Set As Default');
  await addRow(partner, 'account', dialogs, 'Account :: Details > Add');

  // Mapping :: Details
  partner.useSection('mapping');
  await partner.selectField('Branch', data.mappingBranch);
  await partner.selectField('Product Code', data.mappingProduct);
  await partner.selectField('Currency', data.mappingCurrency);
  await addRow(partner, 'mapping', dialogs, 'Mapping :: Details > Add');

  // Communication :: Details (not mandatory: only when configured)
  if (data.communication) {
    partner.useSection('communication');
    await partner.selectFieldOrFirst('Communication', data.communication);
    await partner.fillField('Code', data.communicationCode);
    await addRow(partner, 'communication', dialogs, 'Communication :: Details > Add');
  }

  // Location Mapping and effective dates live in the main content frame
  partner.useSection('content');
  await partner.assignLocation(data.location, () => dialogs.map((d) => d.message));
  await partner.fillDateField('Effective From', data.effectiveFrom);
  await partner.fillDateField('Effective Till', data.effectiveTill);
  expectNoAlerts(dialogs, 'Location Mapping');
  partner.useSection(); // back to searching every frame
}

async function submitAndVerify(
  partner: BusinessPartnerCorp,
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

test.describe('Business Partner Corp maker/checker workflow', () => {
  test.skip(
    !MAKER_USERNAME ||
      !MAKER_PASSWORD ||
      !CHECKER_USERNAME ||
      !CHECKER_PASSWORD ||
      missingCorpConfiguration.length > 0,
    `Configure maker/checker credentials and Corp values in .env. Missing: ${missingCorpConfiguration.join(', ')}`,
  );

  test('maker creates a Corp partner for checker authorization', async ({ context }) => {
    test.setTimeout(300_000);

    // ---- Maker: create the partner ----
    const makerApp = await login(context, MAKER_USERNAME, MAKER_PASSWORD);
    const maker = new BusinessPartnerCorp(makerApp);

    // Use the application's business date (header banner "Date: dd-Mon-yyyy"), not the PC clock.
    const applicationDate = (await maker.readApplicationDate()) ?? new Date();
    const data = createBusinessPartnerCorpData(ENV, Date.now().toString(), applicationDate);
    // Keep the exact values of this run with the report (handy for comparing with a manual run)
    await test.info().attach('business-partner-data.json', {
      body: JSON.stringify({ applicationDate: applicationDate.toDateString(), ...data }, null, 2),
      contentType: 'application/json',
    });

    const dialogs = trackDialogs(makerApp);
    const requests = trackRequests(makerApp);

    await maker.openGeneralMaster();
    await maker.openBusinessPartner();
    await maker.openNewCorpEntry(PARTNER_TYPE);
    await enterBusinessPartnerDetails(maker, data);
    expectNoAlerts(dialogs, 'business partner details');
    await enterCorpDetails(maker, data, dialogs);
    await enterAccountMappingCommunicationAndLocation(maker, data, dialogs);
    await submitAndVerify(maker, makerApp, dialogs, requests);
    await maker.logout();

    // ---- Checker: authorize the pending partner ----
    const checkerApp = await login(context, CHECKER_USERNAME, CHECKER_PASSWORD);
    const checker = new BusinessPartnerCorp(checkerApp);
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
