import { type Frame, type FrameLocator, type Locator, type Page } from 'playwright/test';
import { pauseForPageVisibility } from './pageVisibility';

/** A place a form control can live: the content frame or a frame nested inside it. */
type Scope = { description: string; scope: Frame | FrameLocator };

/**
 * The Branch form is split over several frames inside "contentframe":
 *   details       "Add : Branch :: Details" (Branch Code ... Branch Pool Account) + Update button
 *   mapping       "Mapping :: Details"       (Product Code / Currency + Add)
 *   communication "Communication :: Details" (Communication / Code + Add)
 *   content       the main frame: partner name, address, Location mapping, Submit
 */
export type Section = 'details' | 'mapping' | 'communication' | 'content';
type FrameSection = Exclude<Section, 'content'>;

/** Frame names (the page also holds the blank frames of the other partner types). */
const SECTION_FRAME_NAMES: Record<FrameSection, string[]> = {
  details: ['branchframeId'],
  mapping: ['branchMappingFrame'],
  communication: ['branchCommFrame'],
};

/** Fallbacks for frames that are already loaded: by name pattern, then by the URL they show. */
const SECTION_FRAME_NAME_PATTERNS: Record<FrameSection, RegExp> = {
  details: /^branchframeid$/i,
  mapping: /^branch.*mapping/i,
  communication: /^branch.*comm/i,
};
const SECTION_FRAME_URL_PATTERNS: Record<FrameSection, RegExp> = {
  details: /businessPartnerForm=Branch/i,
  mapping: /mapping\.do/i,
  communication: /communication/i,
};

export class BusinessPartnerBranch {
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

  constructor(page: Page) {
    this.page = page;
    this.menuFrame = page.frameLocator('frame[name="menuframe"]');
    this.topMenuFrame = page.frameLocator('frame[name="topmenu"]');
    this.contentFrame = page.frameLocator('frame[name="contentframe"]');
    this.linkGeneralMaster = this.menuFrame.getByRole('link', { name: 'General Master', exact: true });
    this.linkBusinessPartner = this.menuFrame.getByRole('link', { name: 'Business Partner', exact: true });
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

  // ------------------------------------------------------------------ navigation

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

  async selectBusinessPartnerType(label: string) {
    await this.comboboxBusinessPartnerType.selectOption({ label });
  }

  async clickAddNewEntry() {
    await this.addNewEntry.click();
    await pauseForPageVisibility(this.page);
  }

  /**
   * Choose the partner type (default "Branch") in the Business Partner Type dropdown, click
   * "add new" and make sure the "Add : Branch" section is shown (the Branch tick-box in the
   * "Partner Type" row is normally ticked already).
   */
  async openNewBranchEntry(partnerType = 'Branch') {
    await this.selectBusinessPartnerType(partnerType);
    await this.clickAddNewEntry();

    const branchCheckbox = this.contentFrame
      .locator('input[type="checkbox"][name*="branch" i], input[type="checkbox"][value*="branch" i]')
      .first();
    const sectionShown = (timeout: number) =>
      this.labelCell('Branch Code', 0, timeout).then(() => true, () => false);

    if (!(await sectionShown(5000)) && (await branchCheckbox.count()) > 0) {
      // The section is shown by the tick-box's click handler: re-tick it so the handler runs
      if (await branchCheckbox.isChecked()) {
        await branchCheckbox.uncheck();
      }
      await branchCheckbox.check();
      if (!(await sectionShown(5000))) {
        await branchCheckbox.evaluate((element) => {
          const input = element as HTMLInputElement;
          input.checked = false;
          input.click();
        });
        await sectionShown(8000);
      }
    }

    await (await this.valueCell('Business Partner Name')).locator('input, textarea').first().waitFor({
      state: 'visible',
      timeout: 15000,
    });
  }

  async openPendingEntries() {
    await this.pendingEntriesSelect.selectOption({ label: 'Pending Entries' });
    await pauseForPageVisibility(this.page);
  }

  async openAuthorizedEntries() {
    await this.pendingEntriesSelect.selectOption({ label: 'Authorized Entries' });
    await pauseForPageVisibility(this.page);
  }

  /**
   * The partner's name cell in the results grid. The name can appear in more than one cell,
   * so take the first match instead of letting Playwright's strict mode fail.
   */
  partnerCell(partnerName: string): Locator {
    return this.contentFrame.getByRole('cell', { name: partnerName, exact: true }).first();
  }

  async searchByPartnerName(partnerName: string, partnerType = '- Select -') {
    await this.partnerTypeFilter.selectOption({ label: partnerType });
    await this.partnerNameFilter.fill(partnerName);
    await this.queryButton.click();
    try {
      await this.partnerCell(partnerName).waitFor({ state: 'visible', timeout: 15000 });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new Error('The configured Business Partner was not found.');
      }
      throw error;
    }
    await pauseForPageVisibility(this.page);
  }

  async authorizePendingEntry(partnerName: string) {
    // The grid row that holds both the partner name and its Authorize link
    const row = this.contentFrame
      .locator('tr')
      .filter({ has: this.contentFrame.getByRole('cell', { name: partnerName, exact: true }) })
      .filter({ has: this.contentFrame.getByRole('link', { name: 'Authorize', exact: true }) })
      .last();
    const dialogHandled = this.page.waitForEvent('dialog', { timeout: 10000 }).then(async (dialog) => {
      const message = dialog.message();
      const type = dialog.type();
      await dialog.accept();
      if (type !== 'confirm' || !/authoriz/i.test(message)) {
        throw new Error(`Unexpected authorization dialog: ${message}`);
      }
    });
    await Promise.all([row.getByRole('link', { name: 'Authorize', exact: true }).click(), dialogHandled]);
  }

  async logout() {
    await this.logoutLink.click();
    await this.page.waitForFunction(
      () => !Array.from(window.frames).some((frame) => frame.name === 'menuframe'),
      undefined,
      { timeout: 15000 },
    );
  }

  /**
   * The application (business) date shown in the header banner, e.g. "Date: 29-Nov-2026".
   * It can differ from the PC clock and the app validates entered dates against it.
   */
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

  // ------------------------------------------------------------------ frames / sections

  private activeSection?: Section;

  /** Restrict field lookups to one section's frame; call with no argument to search everywhere. */
  useSection(section?: Section) {
    this.activeSection = section;
  }

  /** The frame of a section: by name, then (once loaded) by name pattern or by the page it shows. */
  private sectionFrame(section: FrameSection): Frame | undefined {
    const frames = this.page.frames();
    for (const name of SECTION_FRAME_NAMES[section]) {
      const frame = frames.find((candidate) => candidate.name() === name);
      if (frame) {
        return frame;
      }
    }
    return frames.find(
      (candidate) =>
        candidate.name() !== 'contentframe' &&
        candidate.url() !== 'about:blank' &&
        candidate.url() !== '' &&
        (SECTION_FRAME_NAME_PATTERNS[section].test(candidate.name()) ||
          SECTION_FRAME_URL_PATTERNS[section].test(candidate.url())),
    );
  }

  private scopes(section: Section | undefined = this.activeSection): Scope[] {
    if (section === 'content') {
      return [{ description: 'contentframe', scope: this.contentFrame }];
    }
    if (section) {
      const frame = this.sectionFrame(section);
      if (frame) {
        return [{ description: `frame "${frame.name()}"`, scope: frame }];
      }
      // If the Branch details are not in their own frame, they are in the content frame itself
      return section === 'details' ? [{ description: 'contentframe', scope: this.contentFrame }] : [];
    }

    const nested: Scope[] = [];
    const content = this.page.frames().find((frame) => frame.name() === 'contentframe');
    const walk = (frame: Frame) => {
      for (const child of frame.childFrames()) {
        nested.push({
          description: `nested frame name="${child.name() || '(none)'}" url=${child.url()}`,
          scope: child,
        });
        walk(child);
      }
    };
    if (content) {
      walk(content);
    }
    return [...nested, { description: 'contentframe', scope: this.contentFrame }];
  }

  /** Debug helper: short visible cell texts per frame, so a wrong label name is easy to spot. */
  private async visibleLabels(): Promise<string> {
    const sections: string[] = [];
    for (const { description, scope } of this.scopes()) {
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
  private async findButton(name: string, index = 0, timeout = 15000, section?: Section): Promise<Locator> {
    const deadline = Date.now() + timeout;
    do {
      for (const { scope } of this.scopes(section ?? this.activeSection)) {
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

  // ------------------------------------------------------------------ generic field actions

  /** True when a label is on screen (waits up to `timeout`). Handy for optional sections. */
  async hasLabel(label: string, timeout = 1500): Promise<boolean> {
    try {
      await this.labelCell(label, 0, timeout);
      return true;
    } catch {
      return false;
    }
  }

  async fillField(label: string, value: string, occurrence = 0, inputIndex = 0) {
    this.validateIndex(occurrence);
    this.validateIndex(inputIndex);
    const field = (await this.valueCell(label, occurrence))
      .locator('input:visible, textarea:visible')
      .nth(inputIndex);
    await this.waitForControl(field, label);
    await field.fill(value);
    await this.verifyInputValue(field, value, label);
  }

  /** Amount fields: the app may reformat the number (1,000,000.00), so compare the numeric value. */
  async fillNumberField(label: string, value: string, occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('input:visible').first();
    await this.waitForControl(field, label);
    await field.fill(value);
    await field.evaluate((element) => (element as HTMLInputElement).blur());
    const actual = Number((await field.inputValue()).replace(/[^0-9.-]/g, ''));
    if (!Number.isFinite(actual) || actual !== Number(value.replace(/[^0-9.-]/g, ''))) {
      throw new Error(`Value verification failed for "${label}": expected "${value}", found "${await field.inputValue()}".`);
    }
  }

  /** Fill a field only if it exists and is editable. */
  async fillFieldIfEditable(label: string, value: string, occurrence = 0): Promise<boolean> {
    let field: Locator;
    try {
      field = (await this.valueCell(label, occurrence, 3000)).locator('input:visible, textarea:visible').first();
    } catch {
      return false;
    }
    if (!(await field.isVisible()) || !(await field.isEditable())) {
      return false;
    }
    await field.fill(value);
    return true;
  }

  /** Date fields may be read-only (calendar picker): fall back to setting the value directly. */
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

  /** Text of the option currently selected in the drop-down next to a label. */
  async selectedOptionText(label: string, occurrence = 0): Promise<string> {
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    return (await field.locator('option:checked').innerText()).trim();
  }

  async fieldValue(label: string, occurrence = 0): Promise<string> {
    const field = (await this.valueCell(label, occurrence)).locator('input:visible, textarea:visible').first();
    return field.inputValue();
  }

  async selectField(label: string, value: string, occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    await this.selectOptionAndVerify(field, value, label);
  }

  /**
   * Select `preferred` when that option exists; otherwise select the first real option,
   * skipping "- Select -" / "Select All" placeholders.
   */
  async selectFieldOrFirst(label: string, preferred = '', occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    await this.selectPreferredOrFirst(field, label, preferred);
  }

  /** Like selectFieldOrFirst, but does nothing (returns false) when the list is disabled. */
  async selectFieldIfEnabled(label: string, preferred = '', occurrence = 0): Promise<boolean> {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    if (!(await field.isEnabled())) {
      return false;
    }
    await this.selectPreferredOrFirst(field, label, preferred);
    return true;
  }

  /**
   * Tick / untick the check box in a label's value cell. `index` picks the box when the cell holds
   * several (e.g. "Allow Add Stock" holds the stock box first, then "Allow Add Currency Note").
   */
  async setFieldCheckbox(label: string, checked = true, index = 0) {
    this.validateIndex(index);
    const checkbox = (await this.valueCell(label)).locator('input[type="checkbox"]').nth(index);
    await checkbox.waitFor({ state: 'visible', timeout: 15000 });
    await checkbox.setChecked(checked);
    if ((await checkbox.isChecked()) !== checked) {
      throw new Error(`Could not ${checked ? 'check' : 'uncheck'} "${label}".`);
    }
  }

  /** YES / NO radio pair next to a label (e.g. "Allow Tran For Non Acc Holder"). */
  async setYesNo(label: string, answer: 'YES' | 'NO') {
    const radios = (await this.valueCell(label)).locator('input[type="radio"]');
    await radios.nth(answer === 'YES' ? 0 : 1).check();
  }

  /** "hh : mm" selects next to a label (e.g. "Cut-Off Time", "Off Market Cut-Off Time"). */
  async selectTime(label: string, hour: string, minute: string) {
    const selects = (await this.valueCell(label)).locator('select:visible');
    await this.selectOptionAndVerify(selects.nth(0), hour, `${label} (hh)`);
    await this.selectOptionAndVerify(selects.nth(1), minute, `${label} (mm)`);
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

  // ------------------------------------------------------------------ buttons / grids

  /** "Update" button of the Branch details (validates, answers with an alert, reloads the grids). */
  async update() {
    await (await this.findButton('Update', 0, 15000, 'details')).click();
    await this.waitForSectionsLoaded();
  }

  /** "Add" button of the Mapping or the Communication grid (each frame has exactly one). */
  async add(section: 'mapping' | 'communication') {
    await (await this.findButton('Add', 0, 15000, section)).click();
  }

  async assign() {
    await (await this.findButton('Assign', 0, 15000, 'content')).click();
  }

  async submit() {
    await (await this.findButton('Submit', 0, 15000, 'content')).click();
  }

  /** Let the mapping / communication frames finish (re)loading. */
  async waitForSectionsLoaded() {
    await this.page.waitForTimeout(800);
    for (const section of ['mapping', 'communication'] as const) {
      await this.sectionFrame(section)?.waitForLoadState('load').catch(() => undefined);
    }
  }

  /** True once the grid of this section shows at least one row (no "No Record Found"). */
  async hasRows(section: 'mapping' | 'communication'): Promise<boolean> {
    const frame = this.sectionFrame(section);
    if (!frame) {
      return false;
    }
    try {
      const headerShown = await frame.getByText('Links').first().isVisible();
      const empty = await frame.getByText('No Record Found').filter({ visible: true }).count();
      return headerShown && empty === 0;
    } catch {
      return false; // frame is reloading
    }
  }

  /**
   * The application's "Errors List" page (shown when Submit fails server-side validation),
   * or null when it is not on screen.
   */
  async readErrorList(): Promise<{ text: string; html: string; lists: string[] } | null> {
    try {
      const heading = this.contentFrame.getByText('Errors List').first();
      if (!(await heading.isVisible())) {
        return null;
      }
      const body = this.contentFrame.locator('body');
      const lists = await body
        .locator('ul, ol')
        .evaluateAll((elements) => elements.map((element) => element.outerHTML.replace(/\s+/g, ' ').trim()));
      return {
        text: (await body.innerText()).replace(/\s+/g, ' ').trim(),
        html: await body.innerHTML(),
        lists,
      };
    } catch {
      return null; // frame is navigating
    }
  }

  // ------------------------------------------------------------------ optional Location Mapping

  private locationRow(): Locator {
    return this.contentFrame
      .locator('tr')
      .filter({ has: this.contentFrame.getByRole('button', { name: 'Assign', exact: true }) })
      .filter({ has: this.contentFrame.locator('select') })
      .filter({ hasText: /Location/ })
      .last();
  }

  private async assignedLocationTexts(): Promise<string[]> {
    try {
      const assigned = this.locationRow().locator('select').nth(1);
      return (await assigned.locator('option').allInnerTexts()).map((t) => t.trim());
    } catch {
      return [];
    }
  }

  private async waitUntilLocationAssigned(location: string, timeout: number): Promise<boolean> {
    const wanted = location.trim().toLowerCase();
    const deadline = Date.now() + timeout;
    do {
      if ((await this.assignedLocationTexts()).some((text) => text.toLowerCase() === wanted)) {
        return true;
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    return false;
  }

  /** Move a location to the "assigned" list and confirm it moved (tries several ways of clicking). */
  async assignLocation(location: string, recentAlerts: () => string[] = () => []) {
    const available = this.locationRow().locator('select').nth(0);
    await available.waitFor({ state: 'visible', timeout: 15000 });
    const escaped = location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const option = available.locator('option').filter({ hasText: new RegExp(`^\\s*${escaped}\\s*$`) }).first();
    await option.waitFor({ state: 'attached', timeout: 15000 });
    const assignButton = this.locationRow().getByRole('button', { name: 'Assign', exact: true });

    const attempts: Array<[string, () => Promise<void>]> = [
      ['selectOption + Assign', async () => {
        await available.selectOption({ label: location });
        await assignButton.click();
      }],
      ['click option + Assign', async () => {
        await option.click();
        await assignButton.click();
      }],
      ['double-click option', async () => {
        await option.dblclick();
      }],
    ];
    const tried: string[] = [];
    for (const [name, run] of attempts) {
      if (await this.waitUntilLocationAssigned(location, 300)) {
        return;
      }
      tried.push(name);
      try {
        await run();
      } catch {
        continue;
      }
      if (await this.waitUntilLocationAssigned(location, 3000)) {
        return;
      }
    }
    const alerts = recentAlerts();
    throw new Error(
      `Location "${location}" was not moved to the assigned list.\n` +
        `Tried: ${tried.join(' | ')}\n` +
        `Alerts seen: ${alerts.length ? alerts.join(' | ') : '(none)'}\n` +
        `Assigned list: ${(await this.assignedLocationTexts()).join(', ') || '(empty)'}`,
    );
  }

  // ------------------------------------------------------------------ internals

  private async selectPreferredOrFirst(field: Locator, label: string, preferred: string) {
    const options = (await field.locator('option').allInnerTexts()).map((text) => text.trim());
    const target =
      (preferred && options.includes(preferred) ? preferred : undefined) ??
      options.find((text) => text && !/^-*\s*select/i.test(text));
    if (!target) {
      throw new Error(`No selectable option found for "${label}". Options: ${options.join(' | ')}`);
    }
    await this.selectOptionAndVerify(field, target, label);
  }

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

  private async valueCell(label: string, occurrence = 0, timeout = 15000) {
    // First cell after the label that actually holds a control (copes with ":" spacer cells)
    return (await this.labelCell(label, occurrence, timeout)).locator(
      "xpath=following-sibling::td[.//input[not(@type='hidden')] or .//textarea or .//select][1]",
    );
  }

  private async waitForSelectOption(select: Locator, value: string) {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const option = select.locator('option').filter({ hasText: new RegExp(`^\\s*${escapedValue}\\s*$`) });
    await option.waitFor({ state: 'attached', timeout: 15000 });
  }

  private async selectOptionAndVerify(select: Locator, value: string, label: string) {
    await select.selectOption({ label: value });
    const selectedLabel = (await select.locator('option:checked').innerText()).trim();
    if (selectedLabel !== value) {
      throw new Error(`Could not select "${value}" for "${label}"; selected "${selectedLabel}".`);
    }
  }

  /**
   * The table cell holding an on-screen label. Searches the active section (or all nested
   * frames and the content frame) and waits for the label to appear.
   */
  private async labelCell(label: string, occurrence = 0, timeout = 15000): Promise<Locator> {
    // Tolerate a trailing ":" or "*" and extra whitespace in the on-screen label
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^\\s*${escaped}\\s*[:*]*\\s*$`, 'i');
    const deadline = Date.now() + timeout;
    do {
      for (const { scope } of this.scopes()) {
        try {
          const cells = scope
            .getByText(pattern)
            .filter({ visible: true })
            .locator('xpath=ancestor-or-self::td[1]');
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
