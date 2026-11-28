import { type Locator, type Page } from 'playwright';
import { pauseForPageVisibility } from './pageVisibility';

export class Loginpage {
  readonly page: Page;
  readonly revSlider31Rs: Locator;
  readonly loginidfield: Locator;
  readonly passwordfield: Locator;
  readonly buttonLogin: Locator;

  constructor(page: Page) {
    this.page = page;
    this.revSlider31Rs = page.locator("#rev_slider_3_1 > rs-slides");
    this.loginidfield = page.locator("#loginidField").or(page.locator("[name=\"loginid\"]")).or(page.getByAltText("Enter LoginID"));
    this.passwordfield = page.locator("#passwordField").or(page.locator("[name=\"uipassword\"]")).or(page.getByAltText("Enter password"));
    this.buttonLogin = page.getByRole("button", { name: "Login" }).or(page.locator("[name=\"submit\"]")).or(page.locator(`//input[@name='submit']`));
  }

  async goto() {
    await this.page.goto("http://172.16.2.49:7005/DealProWeb/");
    await pauseForPageVisibility(this.page);
  }

  async login(username: string, password: string) {
    await this.loginidfield.fill(username);
    await this.passwordfield.fill(password);
    await this.buttonLogin.click();
    await pauseForPageVisibility(this.page);
  }

}
