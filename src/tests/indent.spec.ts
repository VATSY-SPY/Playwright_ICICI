import { test, expect, BrowserContext, Page } from 'playwright/test';
import { CONSIGNMENT_REF, IndentPage, LoginPage, RecordNotFoundError, ScfPage, StockPage, TEST_REMARK } from '../pages/Indent.pages';
import { clearance, indents, settings, users, UserRow } from '../utils/IndenttestData';
import { indentFor, LIST, Scenario, selectedScenarios, Step, TAB } from '../utils/IndentScenarios';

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
const cfg = settings();
const BASE_URL = ENV.BASE_URL?.trim() || cfg.baseUrl?.trim() || '';
const legacyStartFromDealerQueue = ENV.START_FROM_DEALER_QUEUE === 'true';
const legacyStartFromPendingEntries = ENV.START_FROM_PENDING_ENTRIES === 'true';
const START_STAGES = [
  'creation',
  'dealer_queue',
  'pending_entries',
  'indents_in_process',
  'indents_inwarded',
  'custom_clearance',
  'indents_accepted',
  'scf',
] as const;
type StartStage = typeof START_STAGES[number];
const requestedStartStage = ENV.START_FROM_STAGE?.trim().toLowerCase() ||
  (legacyStartFromPendingEntries ? 'pending_entries' :
    legacyStartFromDealerQueue ? 'dealer_queue' : 'creation');
const normalizedStartStage = requestedStartStage.replace(/[_-]+/g, ' ');
const startStageAliases: Record<string, StartStage> = {
  indent: 'pending_entries',
  'pending entries': 'pending_entries',
  'indent pendingentries': 'pending_entries',
  'indent pending entries': 'pending_entries',
  'dealer queue': 'dealer_queue',
  'indents in process': 'indents_in_process',
  'indentinprocess pendingentries': 'indents_in_process',
  'indents inprocess pendingentries': 'indents_in_process',
  'indents inwarded': 'indents_inwarded',
  'custom clearance': 'custom_clearance',
  'customclearance pendingentries': 'custom_clearance',
  'indents accepted': 'indents_accepted',
};
const START_FROM_STAGE = START_STAGES.find(stage => stage === requestedStartStage) ??
  startStageAliases[normalizedStartStage];
const splitRefs = (value?: string): string[] =>
  [...new Set((value ?? '').split(/[,\s;]+/).map(ref => ref.trim().replace(/^['"]+|['"]+$/g, '')).filter(Boolean))];
const INDENT_REF = /^\d{6}IND\d+$/i;
const pendingIndentRefs = splitRefs(
  ENV.INDENT_PENDING_ENTRIES_REFS?.trim()
    ? ENV.INDENT_PENDING_ENTRIES_REFS
    : ENV.PENDING_INDENT_REFS?.trim()
      ? ENV.PENDING_INDENT_REFS
      : ENV.START_INDENT_REFS,
);
const stageSpecificRefsKey = START_FROM_STAGE === 'indents_in_process'
  ? 'INDENTINPROCESS_PENDING_ENTRIES_REFS'
  : START_FROM_STAGE === 'custom_clearance'
    ? 'CUSTOMCLEARANCE_PENDING_ENTRIES_REFS'
    : undefined;
const stageSpecificRefs = stageSpecificRefsKey ? ENV[stageSpecificRefsKey] : undefined;
// Every tab is searched by Indent Ref No. START_CONSIGNMENT_REFS is kept as a legacy alias and
// now also expects Indent Ref Nos (e.g. 000000IND00001).
const startIndentRefs = splitRefs(
  stageSpecificRefs?.trim()
    ? stageSpecificRefs
    : [ENV.START_INDENT_REFS, ENV.START_CONSIGNMENT_REFS].filter(Boolean).join(','),
);
const indentRows = indents();
const userByRole = Object.fromEntries(users().map(user => [user.role, user])) as Record<string, UserRow>;
const dealer: UserRow = {
  role: 'dealer',
  loginId: ENV.NSDEALER1_USER ?? '',
  password: ENV.NSDEALER1_PASSWORD ?? '',
};
const creator: UserRow = {
  ...userByRole.creator,
  loginId: ENV.DEALPRO_CHECKER_USER ?? userByRole.creator.loginId,
  password: ENV.DEALPRO_CHECKER_PASS ?? userByRole.creator.password,
};
const manager: UserRow = {
  ...userByRole.manager,
  loginId: ENV.DEALPRO_USER ?? userByRole.manager.loginId,
  password: ENV.DEALPRO_PASS ?? userByRole.manager.password,
};
// When stock authorization credentials are configured, destination steps use that account; otherwise they use the manager.
const stockAuthorizer: UserRow | undefined = ENV.STOCK_AUTH_PASSWORD
  ? { role: 'stock', loginId: ENV.STOCK_AUTH_USER ?? '', password: ENV.STOCK_AUTH_PASSWORD }
  : undefined;
const assertLoginConfigured = (user: UserRow): void => {
  if (!BASE_URL) throw new Error('Set BASE_URL in your local .env file or settings.csv before running this workflow.');
  if (!user.loginId?.trim() || !user.password?.trim()) {
    throw new Error(`Set the ${user.role} login ID and password in your local .env before running this workflow.`);
  }
};
const clearanceByStage = Object.fromEntries(clearance().map(row => [row.stage, row]));
const runDate = new Date();
const today = runDate.getDate();
const dialogs: string[] = [];

// Playwright's default actionTimeout is 0 (wait forever), so a wrong locator hangs until the
// whole test timeout. Fail fast instead.
test.use({ actionTimeout: 15_000, navigationTimeout: 30_000 });

/** Every browser popup is answered with OK; a prompt() (e.g. for a remark) gets a remark typed into it. */
const attachDialogHandler = (popup: Page): void => {
  popup.on('dialog', async dialog => {
    dialogs.push(dialog.message());
    console.log(`Dialog [${dialog.type()}]: ${dialog.message()}`);
    await (dialog.type() === 'prompt' ? dialog.accept(TEST_REMARK) : dialog.accept()).catch(() => undefined);
  });
};
test.describe('Treasury Indent workflow', () => {
  // One workflow test that resumes from START_FROM_STAGE: later steps need the earlier ones.
  test.describe.configure({ mode: 'serial', timeout: 600_000 });

  let context: BrowserContext;
  let page: Page;
  let login: LoginPage;
  let indent: IndentPage;
  let stock: StockPage;
  let scf: ScfPage;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext();
    context.on('page', attachDialogHandler);
  });

  test.afterAll(async () => {
    await context.close();
  });

  const loginAs = async (user: UserRow): Promise<void> => {
    assertLoginConfigured(user);
    const loginPage = await context.newPage();
    await loginPage.goto(BASE_URL);
    page = await new LoginPage(loginPage).login(user);
    login = new LoginPage(page);
    indent = new IndentPage(page);
    stock = new StockPage(page);
    scf = new ScfPage(page);
  };

  const logout = async (): Promise<void> => {
    await login.logout(BASE_URL);
    await Promise.all(context.pages().map(openPage => openPage.close()));
  };

  test('Completes indent clearance, authorization, destination stock, and SCF', async () => {
    if (ENV.SCENARIO_FILTER?.trim() || ENV.SCENARIO_GROUP?.trim()) {
      test.skip(true, 'SCENARIO_FILTER/SCENARIO_GROUP selects the workflow-scenario suite.');
    }
    if (!START_FROM_STAGE) {
      throw new Error(
        `Invalid START_FROM_STAGE "${requestedStartStage}". Choose one of: ${START_STAGES.join(', ')}.`,
      );
    }
    if (!ENV.START_FROM_STAGE?.trim() && legacyStartFromDealerQueue && legacyStartFromPendingEntries) {
      throw new Error('Set only one of START_FROM_DEALER_QUEUE or START_FROM_PENDING_ENTRIES to true.');
    }
    console.log(`Indent workflow start: ${START_FROM_STAGE}`);

    const startsAtOrBefore = (stage: StartStage): boolean =>
      START_STAGES.indexOf(START_FROM_STAGE) <= START_STAGES.indexOf(stage);
    if (START_FROM_STAGE === 'pending_entries' && pendingIndentRefs.length === 0) {
      throw new Error(
        'Set INDENT_PENDING_ENTRIES_REFS (or PENDING_INDENT_REFS) to one or more comma-separated Indent Ref Nos.',
      );
    }
    const invalidIndentRefs = START_FROM_STAGE === 'pending_entries'
      ? pendingIndentRefs.filter(ref => !INDENT_REF.test(ref))
      : [];
    if (invalidIndentRefs.length > 0) {
      throw new Error(`Invalid PENDING_INDENT_REFS value(s): ${invalidIndentRefs.join(', ')}.`);
    }
    const needsStartRefs = START_FROM_STAGE !== 'creation' && START_FROM_STAGE !== 'dealer_queue' &&
      START_FROM_STAGE !== 'pending_entries';
    if (needsStartRefs && startIndentRefs.length === 0) {
      throw new Error(
        `Set ${stageSpecificRefsKey ?? 'START_INDENT_REFS'} to one or more comma-separated Indent Ref Nos.`,
      );
    }
    const invalidStartRefs = needsStartRefs ? startIndentRefs.filter(ref => !INDENT_REF.test(ref)) : [];
    if (invalidStartRefs.length > 0) {
      throw new Error(
        `Invalid ${stageSpecificRefsKey ?? 'START_INDENT_REFS'} value(s): ${invalidStartRefs.join(', ')}. ` +
        'Use Indent Ref Nos such as 000000IND00001.',
      );
    }
    if (START_FROM_STAGE === 'creation' && !dealer.password) {
      throw new Error('Set NSDEALER1_PASSWORD in your local .env or shell environment before running this workflow.');
    }
    if (indentRows.some(row => /non[- ]?nostro/i.test(row.nostro)) && !ENV.USD_FCY_RATE?.trim()) {
      throw new Error('Set USD_FCY_RATE in your local .env or shell environment for Non-NOSTRO indents.');
    }

    let consignmentRefs: string[] = []; // informational only: tabs are searched by Indent Ref No
    const indentRefs: string[] = [];
    let workIndentRefs: string[] = []; // the Indent Ref Nos processed by every later stage

    if (START_FROM_STAGE === 'creation') {
      await test.step('Dealer creates and submits configured indents', async () => {
        await loginAs(dealer);
        await indent.openUploadIndents();

        for (const row of indentRows) {
          await test.step(`Add indent for ${row.locationName} (${row.ccy} ${row.amount})`, async () => {
            indentRefs.push(await indent.addIndent(row, today));
          });
        }

        await indent.submit();
        await logout();
      });
    }

    if (START_FROM_STAGE === 'creation' || START_FROM_STAGE === 'dealer_queue') {
      await test.step('Checker accepts from Dealer Queue and authorizes pending indents', async () => {
        await loginAs(creator);
        await indent.openDealerQueue();
        // Every indent waiting in the Dealer Queue: select all > Accept > Refresh > select all > Submit.
        const queueIndentRefs = await indent.dealerQueueIndentRefs();
        console.log(`Dealer Queue indents: ${queueIndentRefs.join(', ')}`);
        indentRefs.push(...queueIndentRefs);
        const accepted = await indent.acceptInDealerQueue(indentRefs);
        consignmentRefs = accepted.consignmentRefs;
        workIndentRefs = [...new Set(accepted.indentRefs)];
        console.log(`Indent Ref Nos used for all later tabs: ${workIndentRefs.join(', ')}`);
        console.log(`Generated consignment references: ${consignmentRefs.join(', ')}`);
        await indent.authorizeIndents(accepted.indentRefs);
        await logout();
      });
    } else if (START_FROM_STAGE === 'pending_entries') {
      await test.step('Checker authorizes configured Pending Entries', async () => {
        await loginAs(creator);
        indentRefs.push(...pendingIndentRefs);
        consignmentRefs = await indent.authorizeIndents(indentRefs);
        workIndentRefs = [...new Set(indentRefs)];
        console.log(`Pending Indent Ref Nos: ${workIndentRefs.join(', ')}`);
        console.log(`Generated consignment references: ${consignmentRefs.join(', ') || '(not shown)'}`);
        await logout();
      });
    } else {
      workIndentRefs = startIndentRefs;
    }

    // Each indent runs through the WHOLE workflow before the next one starts. Indents can be waiting in
    // different tabs, so every step is tried in order and a step with nothing pending is passed over.
    // Indents Inwarded is the check that the indent really got through.
    test.setTimeout(900_000 * (workIndentRefs.length + 1));

    let sessionUser: string | undefined;
    const endSession = async (): Promise<void> => {
      if (!sessionUser) return;
      sessionUser = undefined;
      try {
        await logout();
      } catch (error) {
        console.log(`Logout failed: ${error}`);
        await Promise.all(context.pages().map(openPage => openPage.close()));
      }
    };
    const useSession = async (user: UserRow): Promise<void> => {
      if (sessionUser === user.loginId && !page.isClosed()) return;
      await endSession();
      await loginAs(user);
      sessionUser = user.loginId;
    };

    // After an authorization, check that the indent has left Pending Entries.
    const warnings: string[] = [];
    const confirmAuthorized = async (indentRef: string, openList: () => Promise<void>, log: string): Promise<void> => {
      if (page.isClosed()) {
        console.log(`${indentRef}: the DealPro window closed after Authorize; logging in again to check.`);
        sessionUser = undefined;
        await Promise.all(context.pages().map(openPage => openPage.close()));
        await useSession(creator);
      }
      for (let tryNo = 1; tryNo <= 3; tryNo++) {
        await indent.openTreasuryIndent();
        await openList();
        await indent.openEntryList('Pending Entries');
        try {
          await indent.searchIndent(indentRef, true); // expected to be gone: one short look, not a patient search
        } catch (error) {
          if (error instanceof RecordNotFoundError) return;
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 5_000));
      }
      // Carry on: the later steps and the Indents Inwarded check show whether it really got through.
      const warning = `${indentRef} still listed in Pending Entries after Authorize. After the click: ${log}`;
      console.log(`WARNING ${warning}`);
      warnings.push(warning);
    };

    // Destination Authorization-Indent and SCF are searched by Consignment Ref No, which indents can share.
    const flowedConsignments = new Set<string>();
    const completeIndent = async (indentRef: string): Promise<void> => {
      const trail: string[] = []; // what was done, and what the app said, for the failure report
      const history = (): string => trail.length ? ` | History: ${trail.join(' -> ')}` : ' | History: no step was tried';
      const pendingStep = async (label: string, user: UserRow, run: () => Promise<void>): Promise<void> => {
        await test.step(`${label}: ${indentRef}`, async () => {
          await useSession(user);
          const dialogsBefore = dialogs.length;
          try {
            await indent.openTreasuryIndent();
            await run();
            const said = dialogs.slice(dialogsBefore).join(' / ') || 'no message';
            trail.push(`${label} [app said: ${said}]`);
            console.log(`${indentRef}: done - ${label}`);
          } catch (error) {
            if (!(error instanceof RecordNotFoundError)) {
              const message = error instanceof Error ? error.message : String(error);
              const said = dialogs.slice(dialogsBefore).join(' / ') || 'no message';
              throw new Error(`Failed at "${label}" [app said: ${said}]: ${message}${history()}`);
            }
            trail.push(`${label}: nothing pending (${error.message.slice(0, 120)})`);
            console.log(`${indentRef}: nothing pending for "${label}" (${error.message})`);
          }
        });
      };

      if (START_FROM_STAGE !== 'scf') {
        let submitted = false;
        await pendingStep('Custom Clearance form (Indents In Process)', manager, async () => {
          await indent.openIndentsInProcess();
          await indent.searchIndent(indentRef);
          const rowText = await indent.rowFor(indent.tabList, indentRef).innerText();
          const consignment = rowText.match(CONSIGNMENT_REF)?.[0] ?? '(not shown)';
          trail.push(`consignment ${consignment}`);
          console.log(`${indentRef}: consignment ${consignment}`);
          const popup = await indent.openCustomClearanceForm(clearanceByStage.manager.selectId, indentRef);
          // Document numbers must not repeat between indents: end each one with the indent's serial number.
          const serial = indentRef.slice(-5);
          const base = clearanceByStage.manager;
          const data = {
            ...base,
            billEntryNumber: `${base.billEntryNumber}${serial}`,
            transportDocNumber: `${base.transportDocNumber}${serial}`,
            invoiceNumber: `${base.invoiceNumber}${serial}`,
          };
          await indent.fillCustomClearance(popup, data, today, async () => {
            await test.info().attach(`clearance-form-${indentRef}.png`, {
              body: await popup.screenshot({ fullPage: true }),
              contentType: 'image/png',
            });
          });
          // Give the save time to finish before this user is logged out.
          await new Promise(resolve => setTimeout(resolve, 8_000));
          submitted = true;
        });
        await pendingStep('Authorize in Indents In Process (Pending Entries)', creator, async () => {
          // A freshly submitted form can take a while to be listed: look again before giving up.
          for (let tryNo = 1; ; tryNo++) {
            await indent.openTreasuryIndent();
            await indent.openIndentsInProcess();
            await indent.openEntryList('Pending Entries');
            try {
              await indent.searchIndent(indentRef);
              break;
            } catch (error) {
              if (!(error instanceof RecordNotFoundError) || !submitted || tryNo === 3) throw error;
              await new Promise(resolve => setTimeout(resolve, 10_000));
            }
          }
          const log = await indent.authorizeIndentRow(indentRef);
          await confirmAuthorized(indentRef, () => indent.openIndentsInProcess(), log);
        });
        let marked = false;
        await pendingStep('Mark as Inwarded (Custom Clearance)', manager, async () => {
          await indent.markAsInwarded(indentRef);
          marked = true;
        });
        await pendingStep('Authorize Custom Clearance (Pending Entries)', creator, async () => {
          // Just after Mark as Inwarded the entry can take a while to be listed: look again before giving up.
          for (let tryNo = 1; ; tryNo++) {
            await indent.openTreasuryIndent();
            await indent.openCustomClearanceList();
            await indent.openEntryList('Pending Entries');
            try {
              await indent.searchIndent(indentRef);
              break;
            } catch (error) {
              if (!(error instanceof RecordNotFoundError) || !marked || tryNo === 3) throw error;
              await new Promise(resolve => setTimeout(resolve, 10_000));
            }
          }
          const log = await indent.authorizeIndentRow(indentRef);
          await confirmAuthorized(indentRef, () => indent.openCustomClearanceList(), log);
        });
        await pendingStep('Authorize in Indents Inwarded (Pending Entries)', creator, async () => {
          const log = await indent.authorizeInwarded(indentRef);
          await confirmAuthorized(indentRef, () => indent.openIndentsInwarded(), log);
        });
      }

      await useSession(START_FROM_STAGE === 'scf' ? manager : creator);
      const consignmentRef = await indent.lookupConsignmentRefFromInwarded(indentRef).catch(async error => {
        if (!(error instanceof RecordNotFoundError)) throw error;
        await useSession(creator);
        let where = `${creator.loginId}: ${await indent.locateIndent(indentRef)}`;
        await useSession(manager); // lists differ per user
        where += ` | ${manager.loginId}: ${await indent.locateIndent(indentRef, true)}`;
        throw new Error(`Not in Indents Inwarded: ${error.message} | ${where}${history()}`);
      });
      console.log(`${indentRef} -> consignment ${consignmentRef}`);

      if (START_FROM_STAGE !== 'scf') {
        await test.step(`Authorize destination stock: ${indentRef} (${consignmentRef})`, async () => {
          await useSession(stockAuthorizer ?? manager);
          if (await stock.authorizeDestination(consignmentRef) === 'already-authorized') {
            console.log(`Destination Authorization-Indent: ${consignmentRef} is not pending; continuing.`);
          }
        });
      }

      await test.step(`SCF Flow Deal: ${indentRef} (${consignmentRef})`, async () => {
        await useSession(manager);
        await scf.openScf();
        try {
          await scf.searchConsignment(consignmentRef);
        } catch (error) {
          if (!(error instanceof RecordNotFoundError) || !flowedConsignments.has(consignmentRef)) throw error;
          console.log(`SCF: ${consignmentRef} was already flowed earlier in this run.`);
          return;
        }
        await scf.editPremiaAndFlowDeal(cfg.premiaPercent, ENV.USD_FCY_RATE ?? '', consignmentRef);
        flowedConsignments.add(consignmentRef);
      });
    };

    const failures: string[] = [];
    for (const indentRef of workIndentRefs) {
      await test.step(`Full workflow for ${indentRef}`, async () => {
        try {
          await completeIndent(indentRef);
          console.log(`COMPLETED ${indentRef}`);
        } catch (error) {
          // One indent failing must not stop the others; all failures are reported at the end.
          const message = error instanceof Error ? error.message : String(error);
          console.log(`FAILED ${indentRef}: ${message}`);
          const notes = warnings.filter(w => w.startsWith(indentRef)).map(w => ` | WARNING: ${w}`).join('');
          failures.push(`${indentRef}: ${message}${notes}`);
          const shot = await page?.screenshot({ fullPage: true }).catch(() => undefined);
          if (shot) await test.info().attach(`failed-${indentRef}.png`, { body: shot, contentType: 'image/png' });
          await endSession(); // start the next indent from a clean login
        }
      });
    }
    await endSession();
    expect(failures, `Indents that did not complete:\n${failures.join('\n')}`).toHaveLength(0);

    const errors = dialogs.filter(message => /error|exception|failed|invalid/i.test(message));
    expect(errors, `Unexpected error dialogs: ${errors.join(' | ')}`).toHaveLength(0);
  });
});

/* ====================================================================================================
 * Workflow scenarios from "Indent_workflow_status_after_Dealer_changes.xlsx":
 *   New / Existing Consignment x Client / Vault x 14 scenarios = 56 tests, each starting from its own new indent.
 *
 * Select what to run:
 *   SCENARIO_FILTER=NEW-CLIENT-0[1-3]   regular expression on id, group and sheet text (e.g. "Vault", "Reject")
 *   SCENARIO_GROUP="New Consignment - Client"   or just the id prefix, e.g. EXISTING-VAULT
 *   or use Playwright's own --grep "NEW-CLIENT-03"
 * Settings:
 *   SCENARIO_INDENT_ROW           row of indents.csv the indents are based on (0 = first row, the default)
 *   EXISTING_CONSIGNMENT_REF      consignment picked for the "Existing Consignment" groups (default: settings.csv
 *                                 scfConsignmentRef)
 *   EXISTING_CONSIGNMENT_TYPE     value/label of the Consignment Type for those groups (default: 2)
 *   SCENARIO_DIAGNOSE=true        when a scenario fails, also look for the indent in every tab (slow)
 *   START_FROM_STAGE              resumes selected scenarios from that workflow stage
 *   START_INDENT_REFS              one Indent Ref No per selected scenario, in scenario-filter order
 *   No SCENARIO_FILTER/GROUP runs only the normal end-to-end workflow test.
 * ==================================================================================================== */
const scenarioIndentRow = Number.parseInt(ENV.SCENARIO_INDENT_ROW ?? '0', 10) || 0;
const existingConsignment = {
  type: ENV.EXISTING_CONSIGNMENT_TYPE?.trim() || '2',
  ref: ENV.EXISTING_CONSIGNMENT_REF?.trim() || cfg.scfConsignmentRef || '',
};
const hasScenarioSelectors = Boolean(ENV.SCENARIO_FILTER?.trim() || ENV.SCENARIO_GROUP?.trim());
const scenarios = hasScenarioSelectors ? selectedScenarios(ENV.SCENARIO_FILTER, ENV.SCENARIO_GROUP) : [];
const explicitScenarioStartRefs = Boolean(ENV.START_INDENT_REFS?.trim());
const scenarioStartsFromInProcessPending = !explicitScenarioStartRefs &&
  Boolean(ENV.INDENTINPROCESS_PENDING_ENTRIES_REFS?.trim());
const scenarioStartsFromClearancePending = !explicitScenarioStartRefs &&
  Boolean(ENV.CUSTOMCLEARANCE_PENDING_ENTRIES_REFS?.trim());
const scenarioStartRefs = explicitScenarioStartRefs
  ? splitRefs(ENV.START_INDENT_REFS)
  : START_FROM_STAGE === 'pending_entries'
    ? pendingIndentRefs
    : START_FROM_STAGE === 'creation' ? [] : startIndentRefs;
const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

interface ScenarioResumePlan {
  steps: Step[];
  authorizePendingEntry?: boolean;
  runScf?: boolean;
}

function scenarioResumePlan(
  scenario: Scenario,
  stage: StartStage,
  startsFromPendingEntries = false,
): ScenarioResumePlan {
  if (stage === 'creation') return { steps: scenario.steps };
  if (scenario.steps[0]?.kind !== 'create' || scenario.steps[1]?.kind !== 'dealerQueue') {
    throw new Error(`${scenario.id} has no supported start from ${stage}.`);
  }

  if (stage === 'dealer_queue') return { steps: scenario.steps.slice(1) };
  if (startsFromPendingEntries && (stage === 'indents_in_process' || stage === 'custom_clearance')) {
    const pendingTab = stage === 'indents_in_process' ? TAB.inProcess : TAB.clearance;
    const pendingIndex = scenario.steps.findIndex(
      step => step.kind === 'checker' && step.tabs.includes(pendingTab),
    );
    if (pendingIndex < 0) {
      throw new Error(`${scenario.id} has no Pending Entries action in ${pendingTab} to resume from.`);
    }
    return { steps: scenario.steps.slice(pendingIndex) };
  }
  if (stage === 'pending_entries') {
    if (scenario.steps[1].decision !== 'accept') {
      throw new Error(`${scenario.id} rejects the Dealer Queue entry and cannot resume from Pending Entries.`);
    }
    return { steps: scenario.steps.slice(2), authorizePendingEntry: true };
  }
  if (stage === 'indents_in_process') {
    if (scenario.steps[1].decision !== 'accept') {
      throw new Error(`${scenario.id} rejects the Dealer Queue entry and cannot resume from Indents In Process.`);
    }
    return { steps: scenario.steps.slice(2) };
  }
  if (stage === 'custom_clearance') {
    if (scenario.steps[1].decision !== 'accept') {
      throw new Error(`${scenario.id} rejects the Dealer Queue entry and cannot resume from Custom Clearance.`);
    }
    const clearanceIndex = scenario.steps.findIndex(step => step.kind === 'clearance');
    let startIndex = clearanceIndex >= 0 ? clearanceIndex + 1 : 2;
    const precedingAuthorization = scenario.steps[startIndex];
    if (
      precedingAuthorization?.kind === 'checker' &&
      precedingAuthorization.decision === 'authorize' &&
      precedingAuthorization.tabs.includes(TAB.inProcess)
    ) {
      startIndex++;
    }
    const steps = scenario.steps.slice(startIndex).map(step =>
      step.kind === 'mark' || step.kind === 'checker'
        ? { ...step, tabs: [...new Set([TAB.clearance, ...step.tabs])] }
        : step,
    );
    if (steps.length === 0) throw new Error(`${scenario.id} has no remaining steps from Custom Clearance.`);
    return { steps };
  }
  if (stage === 'indents_inwarded') {
    const inwardedIndex = scenario.steps.findIndex(
      step => step.kind === 'mark' && step.action === 'Inwarded',
    );
    if (inwardedIndex < 0 || inwardedIndex === scenario.steps.length - 1) {
      throw new Error(`${scenario.id} has no remaining inwarded workflow from Indents Inwarded.`);
    }
    return { steps: scenario.steps.slice(inwardedIndex + 1) };
  }
  if (stage === 'indents_accepted' || stage === 'scf') {
    const acceptedExpectation = scenario.steps.find(
      step => step.kind === 'expect' && step.tabs.includes(TAB.accepted),
    );
    if (!acceptedExpectation) {
      throw new Error(`${scenario.id} does not reach Indents Accepted and cannot resume from ${stage}.`);
    }
    return {
      steps: stage === 'indents_accepted' ? [acceptedExpectation] : [],
      runScf: stage === 'scf',
    };
  }
  throw new Error(`Scenario resume is not implemented for stage "${stage}".`);
}

const REJECTED_BY_BRANCH_TAB = 'Indents Rejected By Branch';

/** The maker action (Custom Clearance form or Mark as ...) that the last checker Reject before `upTo` turned down. */
const rejectedMakerStep = (steps: Step[], upTo: number): Step | undefined => {
  const before = steps.slice(0, upTo < 0 ? steps.length : upTo);
  const rejectAt = before.map(s => s.kind === 'checker' && s.decision === 'reject').lastIndexOf(true);
  if (rejectAt < 0) return undefined;
  return before.slice(0, rejectAt).reverse().find(s => s.kind === 'clearance' || s.kind === 'mark');
};

/** Delayed / Cancelled are marked by the dealer, so the dealer is the maker whose rejection is accepted. */
const isDealerAction = (step?: Step): boolean => step?.kind === 'mark' && step.action !== 'Inwarded';

/** True for the "page / context / browser has been closed" errors the DealPro window produces when it closes itself. */
const isClosedPageError = (error: unknown): boolean =>
  /Target page, context or browser has been closed|has been closed/i.test(String(error));

const describeStep = (step: Step): string => {
  switch (step.kind) {
    case 'create': return 'Dealer creates and submits the indent';
    case 'dealerQueue': return step.decision === 'accept'
      ? 'Dealer Queue: Accept, then authorize the Pending Entry'
      : 'Dealer Queue: Reject';
    case 'clearance': return 'Maker submits the Custom Clearance form';
    case 'mark': return `Maker: Mark as ${step.action} (${step.tabs.join(' / ')})`;
    case 'checker': return `Checker: ${step.decision === 'authorize' ? 'Authorize' : 'Reject'} in Pending Entries (${step.tabs.join(' / ')})`;
    case 'acceptRejection': return `Maker: Accept Rejection (${step.tabs.join(' / ')})`;
    case 'destination': return `Destination Authorization-Indent: ${step.decision === 'authorize' ? 'Authorize' : 'Reject'}`;
    case 'expect': return `Check: ${step.label}`;
  }
};

test.describe('Treasury Indent workflow scenarios', () => {
  // Every scenario is independent: one failing must not skip the others (no serial mode here).
  test.describe.configure({ mode: 'default', timeout: 1_800_000 });

  let context: BrowserContext;
  let page: Page;
  let login: LoginPage;
  let indent: IndentPage;
  let stock: StockPage;
  let scf: ScfPage;

  test.beforeAll(async ({ browser }) => {
    context = await browser.newContext();
    context.on('page', attachDialogHandler);
  });

  test.afterAll(async () => {
    await context.close();
  });

  const loginAs = async (user: UserRow): Promise<void> => {
    assertLoginConfigured(user);
    const loginPage = await context.newPage();
    await loginPage.goto(BASE_URL);
    page = await new LoginPage(loginPage).login(user);
    login = new LoginPage(page);
    indent = new IndentPage(page);
    stock = new StockPage(page);
    scf = new ScfPage(page);
  };

  const runScenario = async (scenario: Scenario): Promise<void> => {
    if (!START_FROM_STAGE) {
      throw new Error(`Invalid START_FROM_STAGE "${requestedStartStage}". Choose one of: ${START_STAGES.join(', ')}.`);
    }
    const stageSpecificPending = START_FROM_STAGE === 'indents_in_process'
      ? scenarioStartsFromInProcessPending
      : START_FROM_STAGE === 'custom_clearance' && scenarioStartsFromClearancePending;
    const resumePlan = scenarioResumePlan(scenario, START_FROM_STAGE, stageSpecificPending);
    if (START_FROM_STAGE !== 'creation') {
      if (scenarioStartRefs.length !== scenarios.length) {
        throw new Error(
          `START_FROM_STAGE=${START_FROM_STAGE} needs one indent reference for each selected scenario ` +
          `(${scenarios.length} scenarios selected, ${scenarioStartRefs.length} refs configured). ` +
          'Set the stage-specific reference list or START_INDENT_REFS. Refs are assigned in scenario-filter order.',
        );
      }
      if (new Set(scenarioStartRefs).size !== scenarioStartRefs.length) {
        throw new Error('Each selected scenario must have a unique indent reference.');
      }
      const scenarioIndex = scenarios.findIndex(selected => selected.id === scenario.id);
      if (scenarioIndex < 0) throw new Error(`Could not map ${scenario.id} to its configured Indent Ref No.`);
      const indentRef = scenarioStartRefs[scenarioIndex];
      if (!INDENT_REF.test(indentRef)) {
        throw new Error(
          `Invalid START_INDENT_REFS value "${indentRef}" for ${scenario.id}. ` +
          'Resume scenarios require an Indent Ref No such as 000000IND00001, not a Consignment Ref No.',
        );
      }
    } else if (scenario.consignment === 'Existing Consignment' && !existingConsignment.ref) {
      throw new Error('Set EXISTING_CONSIGNMENT_REF (or scfConsignmentRef in settings.csv) for the Existing Consignment scenarios.');
    }
    const needsDealer = START_FROM_STAGE === 'creation' ||
      resumePlan.steps.some(step => step.kind === 'mark' && step.action !== 'Inwarded');
    if (needsDealer && !dealer.password) {
      throw new Error('Set NSDEALER1_PASSWORD in your local .env or shell environment before running the scenarios.');
    }
    const baseRow = indentRows[scenarioIndentRow] ?? indentRows[0];
    if (START_FROM_STAGE === 'creation' && !baseRow) {
      throw new Error('indents.csv has no rows to base the scenario indents on.');
    }
    const row = baseRow ? indentFor(scenario, baseRow, existingConsignment) : undefined;

    const dialogsBefore = dialogs.length;
    const scenarioIndex = scenarios.findIndex(selected => selected.id === scenario.id);
    const run = {
      indentRef: START_FROM_STAGE === 'creation' ? '' : scenarioStartRefs[scenarioIndex],
      consignmentRef: '',
      lastTab: '',
      pendingTab: '', // tab where the maker just submitted something: its Pending Entries are checked first
      queueBefore: [] as string[],
      clearanceJustSubmitted: false, // the next checker step has a Pending Entry to authorize: it must find it
    };
    if (START_FROM_STAGE !== 'creation') {
      console.log(`${scenario.id}: resuming from ${START_FROM_STAGE} with ${run.indentRef}`);
    }
    const trail: string[] = [];

    let sessionUser: string | undefined;
    const endSession = async (): Promise<void> => {
      if (!sessionUser) return;
      sessionUser = undefined;
      try {
        await login.logout(BASE_URL);
        await Promise.all(context.pages().map(openPage => openPage.close()));
      } catch (error) {
        console.log(`Logout failed: ${error}`);
        await Promise.all(context.pages().map(openPage => openPage.close().catch(() => undefined)));
      }
    };
    const useSession = async (user: UserRow): Promise<void> => {
      if (sessionUser === user.loginId && !page.isClosed()) return;
      await endSession();
      await Promise.all(context.pages().map(openPage => openPage.close().catch(() => undefined)));
      await loginAs(user);
      sessionUser = user.loginId;
    };

    // Dealer Queue: the Indent Ref No shown while adding the indent is only a staging number; the saved indent
    // gets its real number when it is submitted, and it can take a while to be listed. So the indent is the
    // newest Dealer Queue entry that was not there before this scenario created it.
    const refNumber = (ref: string): number => Number.parseInt(ref.replace(/^\d{6}IND/i, ''), 10) || 0;
    const waitForDealerQueue = async (): Promise<string[]> => {
      let queued: string[] = [];
      for (let tryNo = 1; ; tryNo++) {
        await indent.openDealerQueue();
        try {
          queued = await indent.dealerQueueIndentRefs();
          const fresh = queued.filter(ref => !run.queueBefore.includes(ref));
          const mine = fresh.includes(run.indentRef)
            ? run.indentRef
            : [...fresh].sort((a, b) => refNumber(b) - refNumber(a))[0];
          if (mine) {
            if (mine !== run.indentRef) {
              console.log(`${scenario.id}: staged Indent Ref No ${run.indentRef} was saved as ${mine}.`);
              trail.push(`staged ${run.indentRef} saved as ${mine}`);
              run.indentRef = mine;
            }
            return queued;
          }
        } catch (error) {
          if (!(error instanceof RecordNotFoundError)) throw error;
        }
        if (tryNo >= 8) {
          throw new Error(
            `The new indent (staged as ${run.indentRef}) never appeared in the Dealer Queue within ~2 minutes ` +
            `(it lists: ${queued.join(', ') || 'nothing'}).`,
          );
        }
        await wait(15_000);
      }
    };

    const runStep = async (step: Step): Promise<void> => {
      switch (step.kind) {
        case 'create': {
          // Remember what is already in the Dealer Queue, to recognise the new indent afterwards.
          await useSession(creator);
          await indent.openDealerQueue();
          run.queueBefore = await indent.dealerQueueIndentRefs().catch(() => []);
          await useSession(dealer);
          await indent.openUploadIndents();
          if (!row) throw new Error('No indent data row is available for creating a scenario indent.');
          run.indentRef = await indent.addIndent(row, today);
          console.log(`${scenario.id}: created indent ${run.indentRef} (${row.indentTo}, ${row.consignmentType}${row.consignmentRef ? ` ${row.consignmentRef}` : ''})`);
          await indent.submit();
          await endSession();
          return;
        }
        case 'dealerQueue': {
          await useSession(creator);
          const queued = await waitForDealerQueue();
          if (step.decision === 'reject') {
            await indent.rejectInDealerQueue([run.indentRef]);
            return;
          }
          await indent.acceptInDealerQueue(queued);
          const consignments = await indent.authorizeIndents([run.indentRef]);
          run.consignmentRef = consignments[0] ?? '';
          return;
        }
        case 'clearance': {
          await useSession(manager);
          await indent.openTreasuryIndent();
          const consignment = await indent.submitCustomClearance(
            run.indentRef,
            clearanceByStage.manager,
            today,
            async popup => {
              await test.info().attach(`clearance-form-${run.indentRef}.png`, {
                body: await popup.screenshot({ fullPage: true }),
                contentType: 'image/png',
              });
            },
          );
          if (consignment !== '(not shown)') run.consignmentRef = consignment;
          run.pendingTab = TAB.inProcess;
          run.clearanceJustSubmitted = true;
          return;
        }
        case 'mark': {
          await useSession(step.action === 'Inwarded' ? manager : dealer);
          const details = step.action === 'Inwarded'
            ? undefined
            : {
              consignmentRef: run.consignmentRef,
              remark: step.action === 'Delayed'
                ? ENV.INDENT_DELAY_REMARK?.trim() || TEST_REMARK
                : ENV.INDENT_CANCEL_REMARK?.trim() || 'cancelled',
            };
          run.lastTab = await indent.markIndent(run.indentRef, step.action, step.tabs, details);
          run.pendingTab = run.lastTab;
          return;
        }
        case 'checker': {
          await useSession(creator);
          // A freshly submitted entry can take a while to be listed: look again before giving up.
          // Follow-up authorizations that may well have nothing pending are tried once, so they cost seconds.
          // The Custom Clearance form the maker has just submitted always leaves a Pending Entry in Indents In Process:
          // that authorization is NOT optional, whatever the scenario says. Skipping it silently leaves the indent
          // un-authorized and the next step (Mark as Delayed ...) then fails with "No row found" in another tab.
          const mustBePending = run.clearanceJustSubmitted;
          run.clearanceJustSubmitted = false;
          const optional = step.optional && !mustBePending;
          const tries = optional ? (run.pendingTab ? 2 : 1) : 3;
          // A submitted Custom Clearance form must be checked in Pending Entries, first in Indents In Process and
          // then in Custom Clearance. Do not probe Authorized Entries for this handoff.
          const tabs = mustBePending
            ? [TAB.inProcess, TAB.clearance]
            : run.pendingTab
              ? [run.pendingTab, ...step.tabs.filter(tab => tab !== run.pendingTab)]
              : step.tabs;
          // After a maker submit, wait in that tab's Pending Entries until the record is listed (up to 90s;
          // 20s for follow-up authorizations that may well have nothing pending).
          const waitFirstMs = run.pendingTab ? (optional ? 20_000 : 90_000) : 0;
          for (let tryNo = 1; ; tryNo++) {
            try {
              run.lastTab = await indent.checkerDecision(run.indentRef, step.decision, tabs, waitFirstMs);
              run.pendingTab = '';
              return;
            } catch (error) {
              if (!(error instanceof RecordNotFoundError)) throw error;
              if (tryNo >= tries) {
                if (optional) {
                  trail.push(`nothing pending (${error.message.slice(0, 100)})`);
                  return;
                }
                if (mustBePending) {
                  const where = await indent.locateIndent(run.indentRef).catch(e => `could not locate it (${String(e).slice(0, 120)})`);
                  throw new RecordNotFoundError(
                    `The Custom Clearance form was submitted but "${run.indentRef}" has no Pending Entry to authorize ` +
                    `(is the form really saved? Did the app refuse it?). ${error.message} | Where the indent is: ${where}`,
                  );
                }
                throw error;
              }
              await wait(5_000);
            }
          }
        }
        case 'acceptRejection': {
          // The maker of the rejected action accepts the rejection: the dealer for Mark as Delayed / Cancelled,
          // the manager for the Custom Clearance form. The other one is tried as a fallback.
          const dealerMade = isDealerAction(rejectedMakerStep(scenario.steps, scenario.steps.indexOf(step)));
          const makers = dealerMade ? [dealer, manager] : [manager, dealer];
          let lastError: unknown;
          const answers: string[] = []; // what each user saw, so the failure says more than the last attempt
          for (let tryNo = 1; tryNo <= 2; tryNo++) {
            for (const user of makers) {
              await useSession(user);
              try {
                run.lastTab = await indent.acceptRejection(run.indentRef, step.tabs);
                return;
              } catch (error) {
                if (!(error instanceof RecordNotFoundError)) throw error;
                lastError = error;
                if (tryNo === 1) answers.push(`${user.loginId}: ${error.message.slice(0, 300)}`);
              }
            }
            await wait(8_000);
          }
          // After a Destination Authorization-Indent Reject the indent already shows in "Indents Rejected By Branch" >
          // Authorized Entries for the dealer, which is where the scenario ends. If there is no Rejected Entries row to
          // accept but the indent is already in that final list, there is nothing left to accept: carry on, the final
          // check of the scenario still has to find it.
          const finalList = scenario.steps.find(item =>
            item.kind === 'expect' && item.tabs.includes(REJECTED_BY_BRANCH_TAB) && item.list === LIST.authorized);
          if (finalList?.kind === 'expect') {
            await useSession(dealer);
            const already = await indent.findIndentIn(run.indentRef, [REJECTED_BY_BRANCH_TAB], LIST.authorized, 0, true)
              .then(() => true, () => false);
            if (already) {
              trail.push(`no Rejected Entries row to accept; already in ${REJECTED_BY_BRANCH_TAB} Authorized Entries`);
              console.log(`${run.indentRef}: nothing to accept in Rejected Entries; it is already in ${REJECTED_BY_BRANCH_TAB} > Authorized Entries.`);
              return;
            }
          }
          const detail = answers.length ? ` | Seen by each user: ${answers.join(' || ')}` : '';
          throw new RecordNotFoundError(`${lastError instanceof Error ? lastError.message : String(lastError)}${detail}`);
        }
        case 'destination': {
          // Mark as Delayed had to use a later Value Date (the app refused today's as "a past date"), and Destination
          // Authorization-Indent only accepts a Value Date of today or earlier: it cannot succeed, so say so here
          // instead of failing later with "No row found" / "Value Date must be less than or equal to current date".
          if (indent.valueDateWasShifted(run.indentRef)) {
            throw new Error(
              `Destination Authorization-Indent cannot work for "${run.indentRef}": Mark as Delayed was refused today's ` +
              `Value Date ("Value date cannot be a past date") and was saved with a later date, but the destination step ` +
              `needs a Value Date less than or equal to the current date. Run this scenario when the app still accepts ` +
              `today's date (earlier in the day) or ask for the app's Value Date cut-off.`,
            );
          }
          await useSession(creator);
          const consignment = await indent.lookupConsignmentRefFromInwarded(run.indentRef);
          run.consignmentRef = consignment;
          if (step.decision === 'reject') {
            await useSession(stockAuthorizer ?? manager);
            await stock.rejectDestination(consignment);
            return;
          }
          // Maker-checker: the maker has no Authorize link, so try the likely checkers in turn.
          // The manager sees View / Authorize / Reject on Destination Authorization-Indent: try it first.
          const candidates = [stockAuthorizer, manager, creator].filter((u): u is UserRow => !!u);
          let lastError: unknown;
          for (const [i, user] of candidates.entries()) {
            await useSession(user);
            try {
              // strict: not listed, or still listed after Authorize, is an error (never a silent skip)
              await stock.authorizeDestination(consignment, {
                strict: true,
                tries: i === candidates.length - 1 ? 4 : 2,
              });
              return;
            } catch (error) {
              if (!(error instanceof RecordNotFoundError)) throw error;
              trail.push(`${user.loginId} cannot authorize destination (${error.message.slice(0, 80)})`);
              lastError = error;
            }
          }
          throw lastError;
        }
        case 'expect': {
          // Dealer Queue rejections show in the Indent tab (checker / dealer); rejected and terminated entries of
          // the other tabs are the maker's; everything else is looked up as the checker first.
          // Rejected Entries of a Delayed / Cancelled action belong to the dealer, who made it.
          const dealerMade = isDealerAction(rejectedMakerStep(scenario.steps, scenario.steps.indexOf(step)));
          const users = step.tabs.includes(REJECTED_BY_BRANCH_TAB)
            ? [dealer]
            : step.tabs.includes(TAB.indent)
            ? [creator, dealer]
            : step.list === LIST.rejected || step.list === LIST.terminated
              ? (dealerMade ? [dealer, manager, creator] : [manager, creator, ...(dealer.password ? [dealer] : [])])
              : [creator, manager, ...(dealerMade ? [dealer] : [])];
          let lastError: unknown;
          for (let tryNo = 1; tryNo <= 3; tryNo++) {
            for (const user of users) {
              try {
                await useSession(user);
                // Rejected Entries: look quickly in each candidate tab first (the entry may not be in the first tab, and a
                // patient search there costs ~100s); only the last round searches each tab patiently.
                run.lastTab = await indent.findIndentIn(
                  run.indentRef, step.tabs, step.list, 0, step.list === LIST.rejected && tryNo < 3,
                );
                trail.push(`found in ${run.lastTab} as ${user.loginId}`);
                return;
              } catch (error) {
                if (isClosedPageError(error)) {
                  // The DealPro window closed itself (it does this after Accept Rejection): log in again and retry.
                  trail.push(`window closed while looking as ${user.loginId}; logging in again`);
                  sessionUser = undefined;
                  await Promise.all(context.pages().map(openPage => openPage.close().catch(() => undefined)));
                  lastError = error;
                  continue;
                }
                if (!(error instanceof RecordNotFoundError)) throw error;
                lastError = error;
              }
            }
            await wait(8_000); // the list may still be updating
          }
          let where = '';
          if (ENV.SCENARIO_DIAGNOSE === 'true') {
            await useSession(creator);
            where = ` | Where the indent is: ${await indent.locateIndent(run.indentRef).catch(e => String(e))}`;
          }
          throw new Error(`${lastError instanceof Error ? lastError.message : String(lastError)}${where}`);
        }
      }
    };

    try {
      if (resumePlan.authorizePendingEntry) {
        await test.step(`Authorize existing Pending Entry: ${run.indentRef}`, async () => {
          await useSession(creator);
          await indent.openTreasuryIndent();
          const consignments = await indent.authorizeIndents([run.indentRef]);
          run.consignmentRef = consignments[0] ?? '';
          console.log(`${scenario.id}: authorized Pending Entry ${run.indentRef}`);
        });
      }

      // After a Destination Authorization-Indent Reject the indent does not go to Indents Cancelled: it shows in
      // "Indents Rejected By Branch" for the dealer (NSDEALER1), who can then Mark as Cancelled. So the
      // "is in Indents Cancelled" check of such a scenario looks there instead.
      const rejectedAtDestination = scenario.steps.some(item => item.kind === 'destination' && item.decision === 'reject');
      const adjustStep = (item: Step): Step =>
        rejectedAtDestination && item.kind === 'expect' && item.tabs.some(tab => /Indents Cancelled/i.test(tab))
          ? { ...item, tabs: [REJECTED_BY_BRANCH_TAB], list: undefined, label: `Indent is in ${REJECTED_BY_BRANCH_TAB}` }
          : item;

      for (const [index, rawStep] of resumePlan.steps.entries()) {
        const step = adjustStep(rawStep);
        const label = `${index + 1}. ${describeStep(step)}`;
        await test.step(label, async () => {
          const dialogsAtStart = dialogs.length;
          try {
            await runStep(step);
            const said = dialogs.slice(dialogsAtStart).join(' / ') || 'no message';
            trail.push(`${describeStep(step)} [app said: ${said}]`);
            console.log(`${scenario.id} ${run.indentRef}: done - ${describeStep(step)}`);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const said = dialogs.slice(dialogsAtStart).join(' / ') || 'no message';
            throw new Error(
              `${scenario.id} (${scenario.group} #${scenario.number}) failed at "${label}" [indent ${run.indentRef || 'not created yet'}] ` +
              `[app said: ${said}]: ${message} | History: ${trail.join(' -> ') || 'no step done yet'}`,
            );
          }
        });
      }
    } catch (error) {
      const shot = await page?.screenshot({ fullPage: true }).catch(() => undefined);
      if (shot) await test.info().attach(`failed-${scenario.id}.png`, { body: shot, contentType: 'image/png' });
      throw error;
    } finally {
      await endSession();
    }

    if (resumePlan.runScf) {
      await test.step(`SCF Flow Deal: ${run.indentRef}`, async () => {
        await useSession(creator);
        run.consignmentRef = await indent.lookupConsignmentRefFromAccepted(run.indentRef);
        await useSession(manager);
        await scf.openScf();
        await scf.searchConsignment(run.consignmentRef);
        await scf.editPremiaAndFlowDeal(
          cfg.premiaPercent,
          ENV.USD_FCY_RATE ?? '',
          run.consignmentRef,
        );
      });
      await endSession();
    }

    const errors = dialogs.slice(dialogsBefore).filter(message => /error|exception|failed|invalid/i.test(message));
    expect(errors, `Unexpected error dialogs: ${errors.join(' | ')}`).toHaveLength(0);
  };

  for (const scenario of scenarios) {
    test(`${scenario.id} | ${scenario.group} #${scenario.number}: ${scenario.sheetText}`, async () => {
      await runScenario(scenario);
    });
  }
});
