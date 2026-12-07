import { IndentRow } from './IndenttestData';

/**
 * Every scenario of "Indent_workflow_status_after_Dealer_changes.xlsx" (4 groups x 14 scenarios = 56 tests).
 *
 * A scenario is a list of steps. The spec runs them in order, logging in as the right user for each one:
 *   dealer creates the indent
 *   checker accepts the Dealer Queue and authorizes / rejects Pending Entries
 *   dealer marks Delayed / Cancelled
 *   manager fills Custom Clearance, marks Inwarded, and accepts rejections
 *   stock   (STOCK_AUTH_USER, or the maker) authorizes / rejects Destination Authorization-Indent
 *
 * Where the app puts an indent after an action is not always the same tab, so most steps take a list of
 * candidate tabs and use the first one that actually lists the indent. To change where a step looks, edit TAB
 * or the `tabs` of that step: nothing else needs to change.
 */

/** Visible names of the Treasury Indent tabs (as used by the page object). */
export const TAB = {
  indent: 'Indent',
  inProcess: 'Indents In Process',
  clearance: 'Custom Clearance',
  inwarded: 'Indents Inwarded',
  delayed: 'Indents Delayed',
  cancelled: 'Indents Cancelled',
  accepted: 'Indents Accepted',
  rejectedByBranch: 'Indents Rejected By Branch',
  terminated: 'Indents Terminated',
} as const;

/** Entry lists offered by the list selector (#slt_country) of a tab. */
export const LIST = {
  pending: /^\s*Pending Entries\s*$/i,
  authorized: /^\s*Authorized Entries\s*$/i,
  rejected: /^\s*Rejected Entries\s*$/i,
  terminated: /terminated/i,
} as const;

export type Target = 'Client' | 'Vault';
export type Consignment = 'New Consignment' | 'Existing Consignment';
export type MarkAction = 'Delayed' | 'Cancelled' | 'Inwarded';

export type Step =
  /** Dealer adds the indent and submits it. */
  | { kind: 'create' }
  /** Checker works the Dealer Queue: Accept (then authorizes the Pending Entry) or Reject. */
  | { kind: 'dealerQueue'; decision: 'accept' | 'reject' }
  /** Maker fills and submits the Custom Clearance form in Indents In Process. */
  | { kind: 'clearance' }
  /** Maker ticks the indent and clicks Mark as Delayed / Cancelled / Inwarded in the first listed tab. */
  | { kind: 'mark'; action: MarkAction; tabs: string[] }
  /** Checker authorizes or rejects the indent in Pending Entries of the first tab that lists it. */
  | { kind: 'checker'; decision: 'authorize' | 'reject'; tabs: string[]; optional?: boolean }
  /** Maker accepts the checker's rejection from Rejected Entries. */
  | { kind: 'acceptRejection'; tabs: string[] }
  /** Stock user authorizes or rejects Destination Authorization-Indent. */
  | { kind: 'destination'; decision: 'authorize' | 'reject' }
  /** The indent must now be listed in one of these tabs (optionally in a given entry list). */
  | { kind: 'expect'; label: string; tabs: string[]; list?: RegExp };

export interface Scenario {
  id: string;            // e.g. "NEW-CLIENT-03"
  group: string;         // e.g. "New Consignment - Client"
  number: number;        // scenario number in the sheet (1-14)
  sheetText: string;     // the sheet's wording, for the test title
  consignment: Consignment;
  target: Target;
  steps: Step[];
}

/* ---------------- step builders ---------------- */

const create: Step = { kind: 'create' };
const dqAccept: Step = { kind: 'dealerQueue', decision: 'accept' };
const dqReject: Step = { kind: 'dealerQueue', decision: 'reject' };
const clearanceForm: Step = { kind: 'clearance' };
const mark = (action: MarkAction, ...tabs: string[]): Step => ({ kind: 'mark', action, tabs });
const authorize = (...tabs: string[]): Step => ({ kind: 'checker', decision: 'authorize', tabs, optional: true });
const reject = (...tabs: string[]): Step => ({ kind: 'checker', decision: 'reject', tabs });
const acceptRejection = (...tabs: string[]): Step => ({ kind: 'acceptRejection', tabs });
const destination = (decision: 'authorize' | 'reject'): Step => ({ kind: 'destination', decision });
const expectIn = (label: string, tabs: string[], list?: RegExp): Step => ({ kind: 'expect', label, tabs, list });

// Where the maker finds the indent to act on, and where its Pending Entry shows up for the checker (first match wins).
const IN_IIP = [TAB.inProcess];
const IN_CC = [TAB.clearance];
const IN_DELAYED = [TAB.delayed, TAB.clearance];
const PENDING_AFTER_IIP = [TAB.inProcess, TAB.delayed, TAB.cancelled];
const PENDING_AFTER_CC = [TAB.clearance, TAB.delayed, TAB.inwarded];
const PENDING_INWARD_FROM_CC = [TAB.clearance, TAB.inwarded, TAB.delayed];
const PENDING_INWARD_FROM_DELAYED = [TAB.delayed, TAB.clearance, TAB.inwarded];

// Indent is created, accepted in the Dealer Queue and authorized: it now sits in Indents In Process.
const start: Step[] = [create, dqAccept];
// ... and its Custom Clearance form is filled and authorized: it now sits in the Custom Clearance tab.
const clearedAndAuthorized: Step[] = [clearanceForm, authorize(TAB.inProcess)];

/** Checker reject -> Rejected Entries -> Maker Accept Rejection -> then the given final check. */
function rejectedFlow(tabs: string[], finalCheck: Step): Step[] {
  return [
    reject(...tabs),
    expectIn('Indent is listed in Rejected Entries', tabs, LIST.rejected),
    acceptRejection(...tabs),
    finalCheck,
  ];
}

/** Accepting the rejection of an Indents In Process action puts the indent back in Indents In Process. */
const backInProcessAuthorized = expectIn('Indent is back in Indents In Process, Authorized Entries', [TAB.inProcess], LIST.authorized);
const backInProcess = expectIn('Indent is back in Indents In Process', [TAB.inProcess]);
/** Accepting the rejection of a Custom Clearance action puts the indent back in Custom Clearance, Authorized Entries. */
const backInClearance = expectIn('Indent is back in Custom Clearance, Authorized Entries', [TAB.clearance], LIST.authorized);
/** After a rejected Mark as Inwarded of a delayed indent it is back where Mark as Inwarded can be done again. */
const backToMarkInwarded = expectIn('Indent is back where it can be Marked as Inwarded', IN_DELAYED, LIST.authorized);

/** The 14 scenarios of the sheet, identical for every group. */
const SCENARIOS: Array<{ number: number; text: string; steps: Step[] }> = [
  {
    number: 1,
    text: 'Indent in Process - Custom Clearance - Mark as inwarded - Destination Authorization - Authorize - Indent Accepted',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Inwarded', ...IN_CC), authorize(...PENDING_INWARD_FROM_CC), authorize(TAB.inwarded),
      destination('authorize'),
      expectIn('Indent is in Indents Accepted', [TAB.accepted]),
    ],
  },
  {
    number: 2,
    text: 'Indent in Process - Mark as Delayed - Mark as inwarded - Destination Authorization - Authorize - Indent Accepted',
    steps: [
      ...start,
      mark('Delayed', ...IN_IIP), authorize(...PENDING_AFTER_IIP),
      mark('Inwarded', ...IN_DELAYED), authorize(...PENDING_INWARD_FROM_DELAYED), authorize(TAB.inwarded),
      destination('authorize'),
      expectIn('Indent is in Indents Accepted', [TAB.accepted]),
    ],
  },
  {
    number: 3,
    text: 'Indent in Process - Mark as Cancelled - Indent Cancelled',
    steps: [
      ...start,
      mark('Cancelled', ...IN_IIP), authorize(...PENDING_AFTER_IIP),
      expectIn('Indent is in Indents Cancelled', [TAB.cancelled]),
    ],
  },
  {
    number: 4,
    text: 'Indent in Process - Custom Clearance - Mark as Delayed - Mark as inwarded - Destination Authorization - Authorize - Indent Accepted',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Delayed', ...IN_CC), authorize(...PENDING_AFTER_CC),
      mark('Inwarded', ...IN_DELAYED), authorize(...PENDING_INWARD_FROM_DELAYED), authorize(TAB.inwarded),
      destination('authorize'),
      expectIn('Indent is in Indents Accepted', [TAB.accepted]),
    ],
  },
  {
    number: 5,
    text: 'Indent in Process - Custom Clearance - Mark as Delayed - Mark as inwarded - Destination authorization - Reject - Indent Cancelled',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Delayed', ...IN_CC), authorize(...PENDING_AFTER_CC),
      mark('Inwarded', ...IN_DELAYED), authorize(...PENDING_INWARD_FROM_DELAYED), authorize(TAB.inwarded),
      destination('reject'),
      expectIn('Indent is in Indents Cancelled', [TAB.cancelled]),
    ],
  },
  {
    number: 6,
    text: 'Indent - Dealer Queue - Reject - Indent Rejected Entries',
    steps: [
      create, dqReject,
      expectIn('Indent is in Indent > Rejected Entries', [TAB.indent], LIST.rejected),
    ],
  },
  {
    number: 7,
    text: 'Indent in Process - Custom Clearance - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Indent in Process - Authorized Entries',
    steps: [...start, clearanceForm, ...rejectedFlow([TAB.inProcess], backInProcessAuthorized)],
  },
  {
    number: 8,
    text: 'Indent in Process - Mark as Delayed - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Indent in Process',
    steps: [...start, mark('Delayed', ...IN_IIP), ...rejectedFlow(PENDING_AFTER_IIP, backInProcess)],
  },
  {
    number: 9,
    text: 'Indent in Process - Mark as Cancelled - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Indent in Process',
    steps: [...start, mark('Cancelled', ...IN_IIP), ...rejectedFlow(PENDING_AFTER_IIP, backInProcess)],
  },
  {
    number: 10,
    text: 'Indent in Process - Custom Clearance - Mark as inward - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Custom Clearance',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Inwarded', ...IN_CC), ...rejectedFlow(PENDING_INWARD_FROM_CC, backInClearance),
    ],
  },
  {
    number: 11,
    text: 'Indent in Process - Custom Clearance - Mark as Delayed - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Custom Clearance',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Delayed', ...IN_CC), ...rejectedFlow(PENDING_AFTER_CC, backInClearance),
    ],
  },
  {
    number: 12,
    text: 'Indent in Process - Custom Clearance - Mark as Cancelled - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Custom Clearance',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Cancelled', ...IN_CC), ...rejectedFlow([TAB.clearance, TAB.cancelled, TAB.inwarded], backInClearance),
    ],
  },
  {
    number: 13,
    text: 'Indent in Process - Custom Clearance - Mark as Delayed - Mark as inwarded - Pending Entries - Checker Reject - Rejected Entries - Maker Accept Rejection - Mark as inwarded',
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Delayed', ...IN_CC), authorize(...PENDING_AFTER_CC),
      mark('Inwarded', ...IN_DELAYED), ...rejectedFlow(PENDING_INWARD_FROM_DELAYED, backToMarkInwarded),
    ],
  },
  {
    number: 14,
    text: "Indent in Process - Custom Clearance - Mark as Delayed - Mark as inwarded - Destination authorization - Reject - 'Indent Rejected by Branch' tab Authorized Entries",
    steps: [
      ...start, ...clearedAndAuthorized,
      mark('Delayed', ...IN_CC), authorize(...PENDING_AFTER_CC),
      mark('Inwarded', ...IN_DELAYED), authorize(...PENDING_INWARD_FROM_DELAYED), authorize(TAB.inwarded),
      destination('reject'),
      // A rejected destination goes straight to the dealer's 'Indents Rejected By Branch' tab, Authorized Entries.
      expectIn("Indent is in the 'Indents Rejected By Branch' tab, Authorized Entries", [TAB.rejectedByBranch], LIST.authorized),
    ],
  },
];

const GROUPS: Array<{ name: string; slug: string; consignment: Consignment; target: Target }> = [
  { name: 'New Consignment - Client', slug: 'NEW-CLIENT', consignment: 'New Consignment', target: 'Client' },
  { name: 'New Consignment - Vault', slug: 'NEW-VAULT', consignment: 'New Consignment', target: 'Vault' },
  { name: 'Existing Consignment - Client', slug: 'EXISTING-CLIENT', consignment: 'Existing Consignment', target: 'Client' },
  { name: 'Existing Consignment - Vault', slug: 'EXISTING-VAULT', consignment: 'Existing Consignment', target: 'Vault' },
];

/** All 56 scenarios, in the order of the sheet. */
export function allScenarios(): Scenario[] {
  return GROUPS.flatMap(group => SCENARIOS.map(s => ({
    id: `${group.slug}-${String(s.number).padStart(2, '0')}`,
    group: group.name,
    number: s.number,
    sheetText: s.text,
    consignment: group.consignment,
    target: group.target,
    steps: s.steps,
  })));
}

/**
 * Scenarios selected by SCENARIO_FILTER (a case-insensitive regular expression matched against the id, group
 * and sheet text, e.g. "NEW-CLIENT-0[1-3]" or "Vault") and SCENARIO_GROUP (e.g. "New Consignment - Client").
 */
export function selectedScenarios(filter?: string, group?: string): Scenario[] {
  const byFilter = filter?.trim() ? new RegExp(filter.trim(), 'i') : undefined;
  const byGroup = group?.trim().toLowerCase();
  return allScenarios().filter(s =>
    (!byFilter || byFilter.test(`${s.id} ${s.group} ${s.sheetText}`)) &&
    (!byGroup || s.group.toLowerCase() === byGroup || s.id.toLowerCase().startsWith(byGroup)));
}

/**
 * The indent a scenario creates, derived from the first row of indents.csv (or the row number in
 * SCENARIO_INDENT_ROW). Only what differs per group is overridden:
 *   Client / Vault        -> indentTo
 *   New consignment       -> supplier + location flow (blank consignmentRef)
 *   Existing consignment  -> consignment flow (consignmentType "2", consignmentRef from EXISTING_CONSIGNMENT_REF
 *                            or settings.csv scfConsignmentRef)
 */
export function indentFor(
  scenario: Scenario,
  base: IndentRow,
  existing: { type: string; ref: string },
): IndentRow {
  const row: IndentRow = { ...base, indentTo: scenario.target };
  if (scenario.consignment === 'Existing Consignment') {
    row.consignmentType = existing.type;
    row.consignmentRef = existing.ref;
  } else {
    row.consignmentType = base.consignmentType || 'New Consignment';
    row.consignmentRef = '';
  }
  return row;
}
