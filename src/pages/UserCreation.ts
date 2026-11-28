import { type FrameLocator, type Locator, type Page } from 'playwright/test';

export class UserCreation {
  readonly page: Page;
  readonly contentFrame: FrameLocator;
  readonly revSlider31Rs: Locator;
  readonly loginidfield: Locator;
  readonly passwordfield: Locator;
  readonly buttonLogin: Locator;
  readonly linkSecurity: Locator;
  readonly linkBank: Locator;
  readonly linkUser: Locator;
  readonly logoutLink: Locator;
  readonly img: Locator;
  readonly radio: Locator;
  readonly textbox: Locator;
  readonly textbox2: Locator;
  readonly textbox3: Locator;
  readonly textbox4: Locator;
  readonly textbox5: Locator;
  readonly textbox6: Locator;
  readonly textbox7: Locator;
  readonly textbox8: Locator;
  readonly textbox9: Locator;
  readonly textbox10: Locator;
  readonly comboboxCategory: Locator;
  readonly textbox11: Locator;
  readonly combobox: Locator;
  readonly combobox2: Locator;
  readonly imgSearchBranch: Locator;
  readonly textbox12: Locator;
  readonly comboboxProfileName: Locator;
  readonly sexSelect: Locator;
  readonly option: Locator;
  readonly loginIdInput: Locator;
  readonly firstNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly employeeCodeInput: Locator;
  readonly emailInput: Locator;
  readonly designationInput: Locator;
  readonly departmentInput: Locator;
  readonly externalUserCodeInput: Locator;
  readonly branchCodeInput: Locator;
  readonly roleSelect: Locator;
  readonly assignedRoleSelect: Locator;
  readonly pendingEntriesSelect: Locator;
  readonly searchFieldSelect: Locator;
  readonly searchInput: Locator;
  readonly searchGoControl: Locator;
  readonly passwordInput: Locator;
  readonly confirmPasswordInput: Locator;
  readonly imgAddNewEntry: Locator;
  readonly buttonAssign: Locator;
  readonly buttonSubmit: Locator;

  constructor(page: Page) {
    this.page = page;
    this.contentFrame = page
      .frameLocator('frame[name="contentframe"]')
      .frameLocator('iframe[name="TabList"]');
    this.revSlider31Rs = page.locator("#rev_slider_3_1 > rs-slides");
    this.loginidfield = page.locator("#loginidField").or(page.locator("[name=\"loginid\"]")).or(page.getByAltText("Enter LoginID"));
    this.passwordfield = page.locator("#passwordField").or(page.locator("[name=\"uipassword\"]")).or(page.getByAltText("Enter password"));
    this.buttonLogin = page.getByRole("button", { name: "Login" }).or(page.locator("[name=\"submit\"]")).or(page.locator(`//input[@name='submit']`));
    const menu = page.frameLocator('frame[name="menuframe"]');
    this.linkSecurity = menu.getByRole("link", { name: "Security", exact: true });
    this.linkBank = menu.getByRole("link", { name: "Bank", exact: true });
    this.linkUser = menu.getByRole("link", { name: "User", exact: true });
    this.logoutLink = page
      .frameLocator('frame[name="topmenu"]')
      .getByRole("link", { name: "Logout", exact: true });
    this.img = this.contentFrame.getByRole("img");
    this.radio = this.contentFrame.getByRole("radio");
    this.textbox = this.contentFrame.getByRole("textbox");
    this.textbox2 = this.contentFrame.getByRole("textbox");
    this.textbox3 = this.contentFrame.getByRole("textbox");
    this.textbox4 = this.contentFrame.getByRole("textbox");
    this.textbox5 = this.contentFrame.getByRole("textbox");
    this.textbox6 = this.contentFrame.getByRole("textbox");
    this.textbox7 = this.contentFrame.getByRole("textbox");
    this.textbox8 = this.contentFrame.getByRole("textbox");
    this.textbox9 = this.contentFrame.getByRole("textbox");
    this.textbox10 = this.contentFrame.getByRole("textbox");
    this.comboboxCategory = this.contentFrame.locator("#CategoryName");
    this.textbox11 = this.contentFrame.getByRole("textbox");
    this.combobox = this.contentFrame.getByRole("combobox");
    this.combobox2 = this.contentFrame.getByRole("combobox");
    this.imgSearchBranch = this.contentFrame.getByRole("img", { name: "Search Branch" });
    this.textbox12 = this.contentFrame.getByRole("textbox");
    this.comboboxProfileName = this.contentFrame.locator("#profilenamesel");
    this.sexSelect = this.contentFrame.locator('select[name="sex"]');
    this.option = this.contentFrame.getByRole("option");
    this.loginIdInput = this.contentFrame.locator('input[name="loginid"]');
    this.firstNameInput = this.contentFrame.locator('input[name="firstname"]');
    this.lastNameInput = this.contentFrame.locator('input[name="lastname"]');
    this.employeeCodeInput = this.contentFrame.locator('input[name="employeecode"]');
    this.emailInput = this.contentFrame.locator('input[name="email"]');
    this.designationInput = this.contentFrame.locator('input[name="designation"]');
    this.departmentInput = this.contentFrame.locator('input[name="department"]');
    this.externalUserCodeInput = this.contentFrame.locator('input[name="externalusercode"]');
    this.branchCodeInput = this.contentFrame.locator('input[name="oucode"]');
    this.roleSelect = this.contentFrame.locator("#rolename");
    this.assignedRoleSelect = this.contentFrame.locator('select[name="selectedmultiComboList"]');
    this.pendingEntriesSelect = this.contentFrame.locator("#slt_country");
    this.searchFieldSelect = this.contentFrame.locator("#filtername");
    this.searchInput = this.contentFrame.locator("#filter");
    this.searchGoControl = this.contentFrame.locator('a[title="Go"] .curve-bg');
    this.passwordInput = this.contentFrame.locator('input[name="uipassword"]');
    this.confirmPasswordInput = this.contentFrame.locator('input[name="uiconfirmpassword"]');
    this.imgAddNewEntry = this.contentFrame.locator('img[src$="add-new.gif"]');
    this.buttonAssign = this.contentFrame.getByRole("button", { name: "Assign" });
    this.buttonSubmit = this.contentFrame.getByRole("button", { name: "Submit" });
  }

  async goto() {
    await this.page.goto("http://172.16.2.49:7005/DealProWeb/");
  }

  async login(username: string, password: string) {
    await this.loginidfield.fill(username);
    await this.passwordfield.fill(password);
    await this.buttonLogin.click();
  }

  async openSecurity() {
    await this.linkSecurity.click();
    await this.waitForMenuAnimation();
  }

  async openBank() {
    await this.linkBank.click();
    await this.waitForMenuAnimation();
  }

  async openUser() {
    await this.linkUser.click();
    await this.waitForMenuAnimation();
  }

  async clickAddNewEntry() {
    await this.imgAddNewEntry.click();
  }

  async fillTextboxAt(index: number, value: string) {
    this.validateIndex(index, "textbox");
    await this.textbox.nth(index).fill(value);
  }

  async selectRadioAt(index: number) {
    this.validateIndex(index, "radio button");
    await this.radio.nth(index).check();
  }

  async selectComboboxAt(index: number, label: string) {
    this.validateIndex(index, "combobox");
    await this.combobox.nth(index).selectOption({ label });
  }

  async selectCategory(label: string) {
    await this.comboboxCategory.selectOption({ label });
  }

  async selectProfileName(label: string) {
    await this.comboboxProfileName.selectOption({ label });
  }

  async selectRole(label: string) {
    await this.roleSelect.selectOption({ label });
  }

  async selectBranchCode(branchCode: string) {
    const popupPromise = this.page.waitForEvent("popup");
    await this.imgSearchBranch.click();
    const popup = await popupPromise;
    await popup.waitForLoadState("domcontentloaded");
    await popup.locator("#filtername").selectOption({ label: "Branch Code" });
    await popup.locator("#filter").fill(branchCode);
    await popup.getByRole("button", { name: "Go" }).click();
    await popup.getByRole("link", { name: branchCode, exact: true }).click();

    const selectedBranchCode = await this.branchCodeInput.inputValue();
    if (selectedBranchCode !== branchCode) {
      throw new Error(`Expected branch code ${branchCode}, but selected ${selectedBranchCode}.`);
    }
  }

  async assign() {
    await this.buttonAssign.click();
  }

  async submit() {
    await this.buttonSubmit.click();
  }

  async openPendingEntries() {
    await this.pendingEntriesSelect.selectOption({ label: "Pending Entries" });
    await this.contentFrame
      .getByText("Bank User :: Pending List")
      .waitFor({ state: "visible", timeout: 15000 });
  }

  async openAuthorizedEntries() {
    await this.pendingEntriesSelect.selectOption({ label: "Authorized Entries" });
    await this.contentFrame
      .getByText("Bank User :: Authorized List")
      .waitFor({ state: "visible", timeout: 15000 });
  }

  async searchPendingEntryByLoginId(loginId: string) {
    await this.searchEntryByLoginId(loginId);
  }

  async searchEntryByLoginId(loginId: string) {
    await this.searchFieldSelect.selectOption({ label: "Login ID" });
    await this.searchInput.fill(loginId);
    await this.searchGoControl.click();
  }

  async authorizePendingEntry(loginId: string) {
    const row = this.pendingLoginIdCell(loginId).locator("xpath=..");
    const dialogHandled = this.page
      .waitForEvent("dialog", { timeout: 10000 })
      .then(async (dialog) => {
        const type = dialog.type();
        const message = dialog.message();
        await dialog.accept();
        if (type !== "confirm" || !/authorize/i.test(message)) {
          throw new Error(`Unexpected authorization dialog: ${message}`);
        }
      });

    await Promise.all([
      row.getByRole("link", { name: "Authorize", exact: true }).click(),
      dialogHandled,
    ]);
  }

  async logout() {
    await this.logoutLink.click();
    await this.page.waitForFunction(
      () => !Array.from(window.frames).some((frame) => frame.name === "menuframe"),
      undefined,
      { timeout: 15000 },
    );
  }

  pendingLoginIdCell(loginId: string) {
    return this.loginIdCell(loginId);
  }

  loginIdCell(loginId: string) {
    return this.contentFrame.getByRole("cell", { name: loginId, exact: true });
  }

  private validateIndex(index: number, control: string) {
    if (!Number.isInteger(index) || index < 0) {
      throw new RangeError(`${control} index must be a non-negative integer`);
    }
  }

  private async waitForMenuAnimation() {
    const menu = this.page.frame({ name: 'menuframe' });
    if (!menu) {
      throw new Error('The application menu frame was not found.');
    }

    await menu.waitForFunction(
      () => !(window as Window & { qmwait?: boolean }).qmwait,
      undefined,
      { timeout: 10000 },
    );
  }
}
  