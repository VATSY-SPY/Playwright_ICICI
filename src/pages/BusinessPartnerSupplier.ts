import { type Frame, type FrameLocator, type Locator, type Page } from 'playwright/test';
import { pauseForPageVisibility } from './pageVisibility';

/** A place a form control can live: the content frame or a frame nested inside it. */
type Scope = { description: string; scope: Frame | FrameLocator };

/**
 * Sections of the Supplier form:
 *  - details: "Add Supplier > Details" (Supplier Short Name ... LEI Expiry Date, Update button)
 *  - account: "Account Details > Mapping : Details" (Account Number, Account Currency, Currency Type + Add)
 *  - content: the main content frame (partner name, address, effective dates, Submit)
 */
export type Section = 'details' | 'account' | 'content';
export type GridSection = 'account';

/**
 * Sections are found by the heading text that is on screen, NOT by frame name, so this works
 * whether each section is its own frame or they all share one frame.
 */
const SECTION_ANCHORS: Record<Exclude<Section, 'content'>, RegExp> = {
  details: /^\s*Supplier\s+Short\s+Name\s*[:*]*\s*$/i,
  account: /^\s*Mapping\s*:\s*Details\s*$/i,
};

const CONTROL_CELL =
  "following-sibling::td[.//input[not(@type='hidden')] or .//textarea or .//select]";

export class BusinessPartnerSupplier {
  readonly page: Page;
  readonly menuFrame: FrameLocator;
  readonly topMenuFrame: FrameLocator;
  readonly contentFrame: FrameLocator;
  readonly linkGeneralMaster: Locator;
  readonly linkBusinessPartner: Locator;
  readonly comboboxBusinessPartnerType: Locator;
  readonly comboboxCountryName: Locator;
  readonly comboboxStateName: Locator;
  readonly comboboxCityName: Locator;
  readonly pendingEntriesSelect: Locator;
  readonly partnerTypeFilter: Locator;
  readonly partnerNameFilter: Locator;
  readonly queryButton: Locator;
  readonly logoutLink: Locator;
  readonly addNewEntry: Locator;

  private activeSection?: Section;

  constructor(page: Page) {
    this.page = page;
    this.menuFrame = page.frameLocator('frame[name="menuframe"]');
    this.topMenuFrame = page.frameLocator('frame[name="topmenu"]');
    this.contentFrame = page.frameLocator('frame[name="contentframe"]');
    this.linkGeneralMaster = this.menuFrame.getByRole('link', { name: 'General Master', exact: true });
    this.linkBusinessPartner = this.menuFrame.getByRole('link', {
      name: 'Business Partner',
      exact: true,
    });
    this.comboboxBusinessPartnerType = this.contentFrame
      .getByRole('combobox', { name: 'Business Partner Type' })
      .or(page.getByRole('combobox', { name: 'Business Partner Type' }));
    this.comboboxCountryName = this.contentFrame.getByRole('combobox', { name: 'Country Name' });
    this.comboboxStateName = this.contentFrame.getByRole('combobox', { name: 'State Name' });
    this.comboboxCityName = this.contentFrame.getByRole('combobox', { name: 'City Name' });
    this.pendingEntriesSelect = this.contentFrame.locator('#slt_country');
    this.partnerTypeFilter = this.contentFrame.locator('#bpType1');
    this.partnerNameFilter = this.contentFrame.locator('[name="bpName"]');
    this.queryButton = this.contentFrame.locator('[name="Query"]');
    this.logoutLink = this.topMenuFrame.getByRole('link', { name: 'Logout', exact: true });
    this.addNewEntry = this.contentFrame.locator('img[src$="add-new.gif"]');
  }

  // ---------------------------------------------------------------- navigation

  async goto() {
    await this.page.goto('http://172.16.2.49:7005/DealProWeb/menu.do?method=showProductMenu&newWindow=Y');
    await pauseForPageVisibility(this.page);
  }

  async openGeneralMaster() {
    await this.linkGeneralMaster.click();
    await pauseForPageVisibility(this.page);
  }

  async openBusinessPartner() {
    await this.linkBusinessPartner.click();
    await pauseForPageVisibility(this.page);
  }

  async clickAddNewEntry() {
    await this.addNewEntry.click();
    await pauseForPageVisibility(this.page);
  }

  async selectBusinessPartnerType(label: string) {
    await this.comboboxBusinessPartnerType.selectOption({ label });
  }

  /**
   * Choose the partner type (default "Supplier") in the Business Partner Type dropdown,
   * click "add new" and make sure the "Add Supplier" detail section is shown.
   */
  async openNewSupplierEntry(partnerType = 'Supplier') {
    await this.selectBusinessPartnerType(partnerType);
    await this.clickAddNewEntry();

    const sectionShown = (timeout: number) =>
      this.labelCell('Supplier Short Name', 0, timeout).then(() => true, () => false);

    // The Supplier checkbox is normally ticked by the page itself. Only if the detail
    // section is not there, re-tick it so its click handler runs.
    if (!(await sectionShown(5000))) {
      const supplierCheckbox = this.contentFrame
        .locator('input[type="checkbox"][name*="supplier" i], input[type="checkbox"][value*="supplier" i]')
        .first();
      if ((await supplierCheckbox.count()) > 0) {
        if (await supplierCheckbox.isChecked()) {
          await supplierCheckbox.uncheck();
        }
        await supplierCheckbox.check();
        if (!(await sectionShown(5000))) {
          await supplierCheckbox.evaluate((element) => {
            const input = element as HTMLInputElement;
            input.checked = false;
            input.click(); // ticks the box again and runs its click handler
          });
          await sectionShown(8000);
        }
      }
    }

    await (await this.valueCell('Business Partner Name')).locator('input, textarea').first().waitFor({
      state: 'visible',
      timeout: 15000,
    });
  }

  // ---------------------------------------------------------------- search / authorize

  /** The partner's name cell in the results grid (first match, to avoid strict-mode failures). */
  partnerCell(partnerName: string): Locator {
    return this.contentFrame.getByRole('cell', { name: partnerName, exact: true }).first();
  }

  async searchByPartnerName(partnerName: string, partnerType = '- Select -') {
    await this.partnerTypeFilter.selectOption({ label: partnerType });
    await this.partnerNameFilter.fill(partnerName);
    await this.queryButton.click();
    const partnerCell = this.partnerCell(partnerName);
    try {
      await partnerCell.waitFor({ state: 'visible', timeout: 15000 });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('The configured Business Partner was not found.');
      }
      throw error;
    }
    await pauseForPageVisibility(this.page);
  }

  async openPendingEntries() {
    await this.pendingEntriesSelect.selectOption({ label: 'Pending Entries' });
    await pauseForPageVisibility(this.page);
  }

  async openAuthorizedEntries() {
    await this.pendingEntriesSelect.selectOption({ label: 'Authorized Entries' });
    await pauseForPageVisibility(this.page);
  }

  async authorizePendingEntry(partnerName: string) {
    const row = this.contentFrame
      .locator('tr')
      .filter({ has: this.contentFrame.getByRole('cell', { name: partnerName, exact: true }) })
      .filter({ has: this.contentFrame.getByRole('link', { name: 'Authorize', exact: true }) })
      .last();
    const dialogHandled = this.page
      .waitForEvent('dialog', { timeout: 10000 })
      .then(async (dialog) => {
        const message = dialog.message();
        const type = dialog.type();
        await dialog.accept();
        if (type !== 'confirm' || !/authoriz/i.test(message)) {
          throw new Error(`Unexpected authorization dialog: ${message}`);
        }
      });

    await Promise.all([
      row.getByRole('link', { name: 'Authorize', exact: true }).click(),
      dialogHandled,
    ]);
  }

  async logout() {
    await this.logoutLink.click();
    await this.page.waitForFunction(
      () => !Array.from(window.frames).some((frame) => frame.name === 'menuframe'),
      undefined,
      { timeout: 15000 },
    );
  }

  // ---------------------------------------------------------------- field helpers

  /** Restrict field lookups to one section; call with no argument to search everywhere. */
  useSection(section?: Section) {
    this.activeSection = section;
  }

  async fillField(label: string, value: string, occurrence = 0, inputIndex = 0) {
    this.validateIndex(occurrence);
    this.validateIndex(inputIndex);
    const field = (await this.valueCell(label, occurrence))
      .locator('input:visible, textarea:visible')
      .nth(inputIndex);
    await this.waitForControl(field, label);
    // The app silently cuts text at the field's maxlength: say so instead of failing later
    const maxLength = Number(await field.getAttribute('maxlength'));
    if (maxLength > 0 && value.length > maxLength) {
      throw new Error(
        `"${label}" accepts at most ${maxLength} characters but "${value}" has ${value.length}. ` +
          `Use a shorter value (see the matching SUPPLIER_* key in .env).`,
      );
    }
    await field.fill(value);
    await this.verifyInputValue(field, value, label);
  }

  /** Fill a field only if it exists and is editable. */
  async fillFieldIfEditable(label: string, value: string, occurrence = 0): Promise<boolean> {
    let field: Locator;
    try {
      field = (await this.valueCell(label, occurrence, 3000))
        .locator('input:visible, textarea:visible')
        .first();
    } catch {
      return false; // label not on this form: nothing to fill
    }
    if (!(await field.isVisible()) || !(await field.isEditable())) {
      return false;
    }
    await field.fill(value);
    return true;
  }

  /**
   * Fill a date field. These have a calendar picker and may be read-only, so fall back to
   * setting the value directly and firing the change events.
   */
  async fillDateField(label: string, value: string, occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('input:visible').first();
    await this.waitForControl(field, label);
    if (await field.isEditable()) {
      await field.fill(value);
    } else {
      await field.evaluate((element, newValue) => {
        const input = element as HTMLInputElement;
        input.removeAttribute('readonly');
        input.value = newValue;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    }
    await field.evaluate((element) => (element as HTMLInputElement).blur());
    await this.verifyInputValue(field, value, label);
  }

  async selectField(label: string, value: string, occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    await this.selectOptionAndVerify(field, value, label);
  }

  /**
   * Select `preferred` when that option exists; otherwise (or when no preference is
   * given) select the first real option, skipping "Select" / "- Select -" placeholders.
   */
  async selectFieldOrFirst(label: string, preferred = '', occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    const isReal = (text: string) => !!text && !/^-*\s*select/i.test(text);

    // Some lists are filled after another field loses focus: give them a moment
    let options: string[] = [];
    const deadline = Date.now() + 5000;
    do {
      options = (await field.locator('option').allInnerTexts()).map((text) => text.trim());
      if (options.some(isReal)) {
        break;
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);

    const target =
      (preferred && options.includes(preferred) ? preferred : undefined) ?? options.find(isReal);
    if (!target) {
      throw new Error(`No selectable option found for "${label}". Options: ${options.join(' | ')}`);
    }
    await this.selectOptionAndVerify(field, target, label);
  }

  /**
   * Tick a radio button next to a label (e.g. "Currency Type" -> "Nostro" / "Non-Nostro").
   * Tries the radio's accessible name, the text next to it, its value, and finally its position.
   */
  async selectRadio(label: string, option: string) {
    const labelCell = await this.labelCell(label);
    const containers: Locator[] = [
      labelCell.locator(`xpath=${CONTROL_CELL}[1]`),
      labelCell.locator('xpath=ancestor::tr[1]'),
    ];
    const text = option.trim();
    for (const container of containers) {
      const candidates: Locator[] = [
        container.getByRole('radio', { name: text, exact: true }),
        container.locator(`xpath=.//input[@type='radio'][normalize-space(following-sibling::text()[1])='${text}']`),
        container.locator(`xpath=.//label[normalize-space(.)='${text}']//input[@type='radio']`),
        container.locator(
          `xpath=.//input[@type='radio'][translate(@value,'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz')='${text.toLowerCase()}']`,
        ),
      ];
      for (const radio of candidates) {
        try {
          if ((await radio.count()) === 1) {
            await radio.check();
            if (await radio.isChecked()) {
              return;
            }
          }
        } catch {
          /* try the next way of finding it */
        }
      }
      // Last resort: two radios in the order shown on screen (first = "Nostro", second = "Non-Nostro")
      const radios = container.locator('input[type="radio"]');
      if ((await radios.count()) === 2) {
        const target = /^non/i.test(text) ? radios.nth(1) : radios.nth(0);
        await target.check();
        if (await target.isChecked()) {
          return;
        }
      }
    }
    throw new Error(
      `Could not select radio "${option}" for "${label}".\nVisible content:\n${await this.visibleLabels()}`,
    );
  }

  async fillAddressLine(index: number, value: string) {
    const input = await this.addressLineInput(index);
    await input.fill(value);
    await this.verifyInputValue(input, value, `Address line ${index + 1}`);
  }

  async selectCountryStateCity(country: string, state: string, city: string) {
    await this.selectOptionAndVerify(this.comboboxCountryName, country, 'Country Name');
    await this.waitForSelectOption(this.comboboxStateName, state);
    await this.selectOptionAndVerify(this.comboboxStateName, state, 'State Name');
    await this.waitForSelectOption(this.comboboxCityName, city);
    await this.selectOptionAndVerify(this.comboboxCityName, city, 'City Name');
  }

  /** Current value of the input next to a label. */
  async fieldValue(label: string, occurrence = 0): Promise<string> {
    const field = (await this.valueCell(label, occurrence))
      .locator('input:visible, textarea:visible')
      .first();
    return field.inputValue();
  }

  // ---------------------------------------------------------------- buttons

  /** "Update" in the Supplier details: validates the details and reloads the account section. */
  async update() {
    await (await this.findButton('Update', 0, 15000, 'details')).click();
    await this.waitForSectionsLoaded();
  }

  /** The "Add" button of the account mapping grid (found from the section's own heading). */
  async add(section: GridSection = 'account') {
    await (await this.findAddButton(section)).click();
  }

  async submit() {
    await (await this.findButton('Submit', 0, 15000, 'content')).click();
  }

  /** Let the nested frames finish (re)loading. */
  async waitForSectionsLoaded() {
    await this.page.waitForTimeout(800);
    for (const frame of this.nestedFrames()) {
      await frame.waitForLoadState('load').catch(() => undefined);
    }
  }

  /** True once the grid of this section shows at least one row (no "No Record Found"). */
  async hasRows(section: GridSection = 'account'): Promise<boolean> {
    try {
      for (const { scope } of await this.anchorScopes(section)) {
        const heading = scope.getByText(SECTION_ANCHORS[section]).filter({ visible: true }).first();
        // The first "Links" header after the section heading belongs to this section's grid
        const table = heading.locator(
          "xpath=following::*[(self::td or self::th) and normalize-space(.)='Links'][1]/ancestor::table[1]",
        );
        if ((await table.count()) === 0) {
          continue;
        }
        const empty = await table.getByText('No Record Found').filter({ visible: true }).count();
        return empty === 0;
      }
    } catch {
      /* frame is reloading */
    }
    return false;
  }

  // ---------------------------------------------------------------- application date / errors

  /** The application (business) date shown in the header banner, e.g. "Date: 29-Nov-2026". */
  async readApplicationDate(): Promise<Date | null> {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const pattern = /^\s*Date:\s*(\d{1,2})-([A-Za-z]{3})-(\d{4})/m;
    const frames = [
      ...this.page.frames().filter((frame) => frame.name() === 'topmenu'),
      ...this.page.frames().filter((frame) => frame.name() !== 'topmenu'),
    ];
    for (const frame of frames) {
      try {
        const text = await frame.locator('body').innerText({ timeout: 3000 });
        const match = pattern.exec(text);
        if (!match) {
          continue;
        }
        const month = months.indexOf(match[2].toLowerCase());
        if (month >= 0) {
          return new Date(Number(match[3]), month, Number(match[1]));
        }
      } catch {
        /* frame is reloading or has no body: try the next one */
      }
    }
    return null;
  }

  /** The application's "Errors List" page (shown when Submit fails server-side validation), or null. */
  async readErrorList(): Promise<{ text: string; html: string; lists: string[] } | null> {
    try {
      const heading = this.contentFrame.getByText('Errors List').first();
      if (!(await heading.isVisible())) {
        return null;
      }
      const body = this.contentFrame.locator('body');
      const lists = await body
        .locator('ul, ol')
        .evaluateAll((elements) =>
          elements.map((element) => element.outerHTML.replace(/\s+/g, ' ').trim()),
        );
      return {
        text: (await body.innerText()).replace(/\s+/g, ' ').trim(),
        html: await body.innerHTML(),
        lists,
      };
    } catch {
      return null; // frame is navigating
    }
  }

  // ---------------------------------------------------------------- frame / label plumbing

  private contentFrameObject(): Frame | undefined {
    return this.page.frames().find((frame) => frame.name() === 'contentframe');
  }

  /** Every frame nested (at any depth) inside "contentframe". */
  private nestedFrames(): Frame[] {
    const nested: Frame[] = [];
    const walk = (frame: Frame) => {
      for (const child of frame.childFrames()) {
        nested.push(child);
        walk(child);
      }
    };
    const content = this.contentFrameObject();
    if (content) {
      walk(content);
    }
    return nested;
  }

  private async frameHasAnchor(frame: Frame, anchor: RegExp): Promise<boolean> {
    try {
      return (await frame.getByText(anchor).filter({ visible: true }).count()) > 0;
    } catch {
      return false; // frame is reloading
    }
  }

  /** Frames that actually show the heading of a section (empty when it is not on screen yet). */
  private async anchorScopes(section: Exclude<Section, 'content'>): Promise<Scope[]> {
    const anchor = SECTION_ANCHORS[section];
    const matches: Scope[] = [];
    for (const frame of this.nestedFrames()) {
      if (await this.frameHasAnchor(frame, anchor)) {
        matches.push({
          description: `nested frame name="${frame.name() || '(none)'}" url=${frame.url()}`,
          scope: frame,
        });
      }
    }
    if (matches.length > 0) {
      return matches;
    }
    const content = this.contentFrameObject();
    if (content && (await this.frameHasAnchor(content, anchor))) {
      return [{ description: 'contentframe', scope: this.contentFrame }];
    }
    return [];
  }

  private async scopes(section: Section | undefined = this.activeSection): Promise<Scope[]> {
    if (section === 'content') {
      return [{ description: 'contentframe', scope: this.contentFrame }];
    }
    if (section) {
      const found = await this.anchorScopes(section);
      if (found.length > 0) {
        return found;
      }
    }
    // Section not recognised (yet) or no section chosen: nested frames first, then the content frame
    return [
      ...this.nestedFrames().map((frame) => ({
        description: `nested frame name="${frame.name() || '(none)'}" url=${frame.url()}`,
        scope: frame as Frame | FrameLocator,
      })),
      { description: 'contentframe', scope: this.contentFrame },
    ];
  }

  /** Debug helper: short visible cell texts per frame, so a wrong label name is easy to spot. */
  private async visibleLabels(): Promise<string> {
    const sections: string[] = [];
    for (const { description, scope } of await this.scopes()) {
      try {
        const texts = await scope.locator('td:visible').allInnerTexts();
        const labels = texts
          .map((text) => text.replace(/\s+/g, ' ').trim())
          .filter((text) => text.length > 0 && text.length <= 40);
        sections.push(`[${description}] ${[...new Set(labels)].join(' | ')}`);
      } catch {
        sections.push(`[${description}] (could not be read)`);
      }
    }
    const allFrames = this.page
      .frames()
      .map((frame) => `${frame.name() || '(no name)'} -> ${frame.url()}`)
      .join('\n  ');
    return `${sections.join('\n')}\nAll frames in this window:\n  ${allFrames}`;
  }

  /** Find a button in whichever frame holds it. */
  private async findButton(
    name: string,
    index = 0,
    timeout = 15000,
    section?: Section,
  ): Promise<Locator> {
    const deadline = Date.now() + timeout;
    do {
      for (const { scope } of await this.scopes(section ?? this.activeSection)) {
        try {
          const buttons = scope.getByRole('button', { name, exact: true });
          if ((await buttons.count()) > index) {
            return buttons.nth(index);
          }
        } catch {
          /* frame navigated or detached: try the next one */
        }
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    throw new Error(
      `Button "${name}" (#${index + 1}) was not found.\nVisible content:\n${await this.visibleLabels()}`,
    );
  }

  /** The first "Add" button that follows a section heading in the page. */
  private async findAddButton(section: GridSection, timeout = 15000): Promise<Locator> {
    const deadline = Date.now() + timeout;
    do {
      for (const { scope } of await this.anchorScopes(section)) {
        try {
          const heading = scope.getByText(SECTION_ANCHORS[section]).filter({ visible: true }).first();
          const add = heading.locator(
            "xpath=following::*[(self::input and @value='Add') or " +
              "((self::button or self::a or @role='button') and normalize-space(.)='Add')][1]",
          );
          if ((await add.count()) > 0) {
            return add;
          }
        } catch {
          /* frame navigated or detached: try the next one */
        }
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    throw new Error(
      `The "Add" button of the ${section} section was not found.\nVisible content:\n${await this.visibleLabels()}`,
    );
  }

  /**
   * The table cell holding an on-screen label (only cells that have a control next to them, so
   * grid column headers such as "Account Number" are ignored).
   */
  private async labelCell(label: string, occurrence = 0, timeout = 15000): Promise<Locator> {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^\\s*${escaped}\\s*[:*]*\\s*$`, 'i');
    const deadline = Date.now() + timeout;
    do {
      for (const { scope } of await this.scopes()) {
        try {
          const cells = scope
            .getByText(pattern)
            .filter({ visible: true })
            .locator(`xpath=ancestor-or-self::td[1][${CONTROL_CELL}]`);
          if ((await cells.count()) > occurrence) {
            return cells.nth(occurrence);
          }
        } catch {
          /* frame navigated or detached: try the next one */
        }
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    throw new Error(
      `Field "${label}" was not found or has no visible input.\n` +
        `Labels currently visible on the form:\n${await this.visibleLabels()}`,
    );
  }

  /** First cell after the label that actually holds a control (copes with ":" spacer cells). */
  private async valueCell(label: string, occurrence = 0, timeout = 15000) {
    return (await this.labelCell(label, occurrence, timeout)).locator(`xpath=${CONTROL_CELL}[1]`);
  }

  /** Wait for a control; on timeout, report the labels that ARE on the form. */
  private async waitForControl(field: Locator, label: string) {
    try {
      await field.waitFor({ state: 'visible', timeout: 15000 });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error(
          `Field "${label}" was not found or has no visible input.\n` +
            `Labels currently visible on the form:\n${await this.visibleLabels()}`,
        );
      }
      throw error;
    }
  }

  private async addressLineInput(index: number): Promise<Locator> {
    this.validateIndex(index);
    const labelCell = await this.labelCell('Address');
    const valueCell = await this.valueCell('Address');
    const inputs = valueCell.locator('input:visible, textarea:visible');
    const inputCount = await inputs.count();

    if (index < inputCount) {
      return inputs.nth(index);
    }

    const row = labelCell.locator('xpath=ancestor::tr[1]');
    const valueColumn = await labelCell.evaluate(
      (cell) => Array.from(cell.parentElement?.children ?? []).indexOf(cell) + 1,
    );
    const siblingRows = row.locator('xpath=following-sibling::tr');
    let remainingIndex = index - inputCount;

    for (let rowIndex = 0; rowIndex < (await siblingRows.count()); rowIndex++) {
      const siblingInputs = siblingRows
        .nth(rowIndex)
        .locator('td')
        .nth(valueColumn)
        .locator('input:visible, textarea:visible');
      const siblingInputCount = await siblingInputs.count();
      if (siblingInputCount === 0) {
        continue;
      }
      if (remainingIndex < siblingInputCount) {
        return siblingInputs.nth(remainingIndex);
      }
      remainingIndex -= siblingInputCount;
    }

    throw new Error(`Could not find Address line ${index + 1} in the partner form.`);
  }

  private async waitForSelectOption(select: Locator, value: string) {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactOptionText = new RegExp(`^\\s*${escapedValue}\\s*$`);
    await select.locator('option').filter({ hasText: exactOptionText }).waitFor({
      state: 'attached',
      timeout: 15000,
    });
  }

  private async selectOptionAndVerify(select: Locator, value: string, label: string) {
    await select.selectOption({ label: value });
    const selectedLabel = (await select.locator('option:checked').innerText()).trim();
    if (selectedLabel !== value) {
      throw new Error(`Could not select "${value}" for "${label}"; selected "${selectedLabel}".`);
    }
  }

  private async verifyInputValue(field: Locator, expected: string, label: string) {
    const actual = await field.inputValue();
    // Compare ignoring case: the app upper-cases some fields on blur
    if (actual.trim().toLowerCase() !== expected.trim().toLowerCase()) {
      throw new Error(`Value verification failed for "${label}": expected "${expected}", found "${actual}".`);
    }
  }

  private validateIndex(index: number) {
    if (!Number.isInteger(index) || index < 0) {
      throw new RangeError('Control index must be a non-negative integer');
    }
  }
}
