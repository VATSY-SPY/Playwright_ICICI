import { type Dialog, type Frame, type FrameLocator, type Locator, type Page } from 'playwright/test';

/** A place a form control can live: the content frame or a frame nested inside it. */
type Scope = { description: string; scope: Frame | FrameLocator };

/**
 * The FFMC form is split over several frames inside "contentframe".
 * Names come from the application's own frame names.
 */
export type Section = 'details' | 'mapping' | 'payment' | 'communication' | 'content';

/**
 * Frame names of the FFMC form (taken from the application itself). The page also contains
 * the frames of the other partner types (e.g. "authorizeddealeriiframeId", blank here), so
 * ADII names must NOT be used as fallbacks.
 */
const SECTION_FRAMES: Record<Exclude<Section, 'content'>, string[]> = {
  details: ['moneychangerframeid'],            // Code ... Remark and the Update button
  mapping: ['moneychangerFrame'],              // Branch / Product Code / Currency + Add
  payment: ['ffmcAccFrame'],                   // Payment Mode / Acc No. / Customer Id + Add
  communication: ['ffmcCommFrame'],            // Communication / Code + Add
};

/** Fallback when a frame name differs in case or spelling. */
const SECTION_FRAME_PATTERNS: Record<Exclude<Section, 'content'>, RegExp> = {
  details: /^moneychangerframeid$/i,
  mapping: /^moneychangerframe$|ffmcmapping/i,
  payment: /^ffmc.*acc/i,
  communication: /^ffmc.*comm/i,
};
import { pauseForPageVisibility } from './pageVisibility';

export class BusinessPartnerFFMC {
  readonly page: Page;
  readonly menuFrame: FrameLocator;
  readonly topMenuFrame: FrameLocator;
  readonly contentFrame: FrameLocator;
  readonly linkGeneralMaster: Locator;
  readonly linkBusinessPartner: Locator;
  readonly comboboxBusinessPartnerType: Locator;
  readonly img: Locator;
  readonly checkbox: Locator;
  readonly textbox: Locator;
  readonly textbox2: Locator;
  readonly textbox3: Locator;
  readonly comboboxCountryName: Locator;
  readonly comboboxStateName: Locator;
  readonly comboboxCityName: Locator;
  readonly textbox4: Locator;
  readonly textbox5: Locator;
  readonly textbox6: Locator;
  readonly textbox7: Locator;
  readonly textbox8: Locator;
  readonly textbox9: Locator;
  readonly textbox10: Locator;
  readonly imgSearchHomeBankBranch: Locator;
  readonly imgSearchTreasuryBranch: Locator;
  readonly textbox11: Locator;
  readonly textbox12: Locator;
  readonly imgClickHereToPick: Locator;
  readonly imgClickHereToPick2: Locator;
  readonly textbox13: Locator;
  readonly imgClickHereToPick3: Locator;
  readonly textbox14: Locator;
  readonly checkbox2: Locator;
  readonly textbox15: Locator;
  readonly buttonUpdate: Locator;
  readonly comboboxBranch: Locator;
  readonly comboboxProduct: Locator;
  readonly comboboxCurrency: Locator;
  readonly comboboxLicenseAuthority: Locator;
  readonly comboboxPaymentMode: Locator;
  readonly comboboxCommunication: Locator;
  readonly buttonAdd: Locator;
  readonly comboboxStatus: Locator;
  readonly textbox16: Locator;
  readonly textbox17: Locator;
  readonly checkbox3: Locator;
  readonly buttonAdd2: Locator;
  readonly buttonAdd3: Locator;
  readonly option: Locator;
  readonly buttonAssign: Locator;
  readonly buttonSubmit: Locator;
  readonly pendingEntriesSelect: Locator;
  readonly partnerTypeFilter: Locator;
  readonly partnerNameFilter: Locator;
  readonly queryButton: Locator;
  readonly logoutLink: Locator;
  readonly addNewEntry: Locator;
  readonly comboboxes: Locator;

  constructor(page: Page) {
    this.page = page;
    this.menuFrame = page.frameLocator('frame[name="menuframe"]');
    this.topMenuFrame = page.frameLocator('frame[name="topmenu"]');
    this.contentFrame = page.frameLocator('frame[name="contentframe"]');
    this.linkGeneralMaster = this.menuFrame.getByRole("link", { name: "General Master", exact: true });
    this.linkBusinessPartner = this.menuFrame.getByRole("link", {
      name: "Business Partner",
      exact: true,
    });
    this.comboboxBusinessPartnerType = this.contentFrame
      .getByRole("combobox", { name: "Business Partner Type" })
      .or(page.getByRole("combobox", { name: "Business Partner Type" }));
    this.img = this.contentFrame.getByRole("img");
    this.checkbox = this.contentFrame.getByRole("checkbox");
    this.textbox = this.contentFrame.getByRole("textbox");
    this.textbox2 = this.textbox.nth(1);
    this.textbox3 = this.textbox.nth(2);
    this.comboboxCountryName = this.contentFrame.getByRole("combobox", { name: "Country Name" });
    this.comboboxStateName = this.contentFrame.getByRole("combobox", { name: "State Name" });
    this.comboboxCityName = this.contentFrame.getByRole("combobox", { name: "City Name" });
    this.textbox4 = this.textbox.nth(3);
    this.textbox5 = this.textbox.nth(4);
    this.textbox6 = this.textbox.nth(5);
    this.textbox7 = this.textbox.nth(6);
    this.textbox8 = this.textbox.nth(7);
    this.textbox9 = this.textbox.nth(8);
    this.textbox10 = this.textbox.nth(9);
    this.imgSearchHomeBankBranch = this.contentFrame.getByRole("img", { name: "Search Home Bank Branch" });
    this.imgSearchTreasuryBranch = this.contentFrame.getByRole("img", { name: "Search Treasury Branch" });
    this.textbox11 = this.textbox.nth(10);
    this.textbox12 = this.textbox.nth(11);
    this.imgClickHereToPick = this.contentFrame.getByRole("img", { name: "Click Here to Pick up the date" }).nth(0);
    this.imgClickHereToPick2 = this.contentFrame.getByRole("img", { name: "Click Here to Pick up the date" }).nth(1);
    this.textbox13 = this.textbox.nth(12);
    this.imgClickHereToPick3 = this.contentFrame.getByRole("img", { name: "Click Here to Pick up the date" }).nth(2);
    this.textbox14 = this.textbox.nth(13);
    this.checkbox2 = this.checkbox.nth(1);
    this.textbox15 = this.textbox.nth(14);
    this.buttonUpdate = this.contentFrame.getByRole("button", { name: "Update" });
    this.comboboxBranch = this.contentFrame.getByRole("combobox", { name: "Branch" });
    this.comboboxProduct = this.contentFrame.getByRole("combobox", { name: "Product" });
    this.comboboxCurrency = this.contentFrame.getByRole("combobox", { name: "Currency" });
    this.comboboxLicenseAuthority = this.contentFrame.getByRole("combobox", { name: "License Authority" });
    this.comboboxPaymentMode = this.contentFrame.getByRole("combobox", { name: "Payment Mode" });
    this.comboboxCommunication = this.contentFrame.getByRole("combobox", { name: "Communication" });
    this.buttonAdd = this.contentFrame.getByRole("button", { name: "Add", exact: true }).nth(0);
    this.comboboxStatus = this.contentFrame.getByRole("combobox", { name: "Status" });
    this.textbox16 = this.textbox.nth(15);
    this.textbox17 = this.textbox.nth(16);
    this.checkbox3 = this.checkbox.nth(2);
    this.buttonAdd2 = this.contentFrame.getByRole("button", { name: "Add", exact: true }).nth(1);
    this.buttonAdd3 = this.contentFrame.getByRole("button", { name: "Add", exact: true }).nth(2);
    this.option = this.contentFrame.getByRole("option");
    this.buttonAssign = this.contentFrame.getByRole("button", { name: "Assign", exact: true });
    this.buttonSubmit = this.contentFrame.getByRole("button", { name: "Submit", exact: true });
    this.pendingEntriesSelect = this.contentFrame.locator("#slt_country");
    this.partnerTypeFilter = this.contentFrame.locator("#bpType1");
    this.partnerNameFilter = this.contentFrame.locator('[name="bpName"]');
    this.queryButton = this.contentFrame.locator('[name="Query"]');
    this.logoutLink = this.topMenuFrame.getByRole("link", { name: "Logout", exact: true });
    this.addNewEntry = this.contentFrame.locator('img[src$="add-new.gif"]');
    this.comboboxes = this.contentFrame.getByRole("combobox");
  }

  async goto() {
    await this.page.goto("http://172.16.2.49:7005/DealProWeb/menu.do?method=showProductMenu&newWindow=Y");
    await pauseForPageVisibility(this.page);
  }

  async openBusinessPartner() {
    await this.linkBusinessPartner.click();
    await pauseForPageVisibility(this.page);
  }

  async openGeneralMaster() {
    await this.linkGeneralMaster.click();
    await pauseForPageVisibility(this.page);
  }

  async clickAddNewEntry() {
    await this.addNewEntry.click();
    await pauseForPageVisibility(this.page);
  }

  /**
   * Choose the partner type (default "FFMC") in the Business Partner Type dropdown,
   * click "add new" and make sure the FFMC detail sections are shown.
   */
  async openNewFFMCEntry(partnerType = 'FFMC') {
    await this.selectBusinessPartnerType(partnerType);
    await this.clickAddNewEntry();
    // The FFMC section checkbox: its name/value are expected to contain "ffmc" or "moneychanger"
    const ffmcCheckbox = this.contentFrame
      .locator('input[type="checkbox"][name*="ffmc" i], input[type="checkbox"][value*="ffmc" i], ' +
          'input[type="checkbox"][name*="moneychanger" i], input[type="checkbox"][value*="moneychanger" i]')
      .first();
    await ffmcCheckbox.waitFor({ state: 'attached', timeout: 5000 }).catch(() => undefined);

    if ((await ffmcCheckbox.count()) > 0) {
      // The FFMC section is shown by the checkbox's click handler. If the box is already
      // ticked, check() does nothing and the handler never runs, so re-tick it.
      if (await ffmcCheckbox.isChecked()) {
        await ffmcCheckbox.uncheck();
      }
      await ffmcCheckbox.check();

      // The detail sections (Person Name, Mapping, Payment ...) should now be rendered.
      // If they are not, fire a native click once more.
      const sectionShown = (timeout: number) =>
        this.labelCell('Person Name', 0, timeout).then(() => true, () => false);
      if (!(await sectionShown(5000))) {
        await ffmcCheckbox.evaluate((element) => {
          const input = element as HTMLInputElement;
          input.checked = false;
          input.click(); // ticks the box again and runs its click handler
        });
        await sectionShown(8000);
      }
    }

    await (await this.valueCell('Business Partner Name')).locator('input, textarea').first().waitFor({
      state: 'visible',
      timeout: 15000,
    });
  }

  /**
   * The partner's name cell in the results grid. The name can appear in more than one cell
   * (e.g. a hidden/summary cell plus the grid cell), so take the first match instead of
   * letting Playwright's strict mode fail.
   */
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

  async selectBusinessPartnerType(label: string) {
    await this.comboboxBusinessPartnerType.selectOption({ label });
  }

  async checkCheckbox(index = 0) {
    await this.checkbox.nth(index).check();
  }

  async uncheckCheckbox(index = 0) {
    await this.checkbox.nth(index).uncheck();
  }

  async checkCheckbox2() {
    await this.checkbox2.check();
  }

  async uncheckCheckbox2() {
    await this.checkbox2.uncheck();
  }

  async checkCheckbox3() {
    await this.checkbox3.check();
  }

  async uncheckCheckbox3() {
    await this.checkbox3.uncheck();
  }

  async clickImg(index = 0) {
    await this.img.nth(index).click();
  }

  async fillTextbox(index: number, value: string) {
    this.validateIndex(index);
    await this.textbox.nth(index).fill(value);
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

  /** Fill a field only if it exists and is editable (e.g. auto-generated or read-only codes). */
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
   * Fill a date field. These often have a calendar picker and may be read-only,
   * so fall back to setting the value directly and firing the change events.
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

  /**
   * Every frame a control may live in: frames nested inside the content frame come first
   * (the FFMC detail sections are rendered in an inner frame), then the content frame itself.
   */
  private activeSection?: Section;

  /** Restrict field lookups to one section's frame; call with no argument to search everywhere. */
  useSection(section?: Section) {
    this.activeSection = section;
  }

  /** The frame of a section: by known name first, then by name pattern. */
  private sectionFrame(section: Exclude<Section, 'content'>): Frame | undefined {
    const frames = this.page.frames();
    for (const name of SECTION_FRAMES[section]) {
      const frame = frames.find((candidate) => candidate.name() === name);
      if (frame) {
        return frame;
      }
    }
    return frames.find(
      (candidate) => candidate.name() !== 'contentframe' && SECTION_FRAME_PATTERNS[section].test(candidate.name()),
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
      // If the FFMC details are not in their own frame, they are in the content frame itself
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

  /** Find a button in whichever frame holds it (nested frames first). */
  private async findButton(
    name: string,
    index = 0,
    timeout = 15000,
    section?: Section,
  ): Promise<Locator> {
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

  async setFieldCheckbox(label: string, checked = true) {
    const checkbox = (await this.valueCell(label)).locator('input[type="checkbox"]:visible').first();
    await checkbox.waitFor({ state: 'visible', timeout: 15000 });
    await checkbox.setChecked(checked);
    if (await checkbox.isChecked() !== checked) {
      throw new Error(`Could not ${checked ? 'check' : 'uncheck'} "${label}".`);
    }
  }

  async fillAddressLine(index: number, value: string) {
    const input = await this.addressLineInput(index);
    await input.fill(value);
    await this.verifyInputValue(input, value, `Address line ${index + 1}`);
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

    for (let rowIndex = 0; rowIndex < await siblingRows.count(); rowIndex++) {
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

  async selectField(label: string, value: string, occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    await this.selectOptionAndVerify(field, value, label);
  }

  /**
   * Select `preferred` when that option exists; otherwise (or when no preference is
   * given) select the first real option, skipping "- Select -" / "Select All" placeholders.
   */
  async selectFieldOrFirst(label: string, preferred = '', occurrence = 0) {
    this.validateIndex(occurrence);
    const field = (await this.valueCell(label, occurrence)).locator('select:visible').first();
    await this.waitForControl(field, label);
    const options = (await field.locator('option').allInnerTexts()).map((text) => text.trim());
    const target =
      (preferred && options.includes(preferred) ? preferred : undefined) ??
      options.find((text) => text && !/^-*\s*select/i.test(text));
    if (!target) {
      throw new Error(`No selectable option found for "${label}". Options: ${options.join(' | ')}`);
    }
    await this.selectOptionAndVerify(field, target, label);
  }

  async selectCountryStateCity(country: string, state: string, city: string) {
    await this.selectOptionAndVerify(this.comboboxCountryName, country, 'Country Name');
    await this.waitForSelectOption(this.comboboxStateName, state);
    await this.selectOptionAndVerify(this.comboboxStateName, state, 'State Name');
    await this.waitForSelectOption(this.comboboxCityName, city);
    await this.selectOptionAndVerify(this.comboboxCityName, city, 'City Name');
  }

  async fillTextbox2(value: string) { await this.textbox2.fill(value); }
  async fillTextbox3(value: string) { await this.textbox3.fill(value); }
  async fillTextbox4(value: string) { await this.textbox4.fill(value); }
  async fillTextbox5(value: string) { await this.textbox5.fill(value); }
  async fillTextbox6(value: string) { await this.textbox6.fill(value); }
  async fillTextbox7(value: string) { await this.textbox7.fill(value); }
  async fillTextbox8(value: string) { await this.textbox8.fill(value); }
  async fillTextbox9(value: string) { await this.textbox9.fill(value); }
  async fillTextbox10(value: string) { await this.textbox10.fill(value); }
  async fillTextbox11(value: string) { await this.textbox11.fill(value); }
  async fillTextbox12(value: string) { await this.textbox12.fill(value); }
  async fillTextbox13(value: string) { await this.textbox13.fill(value); }
  async fillTextbox14(value: string) { await this.textbox14.fill(value); }
  async fillTextbox15(value: string) { await this.textbox15.fill(value); }
  async fillTextbox16(value: string) { await this.textbox16.fill(value); }
  async fillTextbox17(value: string) { await this.textbox17.fill(value); }

  async selectCountryName(label: string) {
    await this.comboboxCountryName.selectOption({ label });
  }

  async selectStateName(label: string) {
    await this.comboboxStateName.selectOption({ label });
  }

  async selectCityName(label: string) {
    await this.comboboxCityName.selectOption({ label });
  }

  async clickSearchHomeBankBranch() {
    await this.imgSearchHomeBankBranch.click();
  }

  async clickSearchTreasuryBranch() {
    await this.imgSearchTreasuryBranch.click();
  }

  async selectHomeBankBranch(branchCode: string) {
    const searchIcon = (await this.valueCell('Home Branch')).locator('img:visible').first();
    await this.selectBranchFromLookup(searchIcon, branchCode);
  }

  async selectTreasuryBranch(branchCode: string) {
    const searchIcon = (await this.valueCell('Treasury Branch')).locator('img:visible').first();
    await this.selectBranchFromLookup(searchIcon, branchCode);
  }

  async openDatePicker(index = 0) {
    const locators = [
      this.imgClickHereToPick,
      this.imgClickHereToPick2,
      this.imgClickHereToPick3,
    ];
    if (!Number.isInteger(index) || index < 0 || index >= locators.length) {
      throw new RangeError('Date picker index must be 0, 1, or 2');
    }
    await locators[index].click();
  }

  async update() {
    await (await this.findButton('Update', 0, 15000, 'details')).click();
    // Update shows an alert and then reloads the mapping / payment / communication frames
    await this.waitForSectionsLoaded();
  }

  async selectBranch(label: string) {
    await this.comboboxBranch.selectOption({ label });
  }

  async selectProduct(label: string) {
    await this.comboboxProduct.selectOption({ label });
  }

  async selectCurrency(label: string) {
    await this.comboboxCurrency.selectOption({ label });
  }

  async selectStatus(label: string) {
    await this.comboboxStatus.selectOption({ label });
  }

  async add(index = 0) {
    if (!Number.isInteger(index) || index < 0 || index > 2) {
      throw new RangeError('Add button index must be 0, 1, or 2');
    }
    // Each grid lives in its own frame and has exactly one Add button
    const sections: Section[] = ['mapping', 'payment', 'communication'];
    await (await this.findButton('Add', 0, 15000, sections[index])).click();
  }

  async assign() {
    await (await this.findButton('Assign', 0, 15000, 'content')).click();
  }

  async submit() {
    await (await this.findButton('Submit', 0, 15000, 'content')).click();
  }

  /** Let the mapping / payment / communication frames finish (re)loading. */
  async waitForSectionsLoaded() {
    await this.page.waitForTimeout(800);
    for (const section of ['mapping', 'payment', 'communication'] as const) {
      const frame = this.sectionFrame(section);
      await frame?.waitForLoadState('load').catch(() => undefined);
    }
  }

  /** Current value of the input next to a label (e.g. to confirm a lookup popup filled it). */
  async fieldValue(label: string, occurrence = 0): Promise<string> {
    const field = (await this.valueCell(label, occurrence))
      .locator('input:visible, textarea:visible')
      .first();
    return field.inputValue();
  }

  /**
   * The application (business) date shown in the header banner, e.g. "Date: 13-Dec-2025".
   * This can differ from the PC clock, and the app validates entered dates against it.
   * Returns null if the banner cannot be found.
   */
  async readApplicationDate(): Promise<Date | null> {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const pattern = /^\s*Date:\s*(\d{1,2})-([A-Za-z]{3})-(\d{4})/m;
    // The banner is normally in "topmenu"; check it first, then any other frame.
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

  /**
   * The Location Mapping row: the one holding the Assign button, a select list and the "Location"
   * label (innermost match, in case the page nests layout tables).
   */
  private locationRow(): Locator {
    return this.contentFrame
      .locator('tr')
      .filter({ has: this.contentFrame.getByRole('button', { name: 'Assign', exact: true }) })
      .filter({ has: this.contentFrame.locator('select') })
      .filter({ hasText: /Location/ })
      .last();
  }

  /** Available (left) and assigned (right) location lists. */
  private locationLists() {
    const lists = this.locationRow().locator('select');
    return { available: lists.nth(0), assigned: lists.nth(1) };
  }

  /** Number of locations in the "assigned" list, or -1 if that list cannot be read. */
  async assignedLocationCount(): Promise<number> {
    try {
      return await this.locationLists().assigned.locator('option').count();
    } catch {
      return -1;
    }
  }

  private async assignedLocationTexts(): Promise<string[]> {
    try {
      return (await this.locationLists().assigned.locator('option').allInnerTexts()).map((t) => t.trim());
    } catch {
      return [];
    }
  }

  private async waitUntilLocationAssigned(location: string, timeout: number): Promise<boolean> {
    const wanted = location.trim().toLowerCase();
    const deadline = Date.now() + timeout;
    do {
      const assigned = await this.assignedLocationTexts();
      if (assigned.some((text) => text.toLowerCase() === wanted)) {
        return true;
      }
      await this.page.waitForTimeout(250);
    } while (Date.now() < deadline);
    return false;
  }

  /**
   * Move a location from the left list to the "assigned" list and CONFIRM it moved.
   * Tries several ways of selecting + pressing Assign, because older JS handlers
   * sometimes only react to a real mouse click on the option:
   *   1. selectOption + Assign   2. click the option + Assign
   *   3. double-click the option 4. selectOption + synthetic click on Assign
   */
  async assignLocation(location: string, recentAlerts: () => string[] = () => []) {
    const { available } = this.locationLists();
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
      ['selectOption + synthetic click on Assign', async () => {
        await available.selectOption({ label: location });
        await assignButton.dispatchEvent('click');
      }],
    ];

    const tried: string[] = [];
    for (const [name, run] of attempts) {
      if (await this.waitUntilLocationAssigned(location, 300)) {
        return; // already moved (a previous attempt was just slow)
      }
      tried.push(name);
      try {
        await run();
      } catch {
        continue; // this way of clicking is not possible here: try the next one
      }
      if (await this.waitUntilLocationAssigned(location, 3000)) {
        return;
      }
    }

    const availableTexts = (await available.locator('option').allInnerTexts()).map((t) => t.trim());
    const alerts = recentAlerts();
    throw new Error(
      `Location "${location}" was not moved to the assigned list.\n` +
        `Tried: ${tried.join(' | ')}\n` +
        `Alerts seen: ${alerts.length ? alerts.join(' | ') : '(none)'}\n` +
        `Available list: ${availableTexts.join(', ') || '(empty)'}\n` +
        `Assigned list: ${(await this.assignedLocationTexts()).join(', ') || '(empty)'}`,
    );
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

  /** True once the grid of this section shows at least one row (no "No Record Found"). */
  async hasRows(section: 'mapping' | 'payment' | 'communication'): Promise<boolean> {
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

  async openPendingEntries() {
    await this.pendingEntriesSelect.selectOption({ label: "Pending Entries" });
    await pauseForPageVisibility(this.page);
  }

  async openAuthorizedEntries() {
    await this.pendingEntriesSelect.selectOption({ label: "Authorized Entries" });
    await pauseForPageVisibility(this.page);
  }

  async authorizePendingEntry(partnerName: string) {
    const partnerCell = this.contentFrame
      .getByRole("cell", { name: partnerName, exact: true })
      .filter({ visible: true })
      .last();
    await partnerCell.waitFor({ state: "visible", timeout: 15000 });

    const row = partnerCell.locator("xpath=ancestor::tr[1]");
    const authorizeLink = row
      .getByRole("link", { name: "Authorize", exact: true })
      .filter({ visible: true })
      .first();
    await authorizeLink.waitFor({ state: "visible", timeout: 10000 });

    let dialogHandled: Promise<void> | undefined;
    let dialogError: Error | undefined;
    const handleDialog = (dialog: Dialog) => {
      dialogHandled = (async () => {
        const message = dialog.message();
        const type = dialog.type();
        if (type !== "confirm" || !/authoriz/i.test(message)) {
          await dialog.dismiss();
          dialogError = new Error(`Unexpected authorization dialog: ${message}`);
          return;
        }
        await dialog.accept();
      })().catch((error: unknown) => {
        dialogError = error instanceof Error ? error : new Error(String(error));
      });
    };

    this.page.on("dialog", handleDialog);
    try {
      await authorizeLink.click();
      await dialogHandled;
      if (dialogError) throw dialogError;
    } finally {
      this.page.off("dialog", handleDialog);
    }
  }

  async logout() {
    await this.logoutLink.click();
    await this.page.waitForFunction(
      () => !Array.from(window.frames).some((frame) => frame.name === "menuframe"),
      undefined,
      { timeout: 15000 },
    );
  }

  private async selectBranchFromLookup(searchIcon: Locator, branchCode: string) {
    const popupPromise = this.page.waitForEvent("popup", { timeout: 10000 });
    await searchIcon.click();
    const popup = await popupPromise;
    await popup.waitForLoadState("domcontentloaded");
    await popup.locator("#filtername").selectOption({ label: "Branch Code" });
    await popup.locator("#filter").fill(branchCode);
    await popup.getByRole("button", { name: "Go" }).click();
    await popup.getByRole("link", { name: branchCode, exact: true }).click();
  }

  private async valueCell(label: string, occurrence = 0, timeout = 15000) {
    // First cell after the label that actually holds a control (copes with ":" spacer cells)
    return (await this.labelCell(label, occurrence, timeout)).locator(
      "xpath=following-sibling::td[.//input[not(@type='hidden')] or .//textarea or .//select][1]",
    );
  }

  private async waitForSelectOption(select: Locator, value: string) {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const exactOptionText = new RegExp(`^\\s*${escapedValue}\\s*$`);
    const option = select
      .locator('option')
      .filter({ hasText: exactOptionText });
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
   * The table cell holding an on-screen label. Searches the nested frames and the content
   * frame, and waits for the label to appear (sections are rendered after a checkbox click).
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

  async selectOption(index: number, label?: string) {
    this.validateIndex(index);
    const option = this.option.nth(index);
    if (label) {
      const matchingOption = this.option.getByText(label, { exact: true });
      await matchingOption.click();
      return;
    }
    await option.click();
  }

  async clickOption(index = 0) {
    this.validateIndex(index);
    await this.option.nth(index).click();
  }

  private validateIndex(index: number) {
    if (!Number.isInteger(index) || index < 0) {
      throw new RangeError('Control index must be a non-negative integer');
    }
  }
}

