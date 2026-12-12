import { Dialog, expect, Frame, FrameLocator, Locator, Page, Request } from 'playwright/test';
import { ClearanceRow, IndentRow, UserRow } from '../utils/IndenttestData';

/** Thrown when an action that should open a popup window did not open one. */
export class PopupNotOpenedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PopupNotOpenedError';
  }
}

/** Thrown when a searched record is not in the list (e.g. already authorized): callers may skip it. */
export class RecordNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecordNotFoundError';
  }
}

/** Thrown when Authorize was clicked but the record stayed in Pending Entries (the app said "success" and did nothing). */
export class AuthorizeNotAppliedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthorizeNotAppliedError';
  }
}

/** A page / frame that reloaded under a locator call ("Execution context was destroyed ...") : worth another look. */
const isNavigationError = (error: unknown): boolean =>
  /execution context was destroyed|most likely because of a navigation|frame was detached|frame got detached|navigat(ed|ion) (away|interrupted)/i
    .test(String(error));

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** Remark typed whenever the app asks for a reason (Reject, Mark as Delayed / Cancelled ...). */
export const TEST_REMARK = 'Automated test remark';

/** System-generated Consignment Ref No, e.g. 000000000000000000000ABC. */
export const CONSIGNMENT_REF = /\b\d{12,}[A-Z]{3}\b/;

/**
 * DealPro is a frameset app:
 *   menuframe | contentframe > TabList > indentdetails
 *   topmenu (logout) | switchMod (show/hide panel)
 * Selectors use [name=...] without the tag because the app mixes <frame>/<iframe>.
 */
export class DealProBase {
  constructor(protected readonly page: Page) {}

  get menu(): FrameLocator { return this.page.frameLocator('[name="menuframe"]'); }
  get content(): FrameLocator { return this.page.frameLocator('[name="contentframe"]'); }
  get tabList(): FrameLocator { return this.content.frameLocator('[name="TabList"]'); }
  get indentDetails(): FrameLocator { return this.tabList.frameLocator('[name="indentdetails"]'); }
  get switchMod(): FrameLocator { return this.page.frameLocator('[name="switchMod"]'); }
  get topMenu(): FrameLocator { return this.page.frameLocator('[name="topmenu"]'); }

  /**
   * Finds the frame (any nesting level) in which `probe(frame)` matches something.
   * DealPro nests frames differently from screen to screen, so a hard-coded
   * frame chain can silently point at the wrong document. Polls with toPass() and,
   * on failure, reports every frame it looked at.
   */
  async findFrame(probe: (frame: Frame) => Locator, what: string, timeout = 30_000): Promise<Frame> {
    let found: Frame | undefined;
    await expect(async () => {
      for (const frame of this.page.frames()) {
        if (frame.isDetached()) continue;
        if ((await probe(frame).count().catch(() => 0)) > 0) {
          found = frame;
          return;
        }
      }
      const frames = this.page.frames().map(f => f.name() || f.url()).join(' | ');
      throw new Error(`${what} not found in any frame. Frames: ${frames}`);
    }, `Waiting for ${what}`).toPass({ timeout, intervals: [250, 500, 1_000] });
    return found as Frame;
  }

  /** Same as findFrame, but returns the matching locator. */
  async inFrames(build: (frame: Frame) => Locator, what: string, timeout?: number): Promise<Locator> {
    return build(await this.findFrame(build, what, timeout));
  }

  /**
   * Click and wait until the requests the click started have finished. A confirm popup ("Are you sure ...?")
   * appears BEFORE the request is sent, so seeing the popup does not mean the action is done.
   * Popups are accepted (OK). With expectSuccess it allows longer for a success popup to show up, e.g.
   * "Authorized Record Sucessfully"; if none appears it simply carries on.
   * Returns a log of what happened. It does not depend on the window staying open, and it does NOT prove
   * success: the caller has to check the list afterwards.
   */
  async clickAndWaitForServer(control: Locator, what: string, expectSuccess = false, doneAfter?: RegExp): Promise<string> {
    let succeeded = false;
    let successAt = 0;
    const context = this.page.context();
    const start = Date.now();
    let last = start;
    let sent = 0;
    const pending = new Set<Request>();
    const log: string[] = [];
    const note = (message: string): void => {
      last = Date.now();
      log.push(`+${last - start}ms ${message}`);
    };
    // DealPro polls inwardremittance.do?method=showBranchAuth about once a second, forever. Counting it as
    // activity meant the "nothing more is happening" check never fired and every click waited the full 60s
    // when no success popup came. It is background noise: ignore it.
    const isNoise = (r: Request): boolean => /method=showBranchAuth/i.test(r.url());
    const onRequest = (r: Request): void => {
      if (!['document', 'xhr', 'fetch'].includes(r.resourceType()) || isNoise(r)) return;
      sent++;
      pending.add(r);
      note(`${r.method()} ${r.url()}`);
    };
    // doneAfter (optional): the action is over once a request with this URL has finished, whatever else the page
    // keeps requesting in the background (used where the "quiet period" never comes and the wait ran to 60s).
    let doneAt = 0;
    const onFinished = (r: Request): void => {
      if (pending.delete(r)) note(`finished ${r.url()}`);
      if (doneAfter && !doneAt && doneAfter.test(r.url())) doneAt = Date.now();
    };
    const onFailed = (r: Request): void => {
      if (pending.delete(r)) note(`FAILED (${r.failure()?.errorText}) ${r.url()}`);
    };
    const onDialog = (d: Dialog): void => {
      // The confirm question ("Are you sure you want to authorize it?") is not the success message.
      if (d.type() === 'alert' && /success|authori[sz]ed/i.test(d.message()) &&
        !/not |un-?success|fail|error/i.test(d.message())) {
        succeeded = true;
        successAt ||= Date.now();
      }
      note(`popup message: ${d.message()}`);
    };
    const onClose = (): void => note('the DealPro window CLOSED');
    const onPage = (): void => note('a new window opened');
    context.on('request', onRequest);
    context.on('requestfinished', onFinished);
    context.on('requestfailed', onFailed);
    context.on('page', onPage);
    this.page.on('dialog', onDialog);
    this.page.on('close', onClose);
    try {
      await control.click().catch(error => note(`click error: ${String(error).split('\n')[0]}`));
      while (Date.now() - start < 60_000) {
        await new Promise(resolve => setTimeout(resolve, 500)); // not tied to the page, which may close
        if (await this.clickOkButton()) note('clicked an OK button on the screen');
        const idle = Date.now() - last;
        if (this.page.isClosed() && idle > 5_000) break;
        if (doneAt && Date.now() - doneAt > 2_000) break;
        // The success message is the end of the action: do not wait for background requests any longer.
        if (succeeded && Date.now() - successAt > 3_000) break;
        // Success popup seen: move on soon. Not seen: allow a while for it, then move on anyway.
        const enough = succeeded ? 3_000 : expectSuccess ? 15_000 : 5_000;
        if (pending.size === 0 && idle > enough) break;
      }
    } finally {
      context.off('request', onRequest);
      context.off('requestfinished', onFinished);
      context.off('requestfailed', onFailed);
      context.off('page', onPage);
      this.page.off('dialog', onDialog);
      this.page.off('close', onClose);
    }
    if (expectSuccess && !succeeded) note('NO success popup was seen');
    const report = log.join('; ') || 'no request, popup or window change was seen';
    console.log(`${what}: ${report}`);
    return report;
  }

  /** Some messages are drawn by the page itself (not a browser popup): click their OK button. */
  private async clickOkButton(): Promise<boolean> {
    for (const openPage of this.page.context().pages()) {
      for (const frame of openPage.frames()) {
        const ok = frame.getByRole('button', { name: /^\s*(ok|okay)\s*$/i }).filter({ visible: true }).first();
        if ((await ok.count().catch(() => 0)) === 0) continue;
        if (await ok.click({ timeout: 2_000 }).then(() => true, () => false)) return true;
      }
    }
    return false;
  }

  /**
   * Some actions (Reject, Mark as Delayed / Cancelled ...) ask for a remark, in a popup window or in a box on the
   * page. Wait briefly for one, fill it and confirm. Returns true when a remark was entered.
   */
  async answerRemarksPrompt(timeout = 6_000): Promise<boolean> {
    const typed = 'input:is(:not([type]), [type="text"])';
    const namedBox = (frame: Frame): Locator => frame.locator(
      ['remark', 'reason', 'comment', 'narration'].flatMap(key => [
        `textarea[name*="${key}" i]`, `textarea[id*="${key}" i]`, `textarea[alt*="${key}" i]`,
        `${typed}[name*="${key}" i]`, `${typed}[id*="${key}" i]`, `${typed}[alt*="${key}" i]`,
      ]).join(', '),
    ).filter({ visible: true }).first();
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      for (const openPage of this.page.context().pages()) {
        if (openPage.isClosed()) continue;
        const isPopup = openPage !== this.page;
        for (const frame of openPage.frames()) {
          if (frame.isDetached()) continue;
          let box = namedBox(frame);
          if (!(await box.isVisible().catch(() => false))) {
            // Popup window, or an in-page "Reject Reason" layer whose textarea has no name / id: take the
            // visible textarea, but only on a popup or when the frame itself shows a Reason / Remark label.
            const anyBox = frame.locator('textarea:visible').first();
            const labelled = isPopup || /reject\s*reason|\breason\b|\bremarks?\b/i
              .test(await frame.locator('body').innerText({ timeout: 1_000 }).catch(() => ''));
            if (labelled && (await anyBox.isVisible().catch(() => false))) box = anyBox;
          }
          if (!(await box.isVisible().catch(() => false))) continue;
          if ((await box.inputValue().catch(() => 'x')).trim()) continue; // already has text
          if (!(await box.fill(TEST_REMARK, { timeout: 3_000 }).then(() => true, () => false))) continue;
          const confirm = frame.getByRole('button', { name: /^\s*(submit|ok|okay|save|confirm|done|reject)\s*$/i })
            .filter({ visible: true }).first();
          await confirm.click({ timeout: 3_000 }).catch(() => undefined);
          return true;
        }
      }
      await sleep(400);
    }
    return false;
  }

  /** Fill an empty remarks box that sits in the record's own row (typed before the Reject / Accept link is used). */
  private async fillRowRemarks(row: Locator): Promise<void> {
    const box = row.locator(
      'textarea[name*="remark" i], textarea[id*="remark" i], ' +
      'input[name*="remark" i]:not([type="hidden"]), input[id*="remark" i]:not([type="hidden"])',
    ).filter({ visible: true }).first();
    if (!(await box.isVisible().catch(() => false))) return;
    if ((await box.inputValue().catch(() => 'x')).trim()) return;
    await box.fill(TEST_REMARK, { timeout: 3_000 }).catch(() => undefined);
  }

  /**
   * clickAndWaitForServer for actions that may ask for a remark. A window that opens and is still open after
   * the action means the app wants more than a remark: the error shows what that window says.
   */
  async clickAndAnswerRemarks(control: Locator, what: string, expectSuccess = false, row?: Locator, doneAfter?: RegExp): Promise<string> {
    if (row) await this.fillRowRemarks(row);
    const pagesBefore = new Set(this.page.context().pages());
    const work = this.clickAndWaitForServer(control, what, expectSuccess, doneAfter);
    const answered = await this.answerRemarksPrompt().catch(() => false);
    const report = await work;
    for (const openPage of this.page.context().pages()) {
      if (pagesBefore.has(openPage) || openPage.isClosed()) continue;
      const text = (await openPage.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
      throw new Error(`${what} opened a window that is still open and needs input. Window text: ${text}`);
    }
    return answered ? `${report}; a remark was entered` : report;
  }

  /** Run an action that opens a popup window and return that popup. */
  async openPopup(trigger: () => Promise<unknown>, label = 'the action', timeout = 20_000): Promise<Page> {
    const popupPromise = this.page.context().waitForEvent('page', { timeout });
    const [triggerResult, popupResult] = await Promise.allSettled([trigger(), popupPromise]);

    if (popupResult.status === 'fulfilled') {
      const popup = popupResult.value;
      await popup.waitForLoadState('domcontentloaded', { timeout: 30_000 });
      await popup.locator('body').waitFor({ state: 'visible', timeout: 15_000 });
      return popup;
    }

    if (triggerResult.status === 'rejected') throw triggerResult.reason;
    throw new PopupNotOpenedError(
      `No popup window opened within ${timeout / 1000}s after ${label} (page: ${this.page.url()}).`,
    );
  }

  /**
   * Generic lookup popup (supplier, location, customer, bank branch, consignment ...).
   *  1. optional `filter` + Go
   *  2. click the link whose text is `value` (exact match first, then partial)
   *  3. if it is not listed and the popup has a #filter box, search again using `value` itself
   *     (the filter text in the data file is not always something the popup can match on)
   * If `value` is empty the first link is used. Returns the text of the chosen link.
   * On failure the error lists the links the popup really showed.
   */
  async lookup(
    trigger: () => Promise<unknown>,
    value: string,
    filter?: string,
    searchFields?: { filterName: string; fallbackFilterName?: string },
    popupTimeout = 20_000,
  ): Promise<string> {
    const popup = await this.openPopup(trigger, `the lookup for "${value}"`, popupTimeout);

    const search = async (text: string, filterName?: string): Promise<void> => {
      if (filterName) await popup.locator('#filtername').selectOption({ label: filterName });
      await popup.locator('#filter').fill(text);
      await popup.getByRole('button', { name: 'Go' }).click();
    };
    const isVisible = (l: Locator, timeout: number): Promise<boolean> =>
      l.waitFor({ state: 'visible', timeout }).then(() => true, () => false);
    const findLink = async (): Promise<Locator | undefined> => {
      if (!value) {
        const first = popup.locator('a').first();
        return (await isVisible(first, 10_000)) ? first : undefined;
      }
      const exact = popup.getByRole('link', { name: value, exact: true }).first();
      if (await isVisible(exact, 6_000)) return exact;
      const partial = popup.getByRole('link', { name: value }).first();
      return (await isVisible(partial, 2_000)) ? partial : undefined;
    };

    if (filter) await search(filter, searchFields?.filterName);
    let link = await findLink();

    if (!link && value && value !== filter && (await popup.locator('#filter').count()) > 0) {
      await search(value, searchFields?.fallbackFilterName ?? searchFields?.filterName);
      link = await findLink();
    }

    if (!link) {
      const shown = (await popup.locator('a').allInnerTexts().catch(() => []))
        .map(t => t.trim()).filter(Boolean).slice(0, 30);
      throw new Error(
        `Lookup could not find "${value}" (filter "${filter ?? ''}"). ` +
        `Popup ${popup.url()} showed links: ${shown.join(', ') || '(none)'}`,
      );
    }

    const selectedValue = (await link.innerText()).trim();
    if (!selectedValue) throw new Error('Lookup popup returned a link with no visible value.');
    const closed = popup.waitForEvent('close', { timeout: 10_000 }).catch(() => undefined);
    await link.click().catch(e => { if (!/closed/i.test(String(e))) throw e; });
    await closed;
    return selectedValue;
  }

  /** Pick a day on the app's inline calendar (tcal). */
  dayCell(scope: Page | Frame | FrameLocator, day: number): Locator {
    const cells = scope.getByRole('cell', { name: String(day), exact: true });
    // Days 25-31 can also appear as previous-month overflow at the start of the grid.
    return day > 15 ? cells.last() : cells.first();
  }

  /** Step the open inline calendar (tcal) forward / back until it shows the month of `target`. */
  async moveCalendarToMonth(scope: Frame, target: Date): Promise<void> {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const calendar = (await scope.locator('#tcal').count()) > 0 ? scope.locator('#tcal').first() : scope.locator('body');
    const shown = async (): Promise<{ year: number; month: number } | undefined> => {
      const text = (await calendar.innerText({ timeout: 3_000 }).catch(() => '')).replace(/\s+/g, ' ');
      const match = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\W{0,3}(\d{4})\b/i);
      return match ? { month: months.indexOf(match[1].toLowerCase()), year: Number(match[2]) } : undefined;
    };
    for (let step = 0; step < 24; step++) {
      const current = await shown();
      if (!current) return; // header not readable: leave the calendar as it is
      const diff = (target.getFullYear() - current.year) * 12 + (target.getMonth() - current.month);
      if (diff === 0) return;
      const kind = diff > 0 ? 'Next' : 'Prev';
      const control = calendar.locator(
        `#tcal${kind}Month, [id*="${kind}Month" i], [class*="${kind}Month" i], ` +
        `[title*="${diff > 0 ? 'next' : 'prev'}" i][title*="month" i], [alt*="${diff > 0 ? 'next' : 'prev'}" i][alt*="month" i]`,
      ).first();
      if (!(await control.isVisible().catch(() => false))) {
        const html = (await calendar.evaluate(el => el.outerHTML).catch(() => '')).slice(0, 600);
        throw new Error(`The calendar shows ${months[current.month]} ${current.year} and has no ${kind} Month control. Calendar HTML: ${html}`);
      }
      await control.click();
    }
  }

  /** The grid's "Page [n] Of m" selector: the visible select whose options are all numbers (undefined when none). */
  async pageSelectOf(frame: Frame): Promise<Locator | undefined> {
    const selects = frame.locator('select:visible');
    const count = await selects.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const select = selects.nth(i);
      const options = await select.locator('option').allInnerTexts().catch(() => [] as string[]);
      if (options.length > 0 && options.every(text => /^\s*\d+\s*$/.test(text))) return select;
    }
    return undefined;
  }

  /** Select page 1 when the grid sits on another page. True when it had to change page. */
  async resetToFirstPage(frame: Frame): Promise<boolean> {
    const select = await this.pageSelectOf(frame);
    if (!select) return false;
    const first = ((await select.locator('option').first().innerText().catch(() => '1')) || '1').trim();
    const current = (await select.locator('option:checked').innerText().catch(() => first)).trim();
    if (current === first) return false;
    await select.selectOption({ index: 0 }).catch(() => undefined);
    return true;
  }

  /** Walk the grid's pages (every tab / list that pages) until a row containing `ref` shows. True when found. */
  protected async findRowOnOtherPages(scope: Frame | FrameLocator, ref: string): Promise<boolean> {
    if (!('isDetached' in scope) || scope.isDetached()) return false;
    const select = await this.pageSelectOf(scope);
    if (!select) return false;
    const pages = await select.locator('option').count().catch(() => 0);
    for (let index = 0; index < pages; index++) {
      if (scope.isDetached()) return false;
      await select.selectOption({ index }).catch(() => undefined);
      await this.page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
      if (await this.rowFor(scope, ref).isVisible().catch(() => false)) return true;
      if (await this.rowAppears(scope, ref, 2_000, false).catch(() => false)) return true;
      if (!(await this.pageSelectOf(scope))) return false; // the grid was redrawn without a pager
    }
    return false;
  }

  async pickDate(openIcon: Locator, scope: Page | Frame | FrameLocator, day: number): Promise<void> {
    await openIcon.click();
    await this.dayCell(scope, day).click();
  }

  /**
   * The innermost table row that contains `text`. DealPro nests tables inside tables, so
   * getByRole('row').filter({ hasText }).first() returns the OUTER row that wraps the whole grid
   * (all checkboxes, all Authorize links). A leaf row (no nested <tr>) is the real record row.
   */
  rowFor(scope: Frame | FrameLocator, text: string): Locator {
    return scope.locator('tr:not(:has(tr))').filter({ hasText: text }).first();
  }

  /**
   * After a search: true when a grid row containing `ref` shows up, false when the grid says
   * "No Records Found" / "No data found" (checked twice to avoid mistaking a stale grid for the result).
   */
  async rowAppears(scope: Frame | FrameLocator, ref: string, timeout = 30_000, scanPages = true): Promise<boolean> {
    const row = this.rowFor(scope, ref);
    const empty = scope.getByText(/No Records? Found|No data found/i).first();
    const deadline = Date.now() + timeout;
    let emptySince = 0;
    while (Date.now() < deadline) {
      // A detached frame can never show the row: report that, not "record not found".
      if ('isDetached' in scope && scope.isDetached()) {
        throw new Error('Frame has been detached while waiting for the search result.');
      }
      if (await row.isVisible().catch(() => false)) return true;
      if (await empty.isVisible().catch(() => false)) {
        emptySince ||= Date.now();
        if (Date.now() - emptySince > 2_000) return scanPages ? this.findRowOnOtherPages(scope, ref) : false;
      } else {
        emptySince = 0;
      }
      await this.page.waitForTimeout(300);
    }
    return scanPages ? this.findRowOnOtherPages(scope, ref) : false;
  }

  /**
   * DealPro can replace a frame while a search is running, which leaves the Frame we hold dead
   * ("Frame has been detached"). When that happens, return the frame that already lists the record,
   * or else run the whole search again on the new frame. Only safe for read-only actions (searches).
   */
  protected async retryOnDetachedFrame(ref: string, search: () => Promise<Frame>, maxTries = 3): Promise<Frame> {
    for (let tryNo = 1; ; tryNo++) {
      try {
        return await search();
      } catch (error) {
        const stale = /Frame (has been|was) detached|Execution context was destroyed/i.test(String(error));
        if (!stale || tryNo >= maxTries) throw error;
        console.log(`The frame was reloaded while searching "${ref}" (try ${tryNo} of ${maxTries}).`);
        await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
        // The click may have worked and only replaced the frame: use the new one if the row is there.
        const listed = await this.findFrame(
          f => this.rowFor(f, ref).filter({ visible: true }),
          `the row for "${ref}"`,
          5_000,
        ).catch(() => undefined);
        if (listed) return listed;
      }
    }
  }

  /**
   * Search the "<field> Ref No/Number" filter of the current screen (Indents In Process, Custom
   * Clearance, Indents Accepted, Destination Authorization, SCF ...) and wait for the row.
   * - The frame holding the filter is found dynamically and waited for (the screen may still be loading).
   * - Filters start collapsed behind "Click here to show filters [ + ]" (text is NOT exact).
   * - The box is often read-only and filled through a magnifier popup ("Search Consignmentfilter"),
   *   so: type when the box is editable, otherwise use the search link.
   */
  async searchInTab(ref: string, field: 'Indent' | 'Consignment' = 'Indent', quick = false): Promise<Frame> {
    return this.retryOnDetachedFrame(ref, () => this.searchInTabOnce(ref, field, quick));
  }

  private async searchInTabOnce(ref: string, field: 'Indent' | 'Consignment', quick = false): Promise<Frame> {
    const f = field.toLowerCase();
    const label = `${field} Ref No`;
    const filterLabelRegex = new RegExp(
      `^\\s*${field}\\s*Ref(?:erence)?\\s*(?:No|Number)\\.?\\s*:?\\s*$`,
      'i',
    );
    const toggle = (frame: Frame): Locator => frame
      .getByRole('link', { name: /Click here to show filters|Search\s*filters\s*\[\s*\+\s*\]/i })
      .or(frame.getByRole('button', { name: /Click here to show filters|Search\s*filters\s*\[\s*\+\s*\]/i }))
      .or(frame.getByText(/Click here to show filters|Search\s*filters\s*\[\s*\+\s*\]/i))
      .filter({ visible: true })
      .first();
    const filterLabel = (frame: Frame): Locator =>
      frame.getByText(filterLabelRegex).filter({ visible: true }).first();
    const textInput = 'input:is(:not([type]), [type="text"], [type="search"], [type="number"], [type="email"], [type="tel"], [type="url"], [type="password"])';
    const input = (frame: Frame): Locator => frame
      .locator(
        `${textInput}[name*="${f}ref" i]:visible, ${textInput}[id*="${f}ref" i]:visible, ` +
        `${textInput}[name*="${f} ref" i]:visible, ${textInput}[id*="${f} ref" i]:visible, ` +
        `${textInput}[title*="${f} ref" i]:visible, ${textInput}[placeholder*="${f} ref" i]:visible, ` +
        `${textInput}[aria-label*="${f} ref" i]:visible`,
      )
      .or(frame.getByRole('textbox', { name: new RegExp(`${field}\\s*Ref`, 'i') }))
      .or(frame.getByRole('cell', { name: filterLabelRegex })
        .locator('xpath=following-sibling::td[1]//input[not(@type) or @type="text" or @type="search" or @type="number" or @type="email" or @type="tel" or @type="url" or @type="password"]')
        .filter({ visible: true }))
      .or(filterLabel(frame)
        .locator('xpath=ancestor-or-self::td[1]/following-sibling::td[1]//input[not(@type) or @type="text" or @type="search" or @type="number" or @type="email" or @type="tel" or @type="url" or @type="password"]')
        .filter({ visible: true }))
      .or(filterLabel(frame)
        .locator('xpath=following::input[not(@type) or @type="text" or @type="search" or @type="number" or @type="email" or @type="tel" or @type="url" or @type="password"][1]')
        .filter({ visible: true }))
      .filter({ visible: true })
      .first();
    const linkName = field === 'Indent'
      ? /Search\s*Indent\s*Ref/i
      : /Search\s*Consignment/i;
    const link = (frame: Frame): Locator =>
      frame.getByRole('link', { name: linkName })
        .or(filterLabel(frame).locator('xpath=ancestor::tr[1]').getByRole('link', { name: linkName }))
        .filter({ visible: true })
        .first();

    // The screen can re-render right after the list type / filter panel changes (collapsing the panel
    // again, leaving a stale frame). Wait for it to settle, then re-find the frame, re-open the panel and
    // retry, instead of failing on the first miss.
    await this.page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined);
    const maxTries = 4;
    let frame!: Frame;
    let filled = false;
    for (let tryNo = 1; tryNo <= maxTries && !filled; tryNo++) {
      frame = await this.findFrame(
        fr => input(fr).or(link(fr)).or(toggle(fr)),
        `the ${label} filter, its search link or the "show filters" toggle`,
      );
      // The list remembers the page it was left on ("Page 2 Of 2"). A filtered search then asks for page 2 of a
      // one-page result and the grid says "No Records Found" although the record exists: start from page 1.
      if (await this.resetToFirstPage(frame)) {
        await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
        continue;
      }
      if (await toggle(frame).isVisible().catch(() => false)) {
        await toggle(frame).click();
        await input(frame).or(link(frame)).filter({ visible: true }).first()
          .waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
        await this.page.waitForTimeout(500); // let any re-render triggered by expanding settle
      }
      const box = input(frame);
      const usable = (await box.isVisible().catch(() => false)) && (await box.isEditable().catch(() => false));
      if (usable) {
        try {
          await box.fill(ref, { timeout: 5_000 });
          filled = true;
        } catch (error) {
          if (tryNo === maxTries) throw error;
          await this.page.waitForTimeout(1_000);
        }
        continue;
      }
      // No editable box: a search link (read-only field) or an already-listed record needs no filter.
      if (await link(frame).isVisible().catch(() => false)) break;
      if (await this.rowFor(frame, ref).isVisible().catch(() => false)) break;
      await this.page.waitForTimeout(1_000); // panel collapsed again / still loading: try again
    }
    if (!filled) {
      if (await link(frame).isVisible().catch(() => false)) {
        await this.lookup(() => link(frame).click(), ref, ref);
      } else if (await this.rowFor(frame, ref).isVisible().catch(() => false)) {
        return frame; // no usable filter on this screen, but the record is already listed on this page
      } else {
        const text = (await frame.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400);
        throw new Error(`No usable ${label} filter or search link on this screen (not every tab has one). Screen text: ${text}`);
      }
    }

    // Wait for the record: it may still be on its way (just authorized / list refreshing), so fetch again a
    // couple of times before treating it as missing.
    const fetchData = (): Locator => frame.getByRole('button', { name: /^(Fetch Data|Search)$/i }).first();
    await fetchData().click();
    // quick: a tab that is only a guess (or a record expected to be gone) gets one short look, not ~100s of retries.
    let found = await this.rowAppears(frame, ref, quick ? 8_000 : 30_000);
    for (let retry = 1; retry <= (quick ? 0 : 2) && !found; retry++) {
      await this.page.waitForTimeout(4_000);
      const box = input(frame);
      if ((await box.isVisible().catch(() => false)) && (await box.isEditable().catch(() => false))) {
        if ((await box.inputValue().catch(() => '')) !== ref) await box.fill(ref, { timeout: 5_000 }).catch(() => undefined);
      }
      await fetchData().click().catch(() => undefined);
      found = await this.rowAppears(frame, ref);
    }
    if (!found && (await this.resetToFirstPage(frame))) {
      // The grid was left on a page that the filtered result does not have: ask again from page 1.
      await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
      await fetchData().click().catch(() => undefined);
      found = await this.rowAppears(frame, ref, 10_000);
    }
    if (!found) {
      throw new RecordNotFoundError(`No row found for ${label} "${ref}" (grid shows No Records Found).`);
    }
    return frame;
  }

  /** Every tab is searched by Indent Ref No (e.g. 000000IND00001). */
  async searchIndentInTab(ref: string): Promise<void> {
    await this.searchInTab(ref, 'Indent');
  }

  /**
   * Open a menu path such as ('Indent Management', 'Treasury Indent').
   * The parent entries are toggles: clicking an already-expanded parent collapses it and hides
   * the child. So a parent is only clicked when the next entry is not already visible.
   */
  async openMenu(...path: string[]): Promise<void> {
    for (const [index, item] of path.entries()) {
      const isLast = index === path.length - 1;
      if (!isLast) {
        const next = this.menu.getByRole('link', { name: path[index + 1], exact: true }).first();
        if (await next.isVisible().catch(() => false)) continue;
      }
      await this.menu.getByRole('link', { name: item }).first().click();
    }
  }
}

/* ------------------------------------------------------------------ */

export class LoginPage extends DealProBase {
  async login(user: UserRow): Promise<Page> {
    const relogin = this.page.getByRole('link', { name: 'Re-login' });
    if (await relogin.isVisible().catch(() => false)) await relogin.click();

    const loginId = this.page.locator('#loginidField')
      .or(this.page.locator('[name="loginid"]'))
      .or(this.page.getByAltText('Enter LoginID'));
    const password = this.page.locator('#passwordField')
      .or(this.page.locator('[name="uipassword"]'))
      .or(this.page.getByAltText('Enter password'));
    const loginButton = this.page.getByRole('button', { name: 'Login' })
      .or(this.page.locator('[name="submit"]'));

    await loginId.waitFor({ state: 'visible', timeout: 30_000 });
    await loginId.fill(user.loginId);
    await password.fill(user.password);

    const appPagePromise = this.page.context().waitForEvent('page', { timeout: 15_000 }).catch(error => {
      if (error instanceof Error && error.name === 'TimeoutError') return null;
      throw error;
    });
    await loginButton.click();
    await this.page.waitForLoadState('domcontentloaded');

    const appPage = (await appPagePromise) ?? this.page;
    await appPage.waitForLoadState('domcontentloaded');
    const app = new DealProBase(appPage);
    const indentMenu = app.menu.getByRole('link', { name: 'Indent Management' })
      .or(app.menu.locator('a').filter({ hasText: 'Indent Management' }).first());
    await expect(indentMenu, `Login for ${user.role} failed or menu frame did not load at ${this.page.url()}`)
      .toBeVisible({ timeout: 30_000 });
    return appPage;
  }

  async logout(baseUrl: string): Promise<void> {
    const relogin = this.page.getByRole('link', { name: 'Re-login' });
    await this.page.waitForLoadState('networkidle').catch(() => undefined); // let the last action finish

    await this.topMenu.getByRole('link', { name: 'Logout' }).click({ timeout: 5_000 }).catch(() => undefined);
    const loggedOut = await relogin.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false);

    if (!loggedOut) {
      // The Logout click did not end the session (page still busy / frame reloading): log out directly.
      await this.page.goto(new URL('jsp/Logout.jsp', baseUrl).toString());
    }
    await expect(relogin, 'Logout did not return to the login page.').toBeVisible({ timeout: 15_000 });
  }
}

/* ------------------------------------------------------------------ */

export class IndentPage extends DealProBase {
  /**
   * Indents whose Mark as Delayed Value Date had to be moved past today (the app refused today as a past date).
   * Static: the page object is recreated for every login, the indent's history must outlive it.
   */
  private static readonly shiftedValueDates = new Set<string>();

  valueDateWasShifted(indentRef: string): boolean {
    return IndentPage.shiftedValueDates.has(indentRef);
  }

  async openTreasuryIndent(): Promise<void> {
    await this.openMenu('Indent Management', 'Treasury Indent');
  }

  async openUploadIndents(): Promise<void> {
    await this.openTreasuryIndent();
    await this.content.getByRole('link', { name: 'Indent', exact: true }).click();
    await this.tabList.getByRole('cell', { name: 'Upload Indents', exact: true }).getByRole('img').click();
  }

  async openPendingEntries(): Promise<void> {
    await this.openEntryList('Pending Entries');
  }

  /** Switch the Indent list type: Pending Entries / Authorized Entries / Rejected Entries. */
  async openEntryList(label: 'Pending Entries' | 'Authorized Entries' | 'Rejected Entries'): Promise<void> {
    const listType = this.tabList.locator('#slt_country');
    // Some screens take well over the default 5s to load.
    await expect(listType, `The list selector for "${label}" was not visible.`).toBeVisible({ timeout: 30_000 });
    const currentLabel = (await listType.locator('option:checked').innerText()).trim();
    if (currentLabel !== label) {
      await listType.selectOption({ label });
      await expect(listType.locator('option:checked')).toHaveText(label);
    }
  }

  /** Frame that holds the Upload Indents form (its nesting level differs from TabList). */
  private formFrame(): Promise<Frame> {
    return this.findFrame(
      f => f.locator('#selectedCurrency, #indentToSelect, #consignmentTypeName').first(),
      'the Upload Indents form (#consignmentTypeName / #indentToSelect / #selectedCurrency)',
    );
  }

  private async stagedIndentRefs(): Promise<string[]> {
    const refs = new Set<string>();
    for (const frame of this.page.frames()) {
      if (frame.isDetached()) continue;
      const body = frame.locator('body');
      if (await body.count() === 0) continue;
      const text = await body.evaluate(element => element.textContent ?? '');
      for (const ref of text.match(/\b\d{6}IND\d+\b/gi) ?? []) refs.add(ref);
    }
    return [...refs];
  }

  private selectOptionLocator(select: Locator, option: { label: string } | { value: string }): Locator {
    return 'label' in option
      ? select.locator('option').filter({
        hasText: new RegExp(`^\\s*${option.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`),
      })
      : select.locator(`option[value="${option.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`);
  }

  private async waitForSelectOption(select: Locator, option: { label: string } | { value: string }): Promise<void> {
    const expected = this.selectOptionLocator(select, option);
    await expect(expected.first(), `Option ${JSON.stringify(option)} did not load`).toBeAttached({
      timeout: 30_000,
    });
  }

  /**
   * Fills the indent form for one data row and clicks Add Indent.
   *  - consignmentType: option label or value ("New Consignment" or "2"); blank = leave default
   *  - consignmentRef filled  -> pick an EXISTING consignment through the search popup
   *  - consignmentRef blank   -> NEW consignment: supplier + date + location
   * Returns the generated Indent Ref No from the staged indent table.
   */
  async addIndent(row: IndentRow, day: number): Promise<string> {
    let form = await this.formFrame();

    if (row.consignmentType) {
      await form.locator('#consignmentTypeName').selectOption(row.consignmentType);
    }

    if (row.consignmentRef) {
      await this.lookup(() => form.locator('#consigmnetSearch').click(), row.consignmentRef);
    } else {
      await this.lookup(() => form.getByRole('link', { name: 'Search Supplier' }).click(), row.supplierCode);
      await this.pickDate(form.getByRole('img', { name: 'Click Here to Pick up the date' }), form, day);
      await this.lookup(() => form.getByRole('link', { name: 'Search Location' }).click(), row.locationName);
    }

    if (row.indentTo === 'Vault') {
      await form.locator('#indentToSelect').selectOption('2');
    } else {
      await this.lookup(
        () => form.getByRole('link', { name: 'Search Customer' }).click(),
        row.customerCode,
        row.customerCode,
        { filterName: 'Customer Code' },
      );
    }

    await this.lookup(
      () => form.locator('a[onclick*="getBranchListNew"]').click(),
      row.bankBranch,
      row.bankBranchFilter,
    );

    const currencyOption = row.ccyValue ? { value: row.ccyValue } : { label: row.ccy };
    const currencyFrame = await this.findFrame(
      frame => this.selectOptionLocator(frame.locator('#selectedCurrency:visible'), currencyOption),
      `visible currency option "${row.ccy}"`,
    );
    form = currencyFrame;
    const currencySelect = currencyFrame.locator('#selectedCurrency');
    if (row.ccyValue) {
      await this.waitForSelectOption(currencySelect, { value: row.ccyValue });
      await currencySelect.selectOption(row.ccyValue);
    } else {
      await this.waitForSelectOption(currencySelect, { label: row.ccy });
      await currencySelect.selectOption({ label: row.ccy });
    }
    const denominationOption = { value: row.denomination };
    const denominationFrame = await this.findFrame(
      frame => this.selectOptionLocator(frame.locator('#selectDenomination:visible'), denominationOption),
      `visible denomination option "${row.denomination}"`,
    );
    form = denominationFrame;
    const denominationSelect = denominationFrame.locator('#selectDenomination');
    await this.waitForSelectOption(denominationSelect, { value: row.denomination });
    await denominationSelect.selectOption(row.denomination);
    const amount = form.getByAltText('CCY1 Amount');
    await amount.fill(row.amount);
    await amount.press('Tab'); // blur triggers the app's validation / total calculation

    const addIndent = await this.inFrames(f => f.getByRole('button', { name: 'Add Indent' }), 'the Add Indent button');
    const refsBefore = await this.stagedIndentRefs();
    await addIndent.click();

    let indentRef = '';
    await expect(async () => {
      const refsAfter = await this.stagedIndentRefs();
      indentRef = refsAfter.find(ref => !refsBefore.includes(ref)) ?? '';
      expect(indentRef, 'The Add Indent action did not generate an Indent Ref No').not.toBe('');
    }).toPass({ timeout: 30_000, intervals: [250, 500, 1_000] });
    return indentRef;
  }

  async submit(): Promise<void> {
    await this.tabList.getByRole('button', { name: 'Submit' }).click();
  }

  /* ---------- Dealer Queue ---------- */

  async openDealerQueue(): Promise<void> {
    await this.openTreasuryIndent();
    await this.content.getByRole('link', { name: 'Dealer Queue' }).click();
  }

  private readonly queueRowSelector = 'input.rowCheckbox[name="selectedIndentIds"]';

  /** Click Show All (or Fetch Data) in the Dealer Queue and wait until rows are listed. */
  private async loadDealerQueueRows(): Promise<Frame> {
    const showAll = (frame: Frame): Locator => frame.getByRole('button', { name: 'Show All' });
    const fetchData = (frame: Frame): Locator => frame.getByRole('button', { name: 'Fetch Data' });
    const searchFrame = await this.findFrame(
      frame => showAll(frame).or(fetchData(frame)),
      'Dealer Queue Show All / Fetch Data button',
    );
    const filterToggle = searchFrame.getByText('Click here to show filters', { exact: true });
    if (await filterToggle.isVisible().catch(() => false)) await filterToggle.click();

    // Filters are left empty on purpose: every indent waiting in the queue is wanted.
    await ((await showAll(searchFrame).isVisible().catch(() => false)) ? showAll(searchFrame) : fetchData(searchFrame)).click();

    try {
      return await this.findFrame(f => f.locator(this.queueRowSelector), 'Dealer Queue rows', 20_000);
    } catch {
      const text = await searchFrame.locator('body').innerText().catch(() => '');
      throw new RecordNotFoundError(
        `The Dealer Queue has no indents to accept (screen says: ${text.match(/no record[s]? found/i)?.[0] ?? 'no rows'}).`,
      );
    }
  }

  /**
   * Text of every Dealer Queue row. The grid frame can reload right after rows first appear
   * ("Execution context was destroyed"), so the frame is looked up again and the read retried
   * until the row count has been the same on two consecutive reads.
   */
  private async readDealerQueueRowTexts(): Promise<string[]> {
    let rows: string[] = [];
    let previousCount = -1;
    await expect(async () => {
      const frame = await this.findFrame(f => f.locator(this.queueRowSelector), 'Dealer Queue rows', 5_000);
      rows = await frame.locator(this.queueRowSelector).evaluateAll(boxes =>
        boxes.map(box => (box.closest('tr')?.textContent ?? '').replace(/\s+/g, ' ').trim()),
      );
      const stable = rows.length > 0 && rows.length === previousCount;
      previousCount = rows.length;
      expect(stable, 'Dealer Queue rows are still loading').toBe(true);
    }).toPass({ timeout: 30_000, intervals: [500, 750, 1_000] });
    return rows;
  }

  /** Tick every row checkbox currently in the Dealer Queue grid. */
  private async selectAllDealerQueueRows(): Promise<number> {
    await this.readDealerQueueRowTexts(); // wait until the grid has settled
    let count = 0;
    await expect(async () => {
      const frame = await this.findFrame(f => f.locator(this.queueRowSelector), 'Dealer Queue rows', 5_000);
      const boxes = frame.locator(this.queueRowSelector);
      count = await boxes.count();
      for (let i = 0; i < count; i++) {
        const box = boxes.nth(i);
        if (!(await box.isChecked())) await box.check();
      }
      const checked = await boxes.evaluateAll(
        items => items.filter(item => (item as HTMLInputElement).checked).length,
      );
      expect(checked, 'Not every Dealer Queue row was selected.').toBe(count);
    }).toPass({ timeout: 30_000, intervals: [500, 1_000] });
    return count;
  }

  /** Every Indent Ref No / Consignment Ref No listed in the Dealer Queue (no date or other filter). */
  async dealerQueueIndentRefs(): Promise<string[]> {
    await this.loadDealerQueueRows();
    const rows = await this.readDealerQueueRowTexts();
    const refs = [...new Set(rows.map(text => text.match(/\b\d{6}IND\d+\b/i)?.[0]).filter((r): r is string => !!r))];
    if (refs.length === 0) {
      throw new Error(`The Dealer Queue shows ${rows.length} row(s) but no Indent Ref No was readable: ${rows[0] ?? ''}`);
    }
    return refs;
  }

  /** Select ALL indents in the Dealer Queue > Accept > Refresh > select all again > Submit. */
  async acceptInDealerQueue(indentRefs: string[]): Promise<{ consignmentRef: string; consignmentRefs: string[]; indentRefs: string[] }> {
    if (indentRefs.length === 0) throw new Error('No Dealer Queue Indent Ref Nos were provided.');

    const rowTexts = await this.readDealerQueueRowTexts();
    const consignmentRefs = [...new Set(rowTexts.map(t => t.match(/\b\d{12,}[A-Z]{3}\b/)?.[0]).filter((r): r is string => !!r))];
    if (consignmentRefs.length === 0) throw new Error(`No consignment reference found in the Dealer Queue row: ${rowTexts[0]}`);

    // Record every popup message during this step (the spec's own handler clicks OK). They explain WHY
    // Submit stays disabled, e.g. "All records should be accepted or rejected first" or a failed Accept.
    const seenDialogs: string[] = [];
    const recordDialog = (d: Dialog): void => { seenDialogs.push(d.message()); };
    this.page.on('dialog', recordDialog);

    const refreshButton = () => this.inFrames(f => f.getByRole('button', { name: 'Refresh' }), 'Dealer Queue Refresh button');
    const submitButton = () => this.inFrames(f => f.getByRole('button', { name: 'Submit' }), 'Dealer Queue Submit button');

    // Select all > Accept, then wait for the app to finish. Accept is asynchronous: it confirms with an alert
    // ("Record authorized successfully!"). Refreshing before that alert is rejected with
    // "All records should be accepted or rejected first", which leaves Submit disabled.
    const selectAndAccept = async (): Promise<void> => {
      await this.selectAllDealerQueueRows();
      const acceptConfirmed = this.page
        .waitForEvent('dialog', { timeout: 30_000, predicate: d => /success|accepted|authori[sz]ed/i.test(d.message()) })
        .then(() => true, () => false);
      await (await this.inFrames(f => f.getByRole('button', { name: 'Accept' }), 'Dealer Queue Accept button')).click();
      if (!(await acceptConfirmed)) {
        await this.page.waitForLoadState('networkidle').catch(() => undefined);
      }
      await this.page.waitForLoadState('networkidle').catch(() => undefined);
      await this.readDealerQueueRowTexts().catch(() => undefined); // let the grid settle after Accept
    };

    let selected = 0;
    let enabled = false;
    try {
      // Attempt 1 is the normal flow. If Submit is still disabled, some record was not accepted
      // (a click lost to a grid reload, or the app rejected the first Accept), so Accept again.
      for (let attempt = 1; attempt <= 3 && !enabled; attempt++) {
        await selectAndAccept();

        await (await refreshButton()).click();

        // Refresh may clear the grid: list everything again if so, then select all again.
        const rowsBack = await this.findFrame(f => f.locator(this.queueRowSelector), 'Dealer Queue rows', 5_000).then(
          () => true,
          () => false,
        );
        if (!rowsBack) await this.loadDealerQueueRows().catch(() => undefined);
        selected = await this.selectAllDealerQueueRows().catch(() => 0);

        enabled = await (await submitButton()).isEnabled().catch(() => false);
        if (!enabled) {
          enabled = await expect(await submitButton()).toBeEnabled({ timeout: 8_000 }).then(() => true, () => false);
        }
        if (!enabled) {
          console.log(`Dealer Queue attempt ${attempt}: Submit still disabled. Popups so far: ${seenDialogs.join(' | ') || 'none'}`);
        }
      }
    } finally {
      this.page.off('dialog', recordDialog);
    }

    const submit = await submitButton();
    await expect(
      submit,
      `Submit stayed disabled after Accept, Refresh and selecting ${selected} indent(s). ` +
        `The app only enables it once every listed record is accepted or rejected. ` +
        `Popups seen: ${seenDialogs.join(' | ') || 'none'}`,
    ).toBeEnabled({ timeout: 5_000 });
    await submit.click();

    return { consignmentRef: consignmentRefs[0], consignmentRefs, indentRefs };
  }

  async searchIndentRef(ref: string, quick = false): Promise<Frame> {
    return this.retryOnDetachedFrame(ref, () => this.searchIndentRefOnce(ref, quick));
  }

  private async searchIndentRefOnce(ref: string, quick = false): Promise<Frame> {
    // Every CSS alternative needs its own type guard: a bare "input[type=text], ...[name*=x]" list would
    // match ANY text box (e.g. the read-only Customer Name popup field) instead of the Indent Ref No one.
    const typed = 'input:is(:not([type]), [type="text"], [type="search"])';
    const namedFilter = (frame: Frame): Locator => frame.locator(
      ['indentref', 'indent ref', 'indent_ref'].flatMap(key => [
        `${typed}[name*="${key}" i]`, `${typed}[id*="${key}" i]`,
      ]).concat([
        `${typed}[title*="indent ref" i]`, `${typed}[placeholder*="indent ref" i]`, `${typed}[aria-label*="indent ref" i]`,
      ]).join(', '),
    );
    const accessibleFilter = (frame: Frame): Locator =>
      frame.getByRole('textbox', { name: /Indent\s*Ref\s*No/i });
    const labelFilter = (frame: Frame): Locator => frame
      .getByRole('cell', { name: /^\s*Indent\s*Ref\s*No\.?\s*$/i })
      .locator('xpath=following-sibling::td[1]//input[not(@type) or @type="text" or @type="search"]');
    const textLabelFilter = (frame: Frame): Locator => frame
      .getByText(/^\s*Indent\s*Ref\s*No\.?\s*$/i)
      .filter({ visible: true })
      .first()
      .locator('xpath=ancestor-or-self::td[1]/following-sibling::td[1]//input[not(@type) or @type="text" or @type="search"]');
    // First text box after the "Indent Ref No." label, whatever markup the label sits in.
    const followingLabelFilter = (frame: Frame): Locator => frame.locator(
      'xpath=//*[self::td or self::th or self::label or self::span or self::div or self::b or self::font]' +
      '[normalize-space(string(.))="Indent Ref No." or normalize-space(string(.))="Indent Ref No"]' +
      '/following::input[not(@type) or @type="text" or @type="search"][1]',
    );
    // Most specific first: the label-based locators identify the field by its caption.
    // The Pending Entries filter is <input name="indentRefNo" alt="Indent Ref No">: try it by name first.
    const knownFilter = (frame: Frame): Locator =>
      frame.locator('input[name="indentRefNo" i], input[alt="Indent Ref No" i]');
    const filterCandidates = (frame: Frame): Locator[] => [
      knownFilter(frame), accessibleFilter(frame), labelFilter(frame), textLabelFilter(frame),
      followingLabelFilter(frame), namedFilter(frame),
    ].map(candidate => candidate.filter({ visible: true }).first());
    const anyFilter = (frame: Frame): Locator =>
      filterCandidates(frame).reduce((union, candidate) => union.or(candidate));
    const pickFilter = async (frame: Frame): Promise<Locator | undefined> => {
      for (const candidate of filterCandidates(frame)) {
        if (await candidate.isVisible().catch(() => false)) return candidate;
      }
      return undefined;
    };
    // The list starts with its filters collapsed: "Click here to show filters [ + ]" (not an exact match).
    const filterToggle = (frame: Frame): Locator => frame
      .getByRole('link', { name: /Click here to show filters|Search\s*filters\s*\[\s*\+\s*\]/i })
      .or(frame.getByRole('button', { name: /Click here to show filters|Search\s*filters\s*\[\s*\+\s*\]/i }))
      .or(frame.getByText(/Click here to show filters|Search\s*filters\s*\[\s*\+\s*\]/i))
      .filter({ visible: true })
      .first();
    const searchLink = (frame: Frame): Locator =>
      frame.getByRole('link', { name: /Search\s*Indent\s*Ref/i })
        .filter({ visible: true })
        .first();
    // The screen can re-render (collapsing the filter panel again) right after the panel is expanded, so the
    // box can be missing for an instant. Re-find the frame, re-open the panel and retry; only a box that is
    // visible AND read-only (or a search link) means the lookup popup is the way to search.
    await this.page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined);
    const maxTries = 4;
    let searchFrame!: Frame;
    let box: Locator | undefined;
    let boxVisible = false;
    let filled = false;
    for (let tryNo = 1; tryNo <= maxTries && !filled; tryNo++) {
      searchFrame = await this.findFrame(
        frame => anyFilter(frame)
          .or(searchLink(frame))
          .or(filterToggle(frame)),
        'Indent Ref No filter or search link',
      );
      if (await filterToggle(searchFrame).isVisible().catch(() => false)) {
        await filterToggle(searchFrame).click();
        searchFrame = await this.findFrame(
          frame => anyFilter(frame).or(searchLink(frame)),
          'expanded Indent Ref No filter or search link',
          10_000,
        );
        await this.page.waitForTimeout(500); // let any re-render triggered by expanding settle
      }
      box = await pickFilter(searchFrame);
      boxVisible = !!box && (await box.isVisible().catch(() => false));
      if (box && boxVisible && (await box.isEditable().catch(() => false))) {
        try {
          await box.fill(ref, { timeout: 5_000 });
          filled = true;
        } catch (error) {
          if (tryNo === maxTries) throw error;
          await this.page.waitForTimeout(1_000);
        }
        continue;
      }
      if (boxVisible) break; // visible but read-only: use its lookup popup
      if (await searchLink(searchFrame).isVisible().catch(() => false)) break;
      await this.page.waitForTimeout(1_000); // panel collapsed again / still loading: try again
    }
    if (filled) {
      // Indent Ref No typed into the filter.
    } else if (boxVisible || (await searchLink(searchFrame).isVisible().catch(() => false))) {
      // Read-only field with a lookup popup. The popup is normally opened by the magnifier icon next to
      // the box, not by the box itself, so try the candidates in turn with a short popup timeout.
      const triggers: Locator[] = [searchLink(searchFrame)];
      if (box) {
        triggers.push(
          box.locator('xpath=following-sibling::*[self::a or self::img or self::input[@type="image" or @type="button"]][1]'),
          box.locator('xpath=ancestor::td[1]//a[.//img or @onclick][1]'),
          box.locator('xpath=ancestor::td[1]//img[1]'),
          box,
        );
      }
      let lookedUp = false;
      for (const trigger of triggers) {
        if (!(await trigger.first().isVisible().catch(() => false))) continue;
        try {
          await this.lookup(() => trigger.first().click(), ref, ref, undefined, 6_000);
          lookedUp = true;
          break;
        } catch (error) {
          if (!(error instanceof PopupNotOpenedError)) throw error;
        }
      }
      if (!lookedUp) {
        const text = (await searchFrame.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
        throw new Error(
          `Indent Ref No filter is not editable and none of its search icons opened the lookup popup. Screen text: ${text}`,
        );
      }
    } else {
      const text = (await searchFrame.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400);
      throw new Error(`Indent Ref No filter was not found on the Pending Entries screen. Screen text: ${text}`);
    }
    // Wait for the record: it may still be on its way (just accepted / list refreshing), so fetch again a
    // couple of times before treating it as missing.
    const fetchData = (): Locator => searchFrame.getByRole('button', { name: /^(Fetch Data|Search)$/i }).first();
    await fetchData().click();
    let found = await this.rowAppears(searchFrame, ref, quick ? 8_000 : 30_000);
    for (let retry = 1; retry <= (quick ? 0 : 2) && !found; retry++) {
      await this.page.waitForTimeout(4_000);
      const again = await pickFilter(searchFrame);
      if (again && (await again.isEditable().catch(() => false)) && (await again.inputValue().catch(() => '')) !== ref) {
        await again.fill(ref, { timeout: 5_000 }).catch(() => undefined);
      }
      await fetchData().click().catch(() => undefined);
      found = await this.rowAppears(searchFrame, ref);
    }
    if (!found && (await this.resetToFirstPage(searchFrame))) {
      await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
      await fetchData().click().catch(() => undefined);
      found = await this.rowAppears(searchFrame, ref, 10_000);
    }
    if (!found) {
      throw new RecordNotFoundError(
        `No Pending Entry found for Indent Ref No "${ref}" (grid shows No Records Found; it may already be authorized).`,
      );
    }
    return searchFrame;
  }

  /** Searches Pending Entries by each generated Indent Ref No and authorizes that entry. */
  async authorizeIndents(
    indentRefs: string[],
    requireConsignmentRefs = false,
  ): Promise<string[]> {
    await this.openTreasuryIndent();
    await this.content.getByRole('link', { name: 'Indent', exact: true }).click();
    await this.openPendingEntries();
    const consignmentRefs = new Set<string>();
    const skipped: string[] = [];
    const processed = new Set<string>(); // authorized now, or found already authorized
    for (const indentRef of indentRefs) {
      try {
        const resultsFrame = await this.searchIndentRef(indentRef);
        const row = this.rowFor(resultsFrame, indentRef);
        const rowText = await row.innerText();
        const consignmentRef = rowText.match(/\b\d{12,}[A-Z]{3}\b/)?.[0];
        if (consignmentRef) {
          consignmentRefs.add(consignmentRef);
        } else if (requireConsignmentRefs) {
          throw new Error(`No consignment reference found for Pending Entry "${indentRef}".`);
        }

        const authorize = row.getByRole('link', { name: /authori[sz]e/i })
          .or(row.locator('a[title*="Authori" i], a:has(img[title*="Authori" i]), a:has(img[alt*="Authori" i])'))
          .first();
        await expect(authorize, `No Authorize control found for indent "${indentRef}".`).toBeVisible();
        await this.clickAndWaitForServer(authorize, `Authorize of indent "${indentRef}"`, true);
        processed.add(indentRef);
      } catch (error) {
        if (!(error instanceof RecordNotFoundError)) throw error;
        // Not pending (already authorized, rejected ...): carry on with the next Indent Ref No.
        console.log(`SKIPPED ${indentRef}: ${error.message}`);
        skipped.push(indentRef);
      }
    }
    if (skipped.length > 0) {
      // Already authorized earlier? Read their consignment refs from Authorized Entries so the
      // later stages (clearance, inward, destination stock, SCF) can still run.
      await this.openEntryList('Authorized Entries');
      for (const indentRef of skipped) {
        try {
          const resultsFrame = await this.searchIndentRef(indentRef);
          const rowText = await this.rowFor(resultsFrame, indentRef).innerText();
          processed.add(indentRef);
          const consignmentRef = rowText.match(/\b\d{12,}[A-Z]{3}\b/)?.[0];
          if (consignmentRef) {
            console.log(`${indentRef} is already authorized; using its consignment ${consignmentRef}.`);
            consignmentRefs.add(consignmentRef);
          }
        } catch (error) {
          if (!(error instanceof RecordNotFoundError)) throw error;
          console.log(`SKIPPED ${indentRef}: not in Authorized Entries either.`);
        }
      }
    }
    if (processed.size === 0) {
      throw new Error(
        `None of the Indent Ref Nos (${skipped.join(', ')}) are in Pending or Authorized Entries. ` +
          `Check PENDING_INDENT_REFS.`,
      );
    }
    return [...consignmentRefs];
  }

  /* ---------- Indents In Process / Custom clearance ---------- */

  async openIndentsInProcess(): Promise<void> {
    await this.content.getByRole('link', { name: 'Indents In Process' }).click();
  }

  async showSwitchPanel(): Promise<void> {
    await this.switchMod.getByRole('link', { name: /show/i }).click();
  }

  async showUnauthorized(page: 'indentprocesslist' | 'customclearancelist'): Promise<void> {
    await this.tabList
      .locator('#slt_country')
      .selectOption(`toModule.do?prefix=/jsp/DealPro&page=/${page}.do&type=unauthorized`);
  }

  async searchIndent(indentRef: string, quick = false): Promise<void> {
    await this.searchInTab(indentRef, 'Indent', quick);
  }

  /** A listed row without the control means this user has nothing to do for it at this step. */
  private async requireControl(control: Locator, message: string): Promise<void> {
    const shown = await control.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
    if (!shown) throw new RecordNotFoundError(message);
  }

  async authorizeIndentRow(indentRef: string): Promise<string> {
    const row = this.rowFor(this.tabList, indentRef);
    // The Authorize control is a link or a green-tick icon (title/alt "Authorize").
    const authorize = row.getByRole('link', { name: /authori[sz]e/i })
      .or(row.locator('a[title*="Authori" i], a:has(img[title*="Authori" i]), a:has(img[alt*="Authori" i])'))
      .first();
    await this.requireControl(authorize, `No Authorize control found for indent "${indentRef}".`);
    // The app answers "Authorized Record Sucessfully" even when the record is not really authorized (it then stays in
    // Pending Entries, and the later steps fail far away with "No row found"). So a click only counts when the row
    // has LEFT Pending Entries. Still listed = nothing happened (grid refreshing under the click, stale version, or
    // "Record was not authorized due to which error occurred"): look again on a fresh list and click again.
    const reports: string[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const report = await this.clickAndWaitForServer(authorize, `Authorize of indent "${indentRef}"`, true);
      reports.push(`click ${attempt}: ${report.slice(0, 400)}`);
      if (this.page.isClosed()) return report;
      const gone = await expect(row).toBeHidden({ timeout: 10_000 }).then(() => true, () => false);
      if (gone) return report;
      if (/not\s+authori[sz]ed|error occurred/i.test(report)) {
        console.log(`Authorize of indent "${indentRef}": the app refused it (click ${attempt} of 3).`);
      } else {
        console.log(`Authorize of indent "${indentRef}": the row is still in Pending Entries (click ${attempt} of 3).`);
      }
      await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
      if (attempt < 3) {
        // Reload the list so the Authorize link carries the record's current version.
        await this.searchIndent(indentRef, true).catch(() => undefined);
        if (!(await authorize.isVisible().catch(() => false))) return report; // gone after the reload: it went through
        await sleep(2_000);
      }
    }
    throw new AuthorizeNotAppliedError(
      `Indent "${indentRef}" is still in Pending Entries after 3 Authorize clicks, so it was NOT authorized ` +
      `(app messages: ${reports.join(' || ')}). Check whether this user is allowed to authorize it (maker-checker).`,
    );
  }

  async authorizeFirst(): Promise<void> {
    await this.tabList.getByRole('link', { name: 'Authorize' }).first().click();
  }

  /** Tick the indent's checkbox in Indents In Process and click Custom Clearance to open the form. */
  async openCustomClearanceForm(selectId: string, indentRef?: string): Promise<Page> {
    const checkbox = indentRef
      ? this.rowFor(this.tabList, indentRef).getByRole('checkbox').first()
      : this.tabList.locator(`#selectId${selectId}`);
    const what = `indent "${indentRef ?? selectId}"`;
    await this.requireControl(checkbox, `No checkbox found for ${what}.`);
    // The grid can refresh right after the search / the tick and rebuild its rows, losing the tick. Tick,
    // let it settle, confirm it stuck and redo it if the row was rebuilt in the meantime.
    await expect(async () => {
      await expect(checkbox).toBeVisible({ timeout: 3_000 });
      await checkbox.check({ timeout: 5_000 });
      await this.page.waitForTimeout(700);
      await expect(checkbox).toBeChecked({ timeout: 3_000 });
    }, `Ticking the checkbox of ${what}`).toPass({ timeout: 30_000, intervals: [500, 1_000, 2_000] });
    const openForm = (): Promise<Page> => this.openPopup(
      () => this.tabList.getByRole('button', { name: 'Custom Clearance' }).click(),
      'clicking Custom Clearance',
      15_000,
    );
    try {
      return await openForm();
    } catch (error) {
      if (!(error instanceof PopupNotOpenedError)) throw error;
      await expect(checkbox, 'The indent tick box was cleared before the Custom Clearance click.').toBeChecked();
      return openForm(); // the click was swallowed (page still loading): try once more
    }
  }

  async fillCustomClearance(
    popup: Page,
    d: ClearanceRow,
    day: number,
    beforeSubmit?: () => Promise<void>,
  ): Promise<void> {
    await popup.getByAltText('Bill Entry Number').fill(d.billEntryNumber);
    await this.pickDate(popup.locator('#tcalico_0'), popup, day);
    await popup.getByAltText('Transport Document Number').fill(d.transportDocNumber);
    await this.pickDate(popup.locator('#tcalico_1'), popup, day);
    await popup.locator('#invoiceNumber').fill(d.invoiceNumber);
    await this.pickDate(popup.locator('#tcalico_2'), popup, day); // invoice date (3rd calendar icon)
    await popup.locator('#invoiceAmount').fill(d.invoiceAmount);

    // "Clearance Location (Landing port)" is pre-filled from the consignment (e.g. Chandigarh for a ...CHA
    // consignment), so a hard-coded city in the data file usually does not exist in the suggestion list.
    // Keep the pre-filled value; only pick from the list when the field is empty and a location is given.
    const landing = popup.locator('input[name="clearanceLandingLocation"]');
    const prefilled = (await landing.inputValue().catch(() => '')).trim();
    if (prefilled) {
      if (d.landingLocation && !prefilled.toLowerCase().includes(d.landingLocation.toLowerCase())) {
        console.log(`Clearance Location is pre-filled with "${prefilled}"; keeping it (data file asked for "${d.landingLocation}").`);
      }
    } else if (d.landingLocation) {
      await landing.click();
      const option = popup.getByRole('cell', { name: d.landingLocation }).first();
      await expect(option, `Clearance Location "${d.landingLocation}" is not offered in the suggestion list.`).toBeVisible();
      await option.click();
    }
    await this.fillAutosuggest(popup, popup.getByAltText('Clearing Agent'), d.clearingAgent);
    await this.fillAutosuggest(popup, popup.getByAltText('Logistics Partner'), d.logisticsPartner);

    await beforeSubmit?.();

    // Submit saves and closes the popup (the click itself can race with the close).
    const closed = popup.waitForEvent('close', { timeout: 20_000 }).then(() => true, () => false);
    await popup.getByRole('button', { name: 'Submit' }).click().catch(e => { if (!/closed/i.test(String(e))) throw e; });
    if (!(await closed) && !popup.isClosed()) {
      const text = (await popup.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
      throw new Error(`The Custom Clearance form did not close after Submit. Page text: ${text}`);
    }
    await this.page.waitForLoadState('networkidle').catch(() => undefined);
  }

  /** Type into a field and, if the app shows a suggestion cell, pick it. */
  private async fillAutosuggest(popup: Page, field: Locator, text: string): Promise<void> {
    await field.fill(text);
    await popup.getByRole('cell', { name: text, exact: true }).click({ timeout: 2_000 }).catch(() => undefined);
  }

  async markAsInwarded(indentRef: string): Promise<void> {
    await this.content.getByRole('link', { name: 'Custom Clearance' }).click();
    await this.searchIndent(indentRef);
    const checkbox = this.rowFor(this.tabList, indentRef).getByRole('checkbox').first();
    await this.requireControl(checkbox, `No checkbox found for indent "${indentRef}" in Custom Clearance.`);
    // The grid can refresh after the search / the tick and rebuild its rows: tick, let it settle, confirm.
    await expect(async () => {
      await expect(checkbox).toBeVisible({ timeout: 3_000 });
      await checkbox.check({ timeout: 5_000 });
      await this.page.waitForTimeout(700);
      await expect(checkbox).toBeChecked({ timeout: 3_000 });
    }, `Ticking the checkbox of indent "${indentRef}"`).toPass({ timeout: 30_000, intervals: [500, 1_000, 2_000] });
    await this.clickAndWaitForServer(
      this.tabList.getByRole('button', { name: 'Mark as Inwarded' }),
      `Mark as Inwarded of indent "${indentRef}"`,
    );
  }

  /** Indents Inwarded > Pending Entries > Authorize, for when an inwarded indent still awaits approval. */
  async authorizeInwarded(indentRef: string): Promise<string> {
    await this.openIndentsInwarded();
    const pending = this.tabList.locator('#slt_country option').filter({ hasText: /^\s*Pending Entries\s*$/ });
    const hasList = await pending.first().waitFor({ state: 'attached', timeout: 10_000 }).then(() => true, () => false);
    if (!hasList) throw new RecordNotFoundError('Indents Inwarded has no Pending Entries list.');
    await this.openEntryList('Pending Entries');
    await this.searchIndent(indentRef, true); // usually nothing is pending here: one short look
    return this.authorizeIndentRow(indentRef);
  }

  /**
   * Diagnostic for an indent the workflow cannot find: look in the tabs the workflow does not normally
   * visit and say where it is. Read-only.
   */
  async locateIndent(indentRef: string, processTabsOnly = false): Promise<string> {
    const found: string[] = [];
    const unchecked: string[] = [];
    const look = async (where: string, search: () => Promise<unknown>): Promise<void> => {
      try {
        await this.openTreasuryIndent();
        await search();
        found.push(where);
      } catch (error) {
        if (!(error instanceof RecordNotFoundError)) unchecked.push(where);
      }
    };
    // Every list (Pending, Authorized ...) of the tabs the workflow itself uses.
    for (const tab of ['Indents In Process', 'Custom Clearance', 'Indents Inwarded']) {
      const openTab = () => this.content.getByRole('link', { name: tab, exact: true }).click();
      const selector = this.tabList.locator('#slt_country');
      let lists: string[] = [];
      try {
        await this.openTreasuryIndent();
        await openTab();
        await selector.waitFor({ state: 'attached', timeout: 10_000 });
        lists = (await selector.locator('option').allInnerTexts()).map(t => t.trim()).filter(Boolean);
      } catch {
        // no list selector on this tab: search it as it is
      }
      for (const list of lists.length ? lists : ['']) {
        await look(list ? `${tab} > ${list}` : tab, async () => {
          await openTab();
          if (list) await selector.selectOption({ label: list });
          await this.searchIndent(indentRef);
        });
      }
    }
    const report = (): string => `Found in: ${found.join(', ') || 'none of the tabs checked'}` +
      (unchecked.length ? ` (could not check: ${unchecked.join(', ')})` : '');
    if (processTabsOnly) return report();
    for (const list of ['Pending Entries', 'Authorized Entries', 'Rejected Entries'] as const) {
      await look(`Indent > ${list}`, async () => {
        await this.content.getByRole('link', { name: 'Indent', exact: true }).click();
        await this.openEntryList(list);
        await this.searchIndentRef(indentRef);
      });
    }
    await look('Dealer Queue', async () => {
      await this.content.getByRole('link', { name: 'Dealer Queue' }).click();
      if (!(await this.dealerQueueIndentRefs()).includes(indentRef)) throw new RecordNotFoundError('not queued');
    });
    for (const tab of ['Indents Accepted', 'Indents Cancelled', 'Indents Rejected By Branch', 'Indents Delayed']) {
      await look(tab, async () => {
        await this.content.getByRole('link', { name: tab }).click();
        await this.searchIndent(indentRef);
      });
    }
    return report();
  }

  /** Read the Consignment Ref No from the matching row in Indents Inwarded. */
  /**
   * The Consignment Ref No of an indent from the row it has in `tab`. The tab opens on its default list, which is
   * not always the one holding the indent (e.g. Indents Inwarded keeps it under Authorized Entries once authorized),
   * so the other lists of the tab are searched too before giving up.
   */
  private async consignmentRefFromTab(tab: string, indentRef: string): Promise<string> {
    await this.openTreasuryIndent();
    let frame: Frame;
    try {
      await this.content.getByRole('link', { name: tab, exact: true }).click();
      frame = await this.searchInTab(indentRef, 'Indent');
    } catch (error) {
      if (!(error instanceof RecordNotFoundError)) throw error;
      await this.findIndentIn(indentRef, [tab]); // tries the unfiltered list and every other list of the tab
      frame = await this.findFrame(fr => this.rowFor(fr, indentRef), `the ${tab} row of "${indentRef}"`, 15_000);
    }
    const text = await this.rowFor(frame, indentRef).innerText();
    const consignmentRef = text.match(CONSIGNMENT_REF)?.[0];
    if (!consignmentRef) {
      throw new Error(`${tab} row for "${indentRef}" has no Consignment Ref No: ${text}`);
    }
    return consignmentRef;
  }

  async lookupConsignmentRefFromInwarded(indentRef: string): Promise<string> {
    return this.consignmentRefFromTab('Indents Inwarded', indentRef);
  }

  async lookupConsignmentRefFromAccepted(indentRef: string): Promise<string> {
    return this.consignmentRefFromTab('Indents Accepted', indentRef);
  }

  async openCustomClearanceList(): Promise<void> {
    await this.content.getByRole('link', { name: 'Custom Clearance' }).click();
  }

  async openIndentsInwarded(): Promise<void> {
    await this.content.getByRole('link', { name: 'Indents Inwarded' }).click();
  }

  /* ---------- Workflow scenarios: tabs, lists, Mark as ..., Reject, Accept Rejection ---------- */

  /** Open a Treasury Indent tab by its visible name (Indent, Indents In Process, Custom Clearance, Indents Cancelled ...). */
  async openTab(tab: string): Promise<void> {
    await this.openTreasuryIndent();
    const exact = this.content.getByRole('link', { name: new RegExp(`^\\s*${escapeRegExp(tab)}\\s*$`, 'i') }).first();
    if (await exact.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)) {
      await exact.click();
      return;
    }
    const partial = this.content.getByRole('link', { name: tab }).first();
    if (!(await partial.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false))) {
      throw new RecordNotFoundError(`There is no "${tab}" tab on this screen for this user.`);
    }
    await partial.click();
  }

  /** Choose the entry list (Pending / Authorized / Rejected / Terminated ...) whose name matches `label`. */
  async selectEntryList(label: RegExp): Promise<string> {
    const selector = this.tabList.locator('#slt_country');
    if (!(await selector.waitFor({ state: 'attached', timeout: 15_000 }).then(() => true, () => false))) {
      throw new RecordNotFoundError(`This tab has no list selector, so no list matches ${label}.`);
    }
    // Opening a tab reloads its frame: read the options again when the page changed under the first read.
    let options: Array<{ text: string; value: string }> = [];
    for (let attempt = 1; ; attempt++) {
      try {
        options = await selector.locator('option').evaluateAll(items =>
          items.map(item => ({
            text: (item.textContent ?? '').replace(/\s+/g, ' ').trim(),
            value: (item as HTMLOptionElement).value,
          })),
        );
        break;
      } catch (error) {
        if (!isNavigationError(error) || attempt >= 4) throw error;
        await this.page.waitForLoadState('load', { timeout: 10_000 }).catch(() => undefined);
        await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
        await selector.waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
      }
    }
    const wanted = options.find(option => label.test(option.text));
    if (!wanted) {
      throw new RecordNotFoundError(
        `No list matching ${label} on this tab (lists: ${options.map(o => o.text).join(', ') || 'none'}).`,
      );
    }
    const current = (await selector.locator('option:checked').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (current !== wanted.text) {
      await selector.selectOption(wanted.value);
      await this.page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined);
    }
    // A list opened on "Page 2 Of 2" hides the first page's records: always start from page 1.
    const listFrame = await this.findFrame(fr => fr.locator('#slt_country'), 'the list selector', 5_000).catch(() => undefined);
    if (listFrame && (await this.resetToFirstPage(listFrame))) {
      await this.page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
    }
    return wanted.text;
  }

  /** The "Indent" tab has its own Indent Ref No filter; every other tab uses the generic one. */
  private async searchInOpenTab(tab: string, indentRef: string, quick = false): Promise<void> {
    if (tab === 'Indent') await this.searchIndentRef(indentRef);
    else await this.searchIndent(indentRef, quick);
  }

  /**
   * Look for the indent in each candidate tab (and, when given, entry list) and return the first tab that lists it.
   * A tab that does not exist, has no such list or does not list the indent is skipped; if none lists it a
   * RecordNotFoundError says what each tab answered.
   */
  async findIndentIn(indentRef: string, tabs: string[], list?: RegExp, waitFirstMs = 0, quickAll = false): Promise<string> {
    const answers: string[] = [];
    for (const [index, tab] of tabs.entries()) {
      // The first tab is the one where the record is expected (callers put it first). With waitFirstMs the
      // search there is repeated until the record shows up or the time is over, and only then are the other
      // tabs tried (one short look each).
      const deadline = Date.now() + (index === 0 ? waitFirstMs : 0);
      let reloads = 0;
      for (let tryNo = 1; ; tryNo++) {
        try {
          await this.openTab(tab);
          if (list) await this.selectEntryList(list);
          try {
            await this.searchInOpenTab(tab, indentRef, index > 0 || quickAll);
            return tab;
          } catch (miss) {
            // No list was asked for: the record may sit in another list of this tab (Pending / Authorized /
            // Rejected / Terminated ...), e.g. a cancellation that is listed under Authorized or Pending Entries.
            if (!(miss instanceof RecordNotFoundError)) throw miss;
            // The Indent Ref No filter can answer "No Records Found" for a record that is in the list (seen when the
            // list has several pages): look at the unfiltered list, page by page, before giving up on this tab.
            if (await this.findInUnfilteredList(tab, indentRef, list)) {
              console.log(`"${indentRef}" was not returned by the filter but is listed in ${tab}; using the list.`);
              return tab;
            }
            if (list) throw miss;
            const where = await this.searchOtherLists(tab, indentRef);
            if (!where) throw miss;
            console.log(`"${indentRef}" is listed in ${tab} under "${where}".`);
            return tab;
          }
        } catch (error) {
          // The tab's page reloaded while it was being read: open the tab and its list again (not "not found").
          if (isNavigationError(error) && ++reloads <= 4) {
            console.log(`"${indentRef}": ${tab} reloaded while it was being searched; opening it again (${reloads}).`);
            await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
            await sleep(1_500);
            continue;
          }
          if (!(error instanceof RecordNotFoundError) || Date.now() >= deadline) {
            answers.push(`${tab}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
            break;
          }
          console.log(`"${indentRef}" is not in ${tab} yet (look ${tryNo}); waiting before trying other tabs.`);
          await sleep(3_000);
        }
      }
    }
    throw new RecordNotFoundError(
      `"${indentRef}" was not found in ${tabs.join(' / ') || 'any tab'}${list ? ` (list ${list})` : ''}. ${answers.join(' | ')}`,
    );
  }

  /** Reopen the tab (and list), clear any filter by reloading it, and walk its pages for the indent. */
  private async findInUnfilteredList(tab: string, indentRef: string, list?: RegExp): Promise<boolean> {
    try {
      await this.openTab(tab);
      if (list) await this.selectEntryList(list);
      const frame = await this.findFrame(fr => fr.locator('#slt_country'), 'the list of this tab', 8_000);
      await this.resetToFirstPage(frame);
      await this.page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
      if (await this.rowFor(frame, indentRef).isVisible().catch(() => false)) return true;
      return await this.findRowOnOtherPages(frame, indentRef);
    } catch (error) {
      console.log(`Looking through the unfiltered ${tab} list failed: ${String(error).split('\n')[0].slice(0, 200)}`);
      return false; // this is only a fallback: the caller reports the original "not found"
    }
  }

  /** Search every other entry list of the open tab for the indent. Returns the list's name, or undefined. */
  private async searchOtherLists(tab: string, indentRef: string): Promise<string | undefined> {
    const selector = this.tabList.locator('#slt_country');
    if (!(await selector.waitFor({ state: 'attached', timeout: 3_000 }).then(() => true, () => false))) return undefined;
    const labels = (await selector.locator('option').allInnerTexts().catch(() => [] as string[]))
      .map(text => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const current = (await selector.locator('option:checked').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    for (const label of labels.filter(text => text !== current)) {
      try {
        await this.selectEntryList(new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`, 'i'));
        await this.searchInOpenTab(tab, indentRef, true);
        return label;
      } catch (error) {
        if (!(error instanceof RecordNotFoundError)) throw error;
      }
    }
    return undefined;
  }

  /** Tick a record's checkbox and make sure the tick survived a grid refresh. */
  private async tickRow(checkbox: Locator, what: string): Promise<void> {
    await expect(async () => {
      await expect(checkbox).toBeVisible({ timeout: 3_000 });
      await checkbox.check({ timeout: 5_000 });
      await this.page.waitForTimeout(700);
      await expect(checkbox).toBeChecked({ timeout: 3_000 });
    }, `Ticking the checkbox of ${what}`).toPass({ timeout: 30_000, intervals: [500, 1_000, 2_000] });
  }

  /**
   * Dealer: mark an indent Delayed / Cancelled; the maker still marks it Inwarded. Returns the tab used.
   */
  async markIndent(
    indentRef: string,
    action: 'Delayed' | 'Cancelled' | 'Inwarded',
    tabs: string[],
    details?: { consignmentRef: string; remark: string },
  ): Promise<string> {
    const answers: string[] = [];
    for (const tab of tabs) {
      let row: Locator | undefined;
      let checkbox: Locator | undefined;
      let button: Locator | undefined;
      // Checker authorization can move the row out of the tab's default list.
      for (const list of [undefined, /^\s*Authorized Entries\s*$/i]) {
        const listLabel = list ? 'Authorized Entries' : 'current list';
        try {
          await this.openTab(tab);
          if (list) await this.selectEntryList(list);
          await this.searchInOpenTab(tab, indentRef);
          const foundRow = this.rowFor(this.tabList, indentRef);
          const rowCheckbox = foundRow.getByRole('checkbox').first();
          const markButton = this.tabList
            .getByRole('button', { name: new RegExp(`^\\s*Mark\\s+as\\s+${action}\\s*$`, 'i') })
            .first();
          await this.requireControl(rowCheckbox, `No checkbox for indent "${indentRef}" in ${tab}.`);
          await this.requireControl(markButton, `No "Mark as ${action}" button in ${tab}.`);
          row = foundRow;
          checkbox = rowCheckbox;
          button = markButton;
          break;
        } catch (error) {
          answers.push(`${tab} (${listLabel}): ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
        }
      }
      if (!row || !checkbox || !button) continue;
      await this.tickRow(checkbox, `indent "${indentRef}"`);
      if (action === 'Inwarded') {
        await this.clickAndAnswerRemarks(button, `Mark as ${action} of indent "${indentRef}"`, true);
      } else {
        if (!details?.remark.trim()) throw new Error(`A remark is required to Mark as ${action} for "${indentRef}".`);
        const consignmentRef = details.consignmentRef || (await row.innerText()).match(CONSIGNMENT_REF)?.[0] || '';
        if (action === 'Delayed' && !consignmentRef) {
          throw new Error(`No consignment reference is available to Mark as Delayed for "${indentRef}".`);
        }
        await this.completeMarkDialog(indentRef, action, button, { ...details, consignmentRef });
      }
      return tab;
    }
    throw new RecordNotFoundError(
      `Could not Mark as ${action} for "${indentRef}" in ${tabs.join(' / ')}. ${answers.join(' | ')}`,
    );
  }

  private async markFormRow(popup: Page, label: string): Promise<{ frame: Frame; row: Locator }> {
    const pattern = new RegExp(`^\\s*${escapeRegExp(label)}\\s*\\*?\\s*$`, 'i');
    for (const frame of popup.frames()) {
      const labelText = frame.getByText(pattern).filter({ visible: true }).first();
      if (!(await labelText.isVisible().catch(() => false))) continue;
      const row = labelText.locator('xpath=ancestor::tr[1]');
      if (await row.count()) return { frame, row };
      throw new Error(`The "${label}" field is not inside a table row in the Mark as dialog.`);
    }
    throw new Error(`Could not find the "${label}" field in the Mark as dialog.`);
  }

  /**
   * The Delayed window pre-fills the indent's own value date, which is a past date by now, and the app refuses
   * ("Value date cannot be a past date"). Replace it with today's date (typed when the box is editable,
   * otherwise picked in the calendar) and check the box really holds it.
   */
  private async setValueDateToToday(dateRow: Locator, frame: Frame, indentRef: string, daysAhead = 0): Promise<void> {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    // daysAhead > 0: the next working day (the app can refuse today's date as "a past date", e.g. after a cut-off time).
    const now = new Date();
    for (let added = 0; added < daysAhead;) {
      now.setDate(now.getDate() + 1);
      if (now.getDay() !== 0 && now.getDay() !== 6) added++;
    }
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const parse = (text: string): Date | undefined => {
      const match = text.trim().match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ](\d{4})$/);
      const month = match ? months.findIndex(name => name.toLowerCase() === match[2].toLowerCase()) : -1;
      return match && month >= 0 ? new Date(Number(match[3]), month, Number(match[1])) : undefined;
    };
    const input = dateRow.locator('input:not([type="hidden"])').first();
    const current = parse(await input.inputValue().catch(() => ''));
    // Only a later date can be left as it is. A box that already shows today still gets today picked: a prefilled
    // value is not always what the app validates ("Value date cannot be a past date" on submit), a picked one is.
    const before = await input.inputValue().catch(() => '');
    console.log(`${indentRef}: Mark as Delayed Value Date box shows "${before}".`);
    if (current && current > startOfToday) return;

    const wanted = `${String(now.getDate()).padStart(2, '0')}-${months[now.getMonth()]}-${now.getFullYear()}`;
    if (await input.isEditable().catch(() => false)) {
      await input.fill(wanted);
      await input.press('Tab').catch(() => undefined);
    } else {
      const icon = dateRow.locator('img, a:has(img), input[type="image"]').first();
      let picked = false;
      try {
        await icon.click({ timeout: 5_000 });
        // The calendar opens on the month of the date already in the box (the indent's own, e.g. November for an
        // indent made on 30-Nov), so go to the current month first; the day number alone would pick it in that month.
        await this.moveCalendarToMonth(frame, now);
        await this.dayCell(frame, now.getDate()).click({ timeout: 4_000 });
        picked = (await input.inputValue().catch(() => '')) === wanted;
      } catch (error) {
        console.log(`${indentRef}: the calendar did not take ${wanted} (${String(error).split('\n')[0].slice(0, 120)}); writing it into the box.`);
      }
      if (!picked) {
        // The calendar has no usable cell for that day (or is not open): write the date into the read-only box and
        // fire the events the page listens to.
        await input.evaluate((element, value) => {
          const box = element as HTMLInputElement;
          box.removeAttribute('readonly');
          box.value = value;
          for (const type of ['input', 'change', 'blur']) box.dispatchEvent(new Event(type, { bubbles: true }));
        }, wanted);
      }
    }
    const after = await input.inputValue().catch(() => '');
    console.log(`${indentRef}: Mark as Delayed Value Date set to "${after}".`);
    const parsed = parse(after);
    if (!parsed || parsed < startOfToday) {
      throw new Error(`Could not set the Value Date of Mark as Delayed for "${indentRef}" to ${daysAhead ? 'the next working day' : 'today'} (${wanted}); it shows "${after}".`);
    }
  }

  /** Type a remark with real key events: fill() alone does not fire keyup, which this JSP page uses to enable Submit. */
  private async typeRemark(row: Locator, text: string): Promise<void> {
    const remark = row.locator('textarea').or(row.locator('input[type="text"], input:not([type])')).first();
    await expect(remark, 'Remark field is missing.').toBeVisible();
    await remark.click();
    await remark.fill('');
    await remark.pressSequentially(text, { delay: 15 });
    await remark.dispatchEvent('keyup');
    await remark.dispatchEvent('change');
    await remark.press('Tab').catch(() => undefined);
  }

  private async completeMarkDialog(
    indentRef: string,
    action: 'Delayed' | 'Cancelled',
    button: Locator,
    details: { consignmentRef: string; remark: string },
  ): Promise<void> {
    const popup = await this.openPopup(() => button.click(), `Mark as ${action} for "${indentRef}"`);
    let formFrame: Frame;
    let dateFrame: Frame | undefined;
    let dateRow: Locator | undefined;
    let reselectExisting: (() => Promise<void>) | undefined; // picks the Existing Consignment Ref No again
    if (action === 'Delayed') {
      const dateForm = await this.markFormRow(popup, 'Value Date');
      dateFrame = dateForm.frame;
      dateRow = dateForm.row;
      const { row: locationRow } = await this.markFormRow(popup, 'Clearance Location');
      const location = await locationRow.locator('input').first().inputValue().catch(() => '');
      if (!location.trim()) {
        throw new Error(`Mark as Delayed for "${indentRef}" has no prefilled clearance location.`);
      }
      await this.setValueDateToToday(dateRow, dateFrame, indentRef);

      const existingRefField = await this.markFormRow(popup, 'Existing Consignment Ref No');
      formFrame = existingRefField.frame;
      const existingRadio = existingRefField.row.locator('input[type="radio"]').first();
      await expect(existingRadio, `Existing Consignment Ref No option is missing for "${indentRef}".`).toBeAttached();
      // The app disables this option when the indent is not tied to an existing consignment: leave it alone then.
      const canUseExisting = await expect(existingRadio).toBeEnabled({ timeout: 3_000 }).then(() => true, () => false);
      if (canUseExisting) {
        await existingRadio.check();
        const existingRef = existingRefField.row.locator('select').first();
        await expect(existingRef, `Existing Consignment Ref No list is missing for "${indentRef}".`).toBeVisible();
        // The list is filled by the app after the radio is ticked, and it may not contain this indent's own
        // consignment under that exact text (or at all): read what it really offers instead of waiting 15s
        // for an option that never comes.
        const readOptions = (): Promise<{ text: string; value: string }[]> => existingRef.locator('option').evaluateAll(items =>
          items
            .map(item => ({ text: (item.textContent ?? '').replace(/\s+/g, ' ').trim(), value: (item as HTMLOptionElement).value }))
            .filter(option => option.value.trim() !== '' && !/^\s*(-+\s*)?select\b/i.test(option.text)),
        );
        let offered: { text: string; value: string }[] = [];
        await expect(async () => {
          offered = await readOptions();
          expect(offered.length, 'Existing Consignment Ref No list has no options yet').toBeGreaterThan(0);
        }).toPass({ timeout: 8_000, intervals: [250, 500, 1_000] }).catch(() => undefined);
        const own = details.consignmentRef;
        const rank = (list: { text: string; value: string }[]): { text: string; value: string }[] => [
          ...list.filter(option => option.text === own),
          ...list.filter(option => option.text !== own && own && option.text.includes(own)),
          ...list.filter(option => option.text !== own && !(own && option.text.includes(own))),
        ];
        // The "new consignment" choice of the same radio group (what the form uses when no existing one fits).
        const newConsignmentRadio = async (): Promise<Locator | undefined> => {
          const name = await existingRadio.getAttribute('name').catch(() => null);
          const others = existingRefField.row.locator('xpath=ancestor::table[1]')
            .locator(`input[type="radio"]${name ? `[name="${name}"]` : ''}:not(:checked):not([disabled])`).first();
          return (await others.count().catch(() => 0)) > 0 ? others : undefined;
        };
        // The app can refuse or clear a consignment (for example when its date does not match the new Value Date), and
        // it then answers "Select Existing Consignment Ref No" on Submit while nothing is delayed. So every listed
        // consignment is tried in turn (the indent's own first) and only one that really stays selected is used.
        const pickExisting = async (): Promise<boolean> => {
          const current = await readOptions().catch(() => offered);
          for (const option of rank(current.length ? current : offered)) {
            await existingRef.selectOption(option.value).catch(() => undefined);
            await sleep(700); // give the page time to clear a pick it does not accept
            if ((await existingRef.inputValue().catch(() => '')) === option.value) {
              if (option.text !== own) {
                console.log(`${indentRef}: "${own}" could not be kept selected in the Existing Consignment list; using "${option.text}" (offered: ${current.map(o => o.text).join(', ')}).`);
              }
              return true;
            }
          }
          return false;
        };
        const chooseConsignment = async (): Promise<void> => {
          for (let attempt = 1; attempt <= 2; attempt++) {
            if (await pickExisting()) return;
            await sleep(1_000);
          }
          // None of the listed consignments stays selected: delay it as a new consignment instead.
          const other = await newConsignmentRadio();
          if (other) {
            console.log(`${indentRef}: no Existing Consignment Ref No stays selected; delaying as a new consignment.`);
            await other.check().catch(() => undefined);
            return;
          }
          const html = (await existingRefField.row.locator('xpath=ancestor::table[1]').evaluate(el => el.outerHTML).catch(() => ''))
            .replace(/\s+/g, ' ').slice(0, 1_500);
          throw new Error(
            `Mark as Delayed for "${indentRef}": no Existing Consignment Ref No stays selected (offered: ${offered.map(o => o.text).join(', ') || 'none'}) ` +
            `and the form has no other consignment choice. Form HTML: ${html}`,
          );
        };
        if (offered.length > 0) {
          reselectExisting = chooseConsignment;
          await chooseConsignment();
        } else {
          // Nothing to pick: delay it as a new consignment instead.
          console.log(`${indentRef}: the Existing Consignment list is empty; delaying as a new consignment.`);
          const other = await newConsignmentRadio();
          if (other) await other.check().catch(() => undefined);
        }
      } else {
        console.log(`${indentRef}: "Existing Consignment Ref No" is disabled; delaying as a new consignment.`);
      }

      const { row: remarkRow } = await this.markFormRow(popup, 'Delay Remark');
      await this.typeRemark(remarkRow, details.remark);
    } else {
      const remarkField = await this.markFormRow(popup, 'Cancellation Remark');
      formFrame = remarkField.frame;
      await this.typeRemark(remarkField.row, details.remark);
    }

    // "Value date cannot be a past date": the app can refuse today's date (e.g. after its daily cut-off time).
    // The window stays open, so move the Value Date to the next working day and submit again (up to 3 times).
    for (let daysAhead = 0; ; daysAhead++) {
      try {
        await this.submitMarkDialog(popup, formFrame, indentRef, action);
        return;
      } catch (error) {
        if (/Select Existing Consignment/i.test(String(error)) && reselectExisting && !popup.isClosed() && daysAhead < 3) {
          console.log(`${indentRef}: the app asked to select an Existing Consignment Ref No; selecting it again.`);
          await reselectExisting();
          continue;
        }
        const pastDate = /past date/i.test(String(error));
        if (!pastDate || !dateRow || !dateFrame || popup.isClosed() || daysAhead >= 3) throw error;
        console.log(`${indentRef}: the app refused the Value Date as a past date; trying the next working day.`);
        IndentPage.shiftedValueDates.add(indentRef);
        await this.setValueDateToToday(dateRow, dateFrame, indentRef, daysAhead + 1);
      }
    }
  }

  /**
   * Click Submit in the Mark as ... window and make sure it was really processed. The window is small, so the
   * Submit button can be half hidden below the fold: it is scrolled into view, and if the normal click did
   * nothing the button is clicked from script. Done = the window closed, or the app answered with a success
   * message. A validation message ("... is required") or no reaction at all is an error that says what was seen.
   */
  private async submitMarkDialog(
    popup: Page,
    formFrame: Frame,
    indentRef: string,
    action: 'Delayed' | 'Cancelled',
  ): Promise<void> {
    const submit = formFrame.getByRole('button', { name: /^\s*submit\s*$/i })
      .or(formFrame.locator('input[type="button"][value="Submit" i], input[type="submit"], button:has-text("Submit")'))
      .filter({ visible: true })
      .first();
    await expect(submit, `Submit button is missing from Mark as ${action} for "${indentRef}".`).toBeVisible();
    await expect(submit, `Submit stays disabled in Mark as ${action} for "${indentRef}" (is the remark filled?).`)
      .toBeEnabled({ timeout: 10_000 });

    const said: string[] = [];
    const onDialog = (dialog: Dialog): void => { said.push(dialog.message()); }; // the spec's handler clicks OK
    popup.on('dialog', onDialog);
    const failure = /not |fail|error|invalid|required|mandatory|please|cannot|unable|^\s*select\b/i;
    const success = /success|submitted|updated|saved|marked/i;
    const bodyText = async (): Promise<string> =>
      (await popup.locator('body').innerText({ timeout: 2_000 }).catch(() => '')).replace(/\s+/g, ' ').slice(0, 500);
    try {
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (popup.isClosed()) break;
        const seenBefore = said.length;
        await submit.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
        if (attempt === 1) {
          await submit.click({ timeout: 10_000 }).catch(() => undefined);
        } else {
          await submit.evaluate(element => (element as HTMLElement).click()).catch(() => undefined);
        }

        // Wait for the outcome of this click.
        const deadline = Date.now() + 20_000;
        while (Date.now() < deadline && !popup.isClosed()) {
          const answers = said.slice(seenBefore);
          if (answers.some(message => failure.test(message) && !success.test(message))) {
            throw new Error(
              `Mark as ${action} for "${indentRef}" was refused: ${answers.join(' | ')} | Window text: ${await bodyText()}`,
            );
          }
          if (answers.some(message => success.test(message))) {
            await sleep(2_000); // the window normally closes itself after the message
            break;
          }
          await sleep(500);
        }
        if (popup.isClosed()) break;
        if (said.slice(seenBefore).some(message => success.test(message)) || success.test(await bodyText())) {
          await popup.close().catch(() => undefined);
          break;
        }
      }
      if (!popup.isClosed()) {
        throw new Error(
          `Mark as ${action} for "${indentRef}" was not submitted: the window is still open after clicking Submit. ` +
          `App messages: ${said.join(' | ') || 'none'} | Window text: ${await bodyText()}`,
        );
      }
    } finally {
      if (!popup.isClosed()) popup.off('dialog', onDialog);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  }

  /**
   * Checker: open Pending Entries of the first candidate tab that lists the indent, then Authorize or Reject it.
   * Returns the tab it was done in.
   */
  async checkerDecision(
    indentRef: string,
    decision: 'authorize' | 'reject',
    tabs: string[],
    waitFirstMs = 0,
  ): Promise<string> {
    const pending = /^\s*Pending Entries\s*$/i;
    const tab = await this.findIndentIn(indentRef, tabs, pending, waitFirstMs);
    if (decision === 'reject') {
      await this.rejectIndentRow(indentRef);
      await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
      return tab;
    }
    try {
      await this.authorizeIndentRow(indentRef);
    } catch (error) {
      if (!(error instanceof AuthorizeNotAppliedError)) throw error;
      // The first tab listed the record but its Authorize did nothing (the app still says "success"). The same
      // entry may be authorized from the other candidate tab (e.g. Indents Delayed): look there, once and quickly.
      const tried: string[] = [];
      for (const other of tabs.filter(candidate => candidate !== tab)) {
        try {
          await this.findIndentIn(indentRef, [other], pending, 0, true);
          await this.authorizeIndentRow(indentRef);
          console.log(`Authorize of "${indentRef}" did nothing in ${tab}; it worked from ${other}.`);
          await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
          return other;
        } catch (fallbackError) {
          if (!(fallbackError instanceof RecordNotFoundError || fallbackError instanceof AuthorizeNotAppliedError)) throw fallbackError;
          tried.push(`${other}: ${fallbackError instanceof RecordNotFoundError ? 'not listed in Pending Entries' : 'Authorize did nothing'}`);
        }
      }
      throw new AuthorizeNotAppliedError(`${error.message} | Other tabs tried: ${tried.join('; ') || 'none'}`);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    return tab;
  }

  /** Control for `verb` (Reject / Accept ...) in a record's row: a link, a button or an icon with that title. */
  private rowControl(row: Locator, verb: RegExp, verbText: string): Locator {
    return row.getByRole('link', { name: verb })
      .or(row.getByRole('button', { name: verb }))
      .or(row.locator(
        `a[title*="${verbText}" i], a:has(img[title*="${verbText}" i]), a:has(img[alt*="${verbText}" i]), ` +
        `input[type="button"][value*="${verbText}" i], input[type="image"][alt*="${verbText}" i]`,
      ))
      .first();
  }

  /**
   * Do `verb` on a listed record: the control in its row when there is one, otherwise tick the row and use
   * the list's button of that name. Asks for / answers a remark when the app wants one.
   */
  private async actOnRow(
    indentRef: string,
    verb: RegExp,
    verbText: string,
    what: string,
    expectSuccess = true, // false for actions that only show a confirm popup (Accept Rejection): no 15s wait for a success popup
    doneAfter?: RegExp, // URL of the request that ends the action (Accept Rejection: acceptReject)
  ): Promise<string> {
    const row = this.rowFor(this.tabList, indentRef);
    const control = this.rowControl(row, verb, verbText);
    if (await control.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false)) {
      return this.clickAndAnswerRemarks(control, what, expectSuccess, row, doneAfter);
    }
    const checkbox = row.getByRole('checkbox').first();
    const button = this.tabList.getByRole('button', { name: new RegExp(`^\\s*${verbText}(\\s+Rejection)?\\s*$`, 'i') }).first();
    if (await checkbox.isVisible().catch(() => false) && await button.isVisible().catch(() => false)) {
      await this.tickRow(checkbox, `indent "${indentRef}"`);
      return this.clickAndAnswerRemarks(button, what, expectSuccess, undefined, doneAfter);
    }
    throw new RecordNotFoundError(`No ${verbText} control found for indent "${indentRef}".`);
  }

  /** Checker: Reject the (already searched) Pending Entry. */
  async rejectIndentRow(indentRef: string): Promise<string> {
    const reports: string[] = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const report = await this.actOnRow(
        indentRef,
        /reject/i,
        'Reject',
        `Reject of indent "${indentRef}"`,
        true,
        /[?&]method=reject(&|$)/i,
      );
      reports.push(`attempt ${attempt}: ${report.slice(0, 400)}`);

      try {
        await this.searchIndent(indentRef, true);
      } catch (error) {
        if (error instanceof RecordNotFoundError) return reports.join(' || ');
        throw error;
      }

      if (!(await this.rowFor(this.tabList, indentRef).isVisible().catch(() => false))) {
        return reports.join(' || ');
      }
      if (attempt < 3) {
        console.log(`Reject of indent "${indentRef}" left it in Pending Entries (attempt ${attempt} of 3); retrying.`);
      }
    }

    throw new Error(
      `Indent "${indentRef}" is still in Pending Entries after 3 Reject attempts; it was NOT rejected ` +
      `(${reports.join(' || ')}).`,
    );
  }

  /**
   * Maker: Rejected Entries > Accept Rejection of the first candidate tab that lists the indent.
   * Returns the tab it was done in.
   */
  async acceptRejection(indentRef: string, tabs: string[]): Promise<string> {
    const tab = await this.findIndentIn(indentRef, tabs, /^\s*Rejected Entries\s*$/i);
    // Accept Rejection only shows a confirm popup (no success message), so do not wait for one. DealPro polls the
    // server every second, so 'networkidle' rarely settles: keep that wait short.
    await this.actOnRow(indentRef, /accept/i, 'Accept', `Accept Rejection of indent "${indentRef}"`, false, /method=acceptReject/i);
    await this.page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
    return tab;
  }

  /**
   * Maker: Indents In Process > search > tick > Custom Clearance form > fill > Submit.
   * Document numbers must not repeat between indents, so each ends with the indent's serial number.
   * Returns the consignment ref shown on the row ("(not shown)" when the grid does not show one).
   */
  async submitCustomClearance(
    indentRef: string,
    data: ClearanceRow,
    day: number,
    beforeSubmit?: (popup: Page) => Promise<void>,
  ): Promise<string> {
    await this.openIndentsInProcess();
    await this.searchIndent(indentRef);
    const rowText = await this.rowFor(this.tabList, indentRef).innerText();
    const consignment = rowText.match(CONSIGNMENT_REF)?.[0] ?? '(not shown)';
    const popup = await this.openCustomClearanceForm(data.selectId, indentRef);
    const serial = indentRef.slice(-5);
    await this.fillCustomClearance(
      popup,
      {
        ...data,
        billEntryNumber: `${data.billEntryNumber}${serial}`,
        transportDocNumber: `${data.transportDocNumber}${serial}`,
        invoiceNumber: `${data.invoiceNumber}${serial}`,
      },
      day,
      beforeSubmit ? () => beforeSubmit(popup) : undefined,
    );
    await sleep(8_000); // give the save time to finish before this user is logged out
    return consignment;
  }

  /**
   * Dealer Queue: Reject the given indents. Every other listed record is Accepted, because Submit only enables
   * once every listed record is accepted or rejected. Then Refresh > select all > Submit.
   */
  async rejectInDealerQueue(rejectRefs: string[]): Promise<void> {
    if (rejectRefs.length === 0) throw new Error('No Dealer Queue Indent Ref Nos were provided to reject.');
    const seenDialogs: string[] = [];
    const recordDialog = (d: Dialog): void => { seenDialogs.push(d.message()); };
    this.page.on('dialog', recordDialog);
    const isRejected = (rowText: string): boolean => rejectRefs.some(ref => rowText.includes(ref));
    const refreshButton = () => this.inFrames(f => f.getByRole('button', { name: 'Refresh' }), 'Dealer Queue Refresh button');
    const submitButton = () => this.inFrames(f => f.getByRole('button', { name: 'Submit' }), 'Dealer Queue Submit button');
    let enabled = false;
    try {
      for (let attempt = 1; attempt <= 3 && !enabled; attempt++) {
        const rowTexts = await this.readDealerQueueRowTexts();
        if (!rowTexts.some(isRejected)) {
          throw new RecordNotFoundError(`${rejectRefs.join(', ')} is not listed in the Dealer Queue.`);
        }
        const hasOthers = rowTexts.some(text => !isRejected(text));
        await this.decideDealerQueueRows(isRejected, 'Reject');
        // Submitting the reason is the rejection: when the indent has left the Dealer Queue, it is done.
        const stillQueued = await this.readDealerQueueRowTexts().then(texts => texts.some(isRejected), () => false);
        if (!stillQueued) {
          console.log(`Dealer Queue: ${rejectRefs.join(', ')} left the queue after the Reject Reason was submitted.`);
          return;
        }
        if (hasOthers) await this.decideDealerQueueRows(text => !isRejected(text), 'Accept').catch(() => undefined);

        await (await refreshButton()).click();
        const rowsBack = await this.findFrame(f => f.locator(this.queueRowSelector), 'Dealer Queue rows', 5_000).then(
          () => true,
          () => false,
        );
        if (!rowsBack) await this.loadDealerQueueRows().catch(() => undefined);
        await this.selectAllDealerQueueRows().catch(() => 0);

        enabled = await (await submitButton()).isEnabled().catch(() => false);
        if (!enabled) {
          enabled = await expect(await submitButton()).toBeEnabled({ timeout: 8_000 }).then(() => true, () => false);
        }
        if (!enabled) console.log(`Dealer Queue reject attempt ${attempt}: Submit still disabled. Popups: ${seenDialogs.join(' | ') || 'none'}`);
      }
    } finally {
      this.page.off('dialog', recordDialog);
    }
    const submit = await submitButton();
    await expect(
      submit,
      `Submit stayed disabled after Reject, Refresh and select all. Popups seen: ${seenDialogs.join(' | ') || 'none'}`,
    ).toBeEnabled({ timeout: 5_000 });
    await submit.click();
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  }

  /** Dealer Queue: tick exactly the rows `wants` selects (untick the rest) and click Accept or Reject. */
  private async decideDealerQueueRows(wants: (rowText: string) => boolean, button: 'Accept' | 'Reject'): Promise<number> {
    await this.readDealerQueueRowTexts(); // wait until the grid has settled
    let count = 0;
    await expect(async () => {
      const frame = await this.findFrame(f => f.locator(this.queueRowSelector), 'Dealer Queue rows', 5_000);
      const boxes = frame.locator(this.queueRowSelector);
      const texts = await boxes.evaluateAll(items =>
        items.map(item => (item.closest('tr')?.textContent ?? '').replace(/\s+/g, ' ').trim()),
      );
      count = 0;
      for (let i = 0; i < texts.length; i++) {
        const box = boxes.nth(i);
        if (wants(texts[i])) {
          count++;
          if (!(await box.isChecked())) await box.check();
        } else if (await box.isChecked()) {
          await box.uncheck();
        }
      }
      const checked = await boxes.evaluateAll(items => items.map(item => (item as HTMLInputElement).checked));
      expect(
        checked.every((isChecked, i) => isChecked === wants(texts[i])),
        `The wrong Dealer Queue rows are ticked for ${button}.`,
      ).toBe(true);
    }).toPass({ timeout: 30_000, intervals: [500, 1_000] });
    if (count === 0) throw new Error(`There is no Dealer Queue row to ${button}.`);

    const confirmed = this.page
      .waitForEvent('dialog', { timeout: 30_000, predicate: d => /success|accepted|rejected|authori[sz]ed/i.test(d.message()) })
      .then(() => true, () => false);
    await (await this.inFrames(
      f => f.getByRole('button', { name: new RegExp(`^\\s*${button}\\s*$`, 'i') }),
      `Dealer Queue ${button} button`,
    )).click();
    // Reject opens a "Reject Reason" layer (#rejectModal) that covers the page: the reason must be typed and
    // submitted there, otherwise every later click (Refresh ...) is blocked by it.
    if (button === 'Reject' && !(await this.answerRejectModal())) {
      throw new Error('Dealer Queue Reject did not open the "Reject Reason" window, or it could not be submitted.');
    }
    if (!(await confirmed)) await this.page.waitForLoadState('networkidle').catch(() => undefined);
    await this.page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
    await this.readDealerQueueRowTexts().catch(() => undefined); // let the grid settle
    return count;
  }

  /**
   * Fill the "Reject Reason" layer of the Dealer Queue and click ITS Submit (the grid has a Submit of its own).
   * The layer (#rejectModal) may hold its textarea directly or in a frame of its own, so the box is looked for in every
   * frame of every window, and the Submit used is the nearest one around that box.
   */
  private async answerRejectModal(timeout = 15_000): Promise<boolean> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      for (const openPage of this.page.context().pages()) {
        if (openPage.isClosed()) continue;
        for (const frame of openPage.frames()) {
          if (frame.isDetached()) continue;
          const box = frame.locator('textarea:visible').first();
          if (!(await box.isVisible().catch(() => false))) continue;
          if (!(await box.fill(TEST_REMARK, { timeout: 3_000 }).then(() => true, () => false))) continue;
          await box.dispatchEvent('keyup').catch(() => undefined);
          await box.dispatchEvent('change').catch(() => undefined);
          const aroundBox = box.locator(
            'xpath=ancestor::*[.//input[contains(@value,"Submit")] or .//button[contains(normalize-space(.),"Submit")]][1]',
          );
          const submit = aroundBox.locator('input[value*="Submit" i], button:has-text("Submit")')
            .filter({ visible: true })
            .first()
            .or(frame.locator('#rejectModal').locator('input[value*="Submit" i], button:has-text("Submit")').first());
          await submit.click({ timeout: 5_000 });
          await box.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => undefined);
          return true;
        }
      }
      await sleep(300);
    }
    // Say what the screen really holds, so the next fix is not a guess.
    const seen: string[] = [];
    for (const openPage of this.page.context().pages()) {
      for (const frame of openPage.frames()) {
        if (frame.isDetached()) continue;
        const textareas = await frame.locator('textarea').count().catch(() => 0);
        const modal = await frame.locator('#rejectModal').evaluateAll(
          items => items.map(item => (item as HTMLElement).outerHTML.replace(/\s+/g, ' ').slice(0, 500)),
        ).catch(() => [] as string[]);
        if (textareas || modal.length) seen.push(`${frame.url().slice(-60)} textareas=${textareas} modal=${modal.join(' ')}`);
      }
    }
    console.log(`Reject Reason window not usable. Frames: ${seen.join(' || ') || 'none with a textarea or #rejectModal'}`);
    return false;
  }
}

/* ------------------------------------------------------------------ */

export class StockPage extends DealProBase {
  /**
   * Destination Authorization-Indent only offers these filters: Consignment Ref Number, Currency,
   * Quantity, Denomination (no Indent Ref No), so this screen is searched by Consignment Ref Number.
   */
  async authorizeDestination(
    consignmentRef: string,
    options: { strict?: boolean; tries?: number } = {},
  ): Promise<'authorized' | 'already-authorized'> {
    if (!CONSIGNMENT_REF.test(consignmentRef)) {
      throw new Error(`Destination Authorization-Indent requires a Consignment Ref No, received "${consignmentRef}".`);
    }
    const said: string[] = [];
    const onDialog = (dialog: Dialog): void => { said.push(dialog.message()); };
    this.page.on('dialog', onDialog);
    // Every row of the consignment, and its Authorize link. The cell reads "View / Authorize / Reject" and the
    // slash belongs to the link text ("Authorize /"), so an exact "Authorize" name never matches: match the word.
    const rowsOf = (frame: Frame): Locator => frame.locator('tr:not(:has(tr))').filter({ hasText: consignmentRef });
    const authorizeIn = (frame: Frame): Locator => rowsOf(frame)
      .locator('a')
      .filter({ hasText: /^\s*Authori[sz]e\b/i })
      .first();
    try {
      // The record can take a moment to arrive here after the Indents Inwarded authorization, and the list can
      // re-render under us: open it again and look again instead of failing on the first miss.
      const tries = options.strict ? (options.tries ?? 4) : 1;
      let authorize: Locator | undefined;
      let listed = false;
      for (let tryNo = 1; tryNo <= tries && !authorize; tryNo++) {
        try {
          const frame = await this.findDestinationFrame(consignmentRef);
          listed = true;
          const link = authorizeIn(frame);
          if (await link.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false)) authorize = link;
        } catch (error) {
          if (!(error instanceof RecordNotFoundError)) throw error;
        }
        if (!authorize && tryNo < tries) await sleep(5_000);
      }
      if (!authorize) {
        if (!listed && !options.strict) return 'already-authorized';
        const shown = await this.destinationListedConsignments();
        throw new RecordNotFoundError(
          listed
            ? `No Authorize link found for Consignment Ref No "${consignmentRef}" in Destination Authorization-Indent.`
            : `Consignment "${consignmentRef}" is not listed in Destination Authorization-Indent, so it was NOT authorized ` +
              `(the list shows: ${shown.join(', ') || 'nothing'}).`,
        );
      }

      const report = await this.clickAndWaitForServer(authorize, `Destination authorization of "${consignmentRef}"`, true);

      // The success popup is the end of the action: move straight on, no second search of the list.
      if (!report.includes('NO success popup was seen')) return 'authorized';

      if (options.strict) {
        // It must be gone from the pending list now; if it is still there nothing was authorized.
        const stillThere = await this.findDestinationFrame(consignmentRef, 8_000)
          .then(frame => authorizeIn(frame).isVisible().catch(() => false), () => false);
        if (stillThere) {
          throw new Error(
            `Consignment "${consignmentRef}" is still pending in Destination Authorization-Indent after Authorize ` +
            `(app messages: ${said.join(' | ') || 'none'}). The same user may not be allowed to authorize it: ` +
            'set STOCK_AUTH_USER / STOCK_AUTH_PASSWORD for a different authorizer.',
          );
        }
      }
      return 'authorized';
    } finally {
      this.page.off('dialog', onDialog);
    }
  }

  /** Open Destination Authorization-Indent and return the frame that lists the consignment (listed directly, else searched). */
  private async findDestinationFrame(consignmentRef: string, listedWait = 5_000): Promise<Frame> {
    await this.openMenu('Transactions', 'Stock');
    // Two links match "Destination Authorization": #destauth and #destauthIndent
    // ("Destination Authorization-Indent"). Indents are authorized through the second one.
    await this.content.locator('#destauthIndent').click();
    // The list is short and shown right away: use it as it is before touching the search filters.
    const listed = await this.findFrame(
      frame => frame.locator('tr:not(:has(tr))').filter({ hasText: consignmentRef }),
      `row of "${consignmentRef}" in Destination Authorization-Indent`,
      listedWait,
    ).catch(() => undefined);
    if (listed) return listed;
    return this.searchInTab(consignmentRef, 'Consignment'); // RecordNotFoundError when absent
  }

  /** Consignment refs listed in Destination Authorization-Indent right now (for error messages). */
  private async destinationListedConsignments(): Promise<string[]> {
    await this.openMenu('Transactions', 'Stock');
    await this.content.locator('#destauthIndent').click();
    await this.page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
    const refs = new Set<string>();
    for (const frame of this.page.frames()) {
      if (frame.isDetached()) continue;
      const text = await frame.locator('body').innerText({ timeout: 2_000 }).catch(() => '');
      for (const ref of text.match(new RegExp(CONSIGNMENT_REF.source, 'g')) ?? []) refs.add(ref);
    }
    return [...refs];
  }

  /** Destination Authorization-Indent > Reject (asks for / answers a remark when the app wants one). */
  async rejectDestination(consignmentRef: string): Promise<void> {
    if (!CONSIGNMENT_REF.test(consignmentRef)) {
      throw new Error(`Destination Authorization-Indent requires a Consignment Ref No, received "${consignmentRef}".`);
    }
    // Same lookup as authorizeDestination: use the list as it is first (the record is shown right away),
    // and only search by Consignment Ref Number when it is not listed. Searching first returned
    // "No Records Found" even though the row was in the list.
    const resultsFrame = await this.findDestinationFrame(consignmentRef, 10_000);
    const row = this.rowFor(resultsFrame, consignmentRef).filter({ visible: true }).first();
    const reject = row.locator('a').filter({ hasText: /^\s*Reject\b/i })
      .or(row.locator('a[title*="Reject" i], a:has(img[title*="Reject" i]), a:has(img[alt*="Reject" i])'))
      .first();
    await expect(reject, `No Reject link found for Consignment Ref No "${consignmentRef}".`).toBeVisible();
    const report = await this.clickAndAnswerRemarks(reject, `Destination rejection of "${consignmentRef}"`, true, row);
    // The app answers a refused Reject with an alert too, so "an action ran" is not "the consignment was rejected":
    // only a success message counts (e.g. "Consignment Rejected Successfully").
    const said = [...report.matchAll(/popup message: ([^;]+)/g)].map(match => match[1].trim());
    if (!said.some(message => /success/i.test(message) && !/\bnot\b|cannot|unable|fail|error/i.test(message))) {
      const hint = said.some(message => /value date/i.test(message))
        ? ' The consignment\'s Value Date is later than today (Mark as Delayed moves it to the next working day when the app ' +
          'refuses today as a past date, e.g. after its cut-off time), and the app only rejects a consignment whose Value Date ' +
          'is today or earlier. Run this scenario earlier in the day.'
        : '';
      throw new Error(
        `Destination rejection of "${consignmentRef}" was NOT done. App messages: ${said.join(' | ') || 'none'}.${hint}`,
      );
    }
  }

  async viewCnStockInHand(branch: string, ccy: string): Promise<void> {
    await this.openMenu('Stock');
    await this.content.getByRole('link', { name: 'CN Stock InHand' }).click();
    const row = this.tabList.getByRole('row').filter({ hasText: branch }).filter({ hasText: ccy }).first();
    const popup = await this.openPopup(() => row.locator('a').first().click());
    await popup.getByRole('button', { name: 'Close' }).click();
  }
}

/* ------------------------------------------------------------------ */

export class ScfPage extends DealProBase {
  /** "Indents Accepted" is a tab of the content frame (a sibling of "SCF"), not a link inside the SCF list. */
  async openIndentsAccepted(): Promise<void> {
    await this.openMenu('Indent Management', 'Treasury Indent');
    await this.content.getByRole('link', { name: 'Indents Accepted' }).click();
  }

  /** Treasury Indent > SCF tab: "Supplier Cash Flow :: Authorized List". */
  async openScf(): Promise<void> {
    await this.openMenu('Indent Management', 'Treasury Indent');
    await this.content.getByRole('link', { name: 'SCF', exact: true }).click();
    await this.findFrame(f => f.getByText(/Supplier Cash Flow/i), 'the SCF "Supplier Cash Flow" list');
  }

  /** SCF filters: Consignment Ref No. + Fetch Data (the SCF grid has no Indent Ref No column). */
  async searchConsignment(consignmentRef: string): Promise<void> {
    await this.searchInTab(consignmentRef, 'Consignment');
  }

  async editPremiaAndFlowDeal(premia: string, usdFcyRate: string, consignmentRef: string): Promise<void> {
    const row = this.rowFor(this.tabList, consignmentRef);
    await row.getByRole('link', { name: /View/i }).or(row.locator('a').first()).first().click();
    await this.switchMod.getByRole('link', { name: /show/i }).click();
    await this.tabList.getByRole('link', { name: 'Edit' }).click();
    const premiaBox = this.tabList.locator('[id="Premia(%)1"]');
    if (await expect(premiaBox).toBeEnabled({ timeout: 8_000 }).then(() => true, () => false)) {
      await premiaBox.fill(premia);
      await premiaBox.press('Tab'); // fire the app's change handling
    } else {
      // The app locks Premia(%) on some deals. That is fine when it already holds the wanted value ("6.00%" = 6).
      const current = Number.parseFloat((await premiaBox.inputValue()).replace('%', ''));
      if (Number.isNaN(current) || Math.abs(current - Number.parseFloat(premia)) > 1e-9) {
        throw new Error(
          `SCF ${consignmentRef}: Premia(%) is locked at "${await premiaBox.inputValue()}" and cannot be changed to "${premia}".`,
        );
      }
      console.log(`SCF ${consignmentRef}: Premia(%) is locked at ${current}%, which is the wanted value; continuing.`);
    }
    await this.fillUsdFcyRate(usdFcyRate, consignmentRef);
    await this.tabList.getByRole('link', { name: 'Save' }).click();
    await this.tabList.getByRole('button', { name: 'Flow Deal' }).click();
  }

  /**
   * The SCF edit screen does not always have a USD/FCY Rate (it is a Non-NOSTRO value). Fill it when the
   * field is there, carry on when the screen never mentions it, and stop when it is mentioned but the
   * box cannot be identified (saving without a required rate would be wrong).
   */
  private async fillUsdFcyRate(rate: string, consignmentRef: string): Promise<void> {
    const field = this.tabList
      .locator('input[name*="usd" i][name*="fcy" i]:visible, input[id*="usd" i][id*="fcy" i]:visible')
      .or(this.tabList.getByLabel(/USD\s*\/?\s*FCY\s*Rate/i))
      .first();
    if (await field.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false)) {
      // The app can enable the box shortly after the Premia value changes; if it stays disabled, skip it.
      const enabled = await expect(field).toBeEnabled({ timeout: 5_000 }).then(() => true, () => false);
      if (!enabled) {
        console.log(`SCF ${consignmentRef}: USD/FCY Rate is disabled on this deal; continuing without it.`);
        return;
      }
      if (!rate.trim()) throw new Error(`SCF ${consignmentRef} asks for a USD/FCY Rate: set USD_FCY_RATE in .env.`);
      await field.fill(rate);
      return;
    }
    const body = this.tabList.locator('body');
    if (!/USD\s*\/?\s*FCY/i.test(await body.innerText())) {
      console.log(`SCF ${consignmentRef}: no USD/FCY Rate on this screen; continuing without it.`);
      return;
    }
    const inputs = await body.locator('input:visible').evaluateAll(
      items => items.map(item => `${item.getAttribute('name')}|${item.id}`),
    );
    throw new Error(
      `SCF ${consignmentRef} shows USD/FCY but its box was not recognised. Inputs (name|id): ${inputs.join(', ')}`,
    );
  }

  async openOrderBooking(): Promise<void> {
    await this.openMenu('Transactions', 'Order Booking');
  }
}
