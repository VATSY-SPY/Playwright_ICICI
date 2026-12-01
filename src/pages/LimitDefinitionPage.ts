import { expect, type BrowserContext, type Frame, type Locator, type Page } from 'playwright/test';

export interface LimitData {
  scenario?: string;
  bpType: string;
  customer: string;
  duration: string;
  period?: string;
  monitoringLimitAmount: string;
  thresholdLimit?: string;
}

type Root = Page | Frame;
type Pick = (root: Root) => Locator;

/* ------------------------------------------------------------------ *
 * DealPro uses native alert()/confirm() dialogs. Playwright DISMISSES a dialog when no
 * listener exists, which cancels confirm() prompts. Accept every dialog (and log it).
 * ------------------------------------------------------------------ */
const hookedPages = new WeakSet<Page>();
const hookedContexts = new WeakSet<BrowserContext>();

function autoAcceptDialogs(ctx: BrowserContext) {
  const hook = (p: Page) => {
    if (hookedPages.has(p)) return;
    hookedPages.add(p);
    p.on('dialog', (d) => {
      console.log(`[dialog:${d.type()}] ${d.message()}`);
      d.accept().catch(() => {});
    });
  };
  ctx.pages().forEach(hook);
  if (!hookedContexts.has(ctx)) {
    hookedContexts.add(ctx);
    ctx.on('page', hook); // popups / new windows
  }
}

/** Input/select sitting next to a label cell in the legacy table layout */
const field = (label: string, tag: 'input' | 'select' = 'input'): Pick => (r) =>
  r
    .locator(
      `xpath=//td[normalize-space(translate(., '\u00a0', ' '))="${label}"]/following-sibling::td[1]//${tag}`,
    )
    .first();

const button = (name: string): Pick => (r) =>
  r.getByRole('button', { name, exact: true }).or(r.locator(`input[value="${name}"]`)).first();

/**
 * DealPro renders the menu and the screens in separate <iframe>s (topmenu, menuframe,
 * contentframe ...). Locators don't cross frames, so each locator is a factory that is
 * resolved against whichever frame currently contains the element (see find()).
 */
const L = {
  // Menu frame
  generalMaster: ((r) => r.getByText('General Master', { exact: true }).first()) as Pick,
  limitDefinition: ((r) => r.getByText('Limit Definition', { exact: true }).first()) as Pick,

  // List screen. "Add New Entry" is not plain text (input/button/anchor), so match every form.
  addNewEntry: ((r) =>
    r.locator('img[src$="add-new.gif"]')
      .or(r.getByRole('button', { name: /add new entry/i }))
      .or(r.getByRole('link', { name: /add new entry/i }))
      .or(r.locator('input[value*="Add New Entry" i], [title*="Add New Entry" i]'))
      .or(r.getByText(/add new entry/i))
      .first()) as Pick,
  entryType: ((r) => r.locator('select').filter({ hasText: /Authorized Entries|Pending Entries/ }).first()) as Pick,
  searchBy: ((r) => r.locator('select').filter({ hasText: 'Template Name' }).first()) as Pick,
  searchText: ((r) => r.locator('input[type="text"]').first()) as Pick,
  go: ((r) => r.locator('a.curve-links[title="Go"] .curve-bg:visible').first()) as Pick,

  // Add screen
  templateName: field('Template Name'),
  bpType: field('BPType', 'select'),
  customer: field('Customer'),
  searchCustomer: ((r) =>
    r
      .getByRole('img', { name: 'Search Customer' })
      .or(r.locator(`xpath=//td[normalize-space(.)="Customer"]/following-sibling::td[1]//img`))
      .or(r.locator('img[src*="search" i]'))
      .first()) as Pick,
  duration: ((r) => r.locator('#durationfor')) as Pick,
  period: ((r) => r.locator('#periodfor')) as Pick,
  limitAmount: field('Monitoring Limit Amount'),
  threshold: field('Threshold Limit(%)'),
  submit: button('Submit'),

  // Customer lookup popup
  popupFilterName: ((r) => r.locator('#filtername')) as Pick,
  popupSearchText: ((r) => r.locator('#filter')) as Pick,
  popupSearch: ((r) =>
    r.getByRole('button', { name: /^(go|search)$/i }).or(r.locator('input[value="Go" i], input[value="Search" i]')).first()) as Pick,
  popupConfirm: ((r) =>
    r.getByRole('button', { name: /^(select|ok|submit|done)$/i }).or(r.locator('input[value="Select" i], input[value="OK" i]')).first()) as Pick,

  // Authorization
  authorizeBtn: ((r) =>
    r.getByRole('button', { name: /^(authori[sz]e|approve)$/i }).or(r.locator('input[value="Authorize" i], input[value="Approve" i]')).first()) as Pick,
};

export class LimitDefinitionPage {
  /**
   * @param page        the menu window handed in by the spec
   * @param allWindows  search every window of the context (DealPro opens the menu in a new
   *                    window); false for popups so they stay isolated
   */
  constructor(readonly page: Page, private readonly allWindows = true) {
    autoAcceptDialogs(page.context());
  }

  private pages(): Page[] {
    return this.allWindows ? this.page.context().pages() : [this.page];
  }

  private frames(): Frame[] {
    return this.pages().flatMap((p) => p.frames());
  }

  /** What the test can currently see: windows, frames, visible text and clickable controls */
  private async dump(): Promise<string> {
    const lines: string[] = [];
    for (const p of this.pages()) {
      lines.push(`PAGE ${p.url()}`);
      for (const f of p.frames()) {
        const text = await f.locator('body').innerText({ timeout: 1000 }).catch(() => '<no body>');
        const controls = await f
          .locator('input[type=button],input[type=submit],button,a,img')
          .evaluateAll((els) =>
            els.slice(0, 15).map((e: any) => e.value || e.textContent?.trim() || e.title || e.alt || e.tagName),
          )
          .catch(() => []);
        lines.push(
          `  FRAME name="${f.name()}" url=${f.url()}\n    text="${text.replace(/\s+/g, ' ').slice(0, 150)}"\n    controls=${JSON.stringify(controls)}`,
        );
      }
    }
    return lines.join('\n');
  }

  /** Wait until some frame contains the element, and return it from that frame */
  private async find(pick: Pick, label: string, timeout = 20_000): Promise<Locator> {
    let found: Locator | undefined;
    try {
      await expect
        .poll(
          async () => {
            for (const frame of this.frames()) {
              const loc = pick(frame);
              if ((await loc.count().catch(() => 0)) > 0) {
                found = loc;
                return true;
              }
            }
            return false;
          },
          { timeout },
        )
        .toBe(true);
    } catch {
      throw new Error(`"${label}" not found in any window/frame.\n${await this.dump()}`);
    }
    return found!;
  }

  /** Change a list dropdown (it reloads the content frame) and wait for the reload */
  private async switchList(label: 'Pending Entries' | 'Authorized Entries') {
    const select = await this.find(L.entryType, 'entryType');
    const current = (await select.locator('option:checked').innerText().catch(() => '')).trim();
    if (current === label) return;
    const navigated = this.page.waitForEvent('framenavigated', { timeout: 10_000 }).catch(() => null);
    await select.selectOption({ label });
    await navigated;
    await this.page.frame({ name: 'contentframe' })?.waitForLoadState('domcontentloaded');
    await expect(async () => {
      const s = await this.find(L.entryType, 'entryType', 2000);
      await expect(s.locator('option:checked')).toHaveText(label);
    }).toPass({ timeout: 15_000 });
  }

  // ---------- Navigation ----------
  async navigateToLimitDefinition() {
    const generalMaster = await this.find(L.generalMaster, 'generalMaster');
    await expect(generalMaster).toBeVisible();
    // Submenu is normally already expanded; expand only if Limit Definition is not visible
    const limitDef = await this.find(L.limitDefinition, 'limitDefinition', 3000).catch(() => null);
    if (!limitDef || !(await limitDef.isVisible())) await generalMaster.click();
    await (await this.find(L.limitDefinition, 'limitDefinition')).click();
    await this.find(L.entryType, 'entryType'); // list screen loaded
  }

  // ---------- Maker actions ----------
  async clickAddNewEntry() {
    await (await this.find(L.addNewEntry, 'addNewEntry')).click();
    await expect(await this.find(L.templateName, 'templateName')).toBeVisible();
  }

  async enterTemplateName(name: string) {
    await (await this.find(L.templateName, 'templateName')).fill(name);
  }

  async selectBpType(bpType: string) {
    await (await this.find(L.bpType, 'bpType')).selectOption({ label: bpType });
  }

  /** Customer is picked from the lookup popup (magnifier icon); falls back to typing if no popup opens */
  async selectCustomer(customer: string) {
    const icon = await this.find(L.searchCustomer, 'searchCustomer');
    const popupPromise = this.page.waitForEvent('popup', { timeout: 10_000 }).catch(() => null);
    await icon.click();
    const popup = await popupPromise;

    if (!popup) {
      await (await this.find(L.customer, 'customer')).fill(customer);
    } else {
      await popup.waitForLoadState('domcontentloaded');
      const lookup = new LimitDefinitionPage(popup, false);
      const filter = await lookup.find(L.popupFilterName, 'popup filter');
      const filterOptions = (await filter.locator('option').allTextContents()).map((option) => option.trim());
      const codeFilter =
        filterOptions.find((option) => /^code$/i.test(option)) ??
        filterOptions.find((option) => /^(customer|adii|partner)\s+code$/i.test(option));
      if (!codeFilter) {
        throw new Error(`No supported code filter in customer lookup. Available filters: ${filterOptions.join(', ')}`);
      }
      await filter.selectOption({ label: codeFilter });
      await (await lookup.find(L.popupSearchText, 'popup searchText')).fill(customer);
      await (await lookup.find(L.popupSearch, 'popup search button')).click();
      const customerLink = await lookup.find(
        (r) => r.getByRole('link', { name: customer, exact: true }),
        `customer ${customer}`,
      );
      await customerLink.click();

      const closed = await popup
        .waitForEvent('close', { timeout: 5000 })
        .then(() => true)
        .catch(() => popup.isClosed());
      if (!closed) {
        const ok = await lookup.find(L.popupConfirm, 'popup confirm', 3000).catch(() => null);
        if (ok) await ok.click();
        await popup.waitForEvent('close', { timeout: 5000 }).catch(() => {});
      }
    }
    await expect(await this.find(L.customer, 'customer')).not.toHaveValue('');
  }

  async selectDuration(duration: string) {
    const select = await this.find(L.duration, 'duration');
    await select.selectOption({ label: duration });
    await expect(select.locator('option:checked')).toHaveText(duration);
  }

  async selectPeriod(period: string) {
    const select = await this.find(L.period, 'period');
    await select.selectOption({ label: period });
    await expect(select.locator('option:checked')).toHaveText(period);
  }

  async enterMonitoringLimitAmount(amount: string) {
    await (await this.find(L.limitAmount, 'limitAmount')).fill(amount);
  }

  async enterThresholdLimit(threshold: string) {
    await (await this.find(L.threshold, 'threshold')).fill(threshold);
  }

  async submit() {
    const submit = await this.find(L.submit, 'submit');
    await submit.click();
    // Add form disappears once the record is saved (validation alerts keep it on screen -> fail with dialog log)
    await expect(submit).toBeHidden({ timeout: 20_000 });
  }

  /** Complete maker flow from the Add screen */
  async createLimitDefinition(templateName: string, data: LimitData) {
    await this.enterTemplateName(templateName);
    await this.selectBpType(data.bpType);
    await this.selectCustomer(data.customer);
    await this.selectDuration(data.duration);
    if (data.period) await this.selectPeriod(data.period);
    await this.enterMonitoringLimitAmount(data.monitoringLimitAmount);
    if (data.thresholdLimit) await this.enterThresholdLimit(data.thresholdLimit);
    await this.submit();
  }

  // ---------- Checker actions ----------
  async openPendingEntries() {
    await this.switchList('Pending Entries');
  }

  async searchByTemplateName(templateName: string) {
    await (await this.find(L.searchBy, 'searchBy')).selectOption({ label: 'Template Name' });
    await (await this.find(L.searchText, 'searchText')).fill(templateName);
    await (await this.find(L.go, 'go')).click();
    await this.expectRowVisible(templateName);
  }

  /** Innermost <tr> only, so nested legacy tables don't cause strict-mode violations */
  private rowFor(templateName: string): Pick {
    return (r) => r.locator('tr:not(:has(tr))', { hasText: templateName }).first();
  }

  async expectRowVisible(templateName: string) {
    await expect(await this.find(this.rowFor(templateName), `row ${templateName}`)).toBeVisible();
  }

  /**
   * Authorize from the Pending list. If the row has an Authorize icon it is used; otherwise the
   * first icon (view) opens the record and the Authorize button on the detail screen is clicked.
   */
  async authorize(templateName: string) {
    const row = await this.find(this.rowFor(templateName), `row ${templateName}`);
    const authIcon = row
      .locator('img[title*="uthori" i], img[alt*="uthori" i], a[title*="uthori" i], input[value*="uthori" i]')
      .first();
    const hasAuthIcon = (await authIcon.count()) > 0;

    if (hasAuthIcon) await authIcon.click();
    else await row.locator('img').first().click();

    const confirm = await this.find(L.authorizeBtn, 'Authorize button', hasAuthIcon ? 4000 : 15_000).catch(
      async (e: Error) => {
        if (hasAuthIcon) return null; // icon authorizes directly (confirm() dialog is auto-accepted)
        const html = await row.innerHTML().catch(() => '<row gone>');
        throw new Error(`${e.message}\nROW HTML:\n${html.slice(0, 1500)}`);
      },
    );
    if (confirm) await confirm.click();
  }

  async expectInAuthorizedList(templateName: string) {
    // If the app doesn't return to the list after authorizing, reopen it from the menu
    const list = await this.find(L.entryType, 'entryType', 10_000).catch(() => null);
    if (!list) await this.navigateToLimitDefinition();
    await this.switchList('Authorized Entries');
    await this.searchByTemplateName(templateName);
  }
}
