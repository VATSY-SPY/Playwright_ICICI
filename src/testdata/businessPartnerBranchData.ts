export interface BusinessPartnerBranchData {
  // ---- Business Partner :: Details (top of the form)
  partnerName: string;
  addressLines: [string, string, string];
  country: string;
  state: string;
  city: string;
  pinCode: string;
  telephone: string;
  fax: string;

  // ---- Add : Branch :: Details
  branchCode: string;
  personName: string;
  designation: string;
  toEmailIds: string;
  branchTelephone: string;
  branchType: string; // '' = first real option
  allowAddStock: boolean;
  allowAddCurrencyNote: boolean;
  licenseAuthority: string;
  licenseDetails: string;
  licenseFromDate: string;
  licenseTillDate: string;
  category: string; // '' = leave as is
  isParentBranch: boolean;
  reportingBranch: string; // '' = leave as is
  isTreasuryBranch: boolean;
  treasuryBranch: string; // '' = leave as is
  treasuryType: string; // '' = first real option
  skipAtrs: boolean;
  atrsDealerName: string;
  isBackOffice: boolean;
  backOfficeBranch: string; // '' = first real option (when the list is enabled)
  allowTranForNonAccHolder: 'YES' | 'NO';
  allowTranForAccHolder: 'YES' | 'NO';
  systemHandOff: boolean;
  isMigrated: boolean;
  cutOffHour: string; // mandatory, default 23
  cutOffMinute: string; // default 59
  offMarketCutOffHour: string; // default 23
  offMarketCutOffMinute: string; // default 59
  treasuryRegion: string;
  orderedProductCode: string;
  remarks: string;
  branchRetCode: string;
  isRbiReportingBranch: boolean;
  isNostroBranch: boolean;
  transactionLimitAmount: string;
  branchCcyLimit: string;
  branchWiseVaultingLimit: string;
  nonAccountHolderTranNotPermitted: boolean;
  highPriorityBranch: boolean;
  branchPoolAccount: string;

  // ---- Mapping :: Details / Communication :: Details
  mappingProduct: string; // '' = keep the default "Select All"
  mappingCurrency: string; // '' = keep the default "Select All"
  communication: string; // '' = first real option
  communicationCode: string;
  swiftCode: string; // used instead of communicationCode when the Communication type is SWIFT (8 or 11 chars)

  // ---- Only used if the form has a Location Mapping / effective dates section
  location: string;
  effectiveFrom: string;
  effectiveTill: string;
}

export const requiredBusinessPartnerBranchEnvironment = [
  'BRANCH_PARTNER_NAME',
  'BRANCH_ADDRESS_LINE_1',
  'BRANCH_ADDRESS_LINE_2',
  'BRANCH_ADDRESS_LINE_3',
  'BRANCH_COUNTRY',
  'BRANCH_STATE',
  'BRANCH_CITY',
  'BRANCH_PIN_CODE',
  'BRANCH_TELEPHONE',
] as const;

// Optional .env keys (a default is used when missing, '' means "leave the field alone"):
//   BRANCH_PARTNER_TYPE (dropdown text, default "Branch"), BRANCH_VALIDITY_YEARS (default 5),
//   BRANCH_CODE, BRANCH_FAX, BRANCH_CONTACT_TELEPHONE, BRANCH_TYPE, BRANCH_LICENSE_AUTHORITY,
//   BRANCH_CATEGORY, BRANCH_REPORTING_BRANCH, BRANCH_TREASURY_BRANCH, BRANCH_TREASURY_TYPE,
//   BRANCH_BACK_OFFICE_BRANCH, BRANCH_ATRS_DEALER_NAME, BRANCH_TREASURY_REGION,
//   BRANCH_ORDERED_PRODUCT_CODE, BRANCH_RET_CODE, BRANCH_TRANSACTION_LIMIT,
//   BRANCH_CCY_LIMIT (default 1000000), BRANCH_VAULTING_LIMIT, BRANCH_POOL_ACCOUNT,
//   BRANCH_CUTOFF_HH / _MM (default 23:59), BRANCH_OFF_MARKET_CUTOFF_HH / _MM (default 23:59),
//   BRANCH_MAPPING_PRODUCT, BRANCH_MAPPING_CURRENCY,
//   BRANCH_COMMUNICATION (or BRANCH_COMMUNICATION_TYPE), BRANCH_COMMUNICATION_CODE, BRANCH_SWIFT_CODE (default ICICINBB), BRANCH_LOCATION
// Tick-box keys (Y / YES / TRUE / 1 to tick): BRANCH_ALLOW_ADD_STOCK, BRANCH_ALLOW_ADD_CURRENCY_NOTE,
//   BRANCH_IS_PARENT_BRANCH, BRANCH_IS_TREASURY_BRANCH, BRANCH_SKIP_ATRS, BRANCH_IS_BACK_OFFICE,
//   BRANCH_SYSTEM_HANDOFF, BRANCH_IS_MIGRATED, BRANCH_IS_RBI_REPORTING, BRANCH_IS_NOSTRO,
//   BRANCH_NON_ACC_HOLDER_TRAN_NOT_PERMITTED, BRANCH_HIGH_PRIORITY
// Radio keys (YES / NO, default NO): BRANCH_ALLOW_TRAN_NON_ACC_HOLDER, BRANCH_ALLOW_TRAN_ACC_HOLDER

function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = date.toLocaleString('en', { month: 'short' });
  return `${day}-${month}-${date.getFullYear()}`;
}

const flag = (value: string | undefined) => /^(y|yes|true|1)$/i.test((value ?? '').trim());
const yesNo = (value: string | undefined): 'YES' | 'NO' => (/^(y|yes|true|1)$/i.test((value ?? '').trim()) ? 'YES' : 'NO');
const text = (value: string | undefined) => value?.trim() ?? '';

/**
 * @param applicationDate The business date shown in the application's header banner
 *   ("Date: 29-Nov-2026"). All dates are derived from it, NOT from the PC clock, because
 *   the app rejects e.g. a License From Date later than its own application date.
 */
export function createBusinessPartnerBranchData(
  env: Record<string, string | undefined>,
  runId: string,
  applicationDate: Date = new Date(),
): BusinessPartnerBranchData {
  const codeSuffix = runId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  const today = new Date(applicationDate);
  // "Till" dates are set well beyond a year so the record never expires during testing.
  const validityYears = Number(env.BRANCH_VALIDITY_YEARS) > 1 ? Number(env.BRANCH_VALIDITY_YEARS) : 5;
  const tillDate = new Date(today);
  tillDate.setFullYear(today.getFullYear() + validityYears);
  const configuredPartnerName = env.BRANCH_PARTNER_NAME?.trim() || 'Playwright Branch Partner';
  const toEmailIds = `branch-${codeSuffix.toLowerCase()}@example.com`;

  return {
    partnerName: `${configuredPartnerName} ${codeSuffix}`,
    addressLines: [
      env.BRANCH_ADDRESS_LINE_1?.trim() || `Automation Address ${codeSuffix}`,
      env.BRANCH_ADDRESS_LINE_2?.trim() || 'Business Partner Test Address',
      env.BRANCH_ADDRESS_LINE_3?.trim() || 'Business Partner Address Line 3',
    ],
    country: env.BRANCH_COUNTRY ?? '',
    state: env.BRANCH_STATE ?? '',
    city: env.BRANCH_CITY ?? '',
    pinCode: env.BRANCH_PIN_CODE ?? '',
    telephone: env.BRANCH_TELEPHONE ?? '',
    fax: env.BRANCH_FAX?.trim() || env.BRANCH_TELEPHONE || '',

    branchCode: env.BRANCH_CODE?.trim() || `PW${codeSuffix.slice(-5)}`,
    personName: 'VATSAL TALAVIA',
    designation: 'SDET Engineer',
    toEmailIds,
    branchTelephone: env.BRANCH_CONTACT_TELEPHONE?.trim() || env.BRANCH_TELEPHONE || '9999999999',
    branchType: text(env.BRANCH_TYPE),
    allowAddStock: flag(env.BRANCH_ALLOW_ADD_STOCK),
    allowAddCurrencyNote: flag(env.BRANCH_ALLOW_ADD_CURRENCY_NOTE),
    licenseAuthority: env.BRANCH_LICENSE_AUTHORITY?.trim() || 'Regulatory',
    licenseDetails: `Playwright test license ${codeSuffix}`,
    licenseFromDate: formatDate(today),
    licenseTillDate: formatDate(tillDate),
    category: text(env.BRANCH_CATEGORY),
    isParentBranch: flag(env.BRANCH_IS_PARENT_BRANCH),
    reportingBranch: text(env.BRANCH_REPORTING_BRANCH),
    isTreasuryBranch: flag(env.BRANCH_IS_TREASURY_BRANCH),
    treasuryBranch: text(env.BRANCH_TREASURY_BRANCH),
    treasuryType: text(env.BRANCH_TREASURY_TYPE),
    skipAtrs: flag(env.BRANCH_SKIP_ATRS),
    atrsDealerName: text(env.BRANCH_ATRS_DEALER_NAME),
    isBackOffice: flag(env.BRANCH_IS_BACK_OFFICE),
    backOfficeBranch: text(env.BRANCH_BACK_OFFICE_BRANCH),
    allowTranForNonAccHolder: yesNo(env.BRANCH_ALLOW_TRAN_NON_ACC_HOLDER),
    allowTranForAccHolder: yesNo(env.BRANCH_ALLOW_TRAN_ACC_HOLDER),
    systemHandOff: flag(env.BRANCH_SYSTEM_HANDOFF),
    isMigrated: flag(env.BRANCH_IS_MIGRATED),
    // Mandatory: the app rejects the default 00:00 with "Please Enter Cut Off Time"
    cutOffHour: text(env.BRANCH_CUTOFF_HH) || '23',
    cutOffMinute: text(env.BRANCH_CUTOFF_MM) || '59',
    offMarketCutOffHour: text(env.BRANCH_OFF_MARKET_CUTOFF_HH) || '23',
    offMarketCutOffMinute: text(env.BRANCH_OFF_MARKET_CUTOFF_MM) || '59',
    treasuryRegion: text(env.BRANCH_TREASURY_REGION),
    orderedProductCode: text(env.BRANCH_ORDERED_PRODUCT_CODE),
    remarks: `Vatsy Branch test ${codeSuffix}`,
    branchRetCode: text(env.BRANCH_RET_CODE),
    isRbiReportingBranch: flag(env.BRANCH_IS_RBI_REPORTING),
    isNostroBranch: flag(env.BRANCH_IS_NOSTRO),
    transactionLimitAmount: text(env.BRANCH_TRANSACTION_LIMIT),
    branchCcyLimit: env.BRANCH_CCY_LIMIT?.trim() || '1000000',
    branchWiseVaultingLimit: text(env.BRANCH_VAULTING_LIMIT),
    nonAccountHolderTranNotPermitted: flag(env.BRANCH_NON_ACC_HOLDER_TRAN_NOT_PERMITTED),
    highPriorityBranch: flag(env.BRANCH_HIGH_PRIORITY),
    branchPoolAccount: text(env.BRANCH_POOL_ACCOUNT),

    mappingProduct: text(env.BRANCH_MAPPING_PRODUCT),
    mappingCurrency: text(env.BRANCH_MAPPING_CURRENCY),
    communication: text(env.BRANCH_COMMUNICATION) || text(env.BRANCH_COMMUNICATION_TYPE),
    communicationCode: env.BRANCH_COMMUNICATION_CODE?.trim() || toEmailIds,
    swiftCode: env.BRANCH_SWIFT_CODE?.trim() || 'ICICINBB',

    location: text(env.BRANCH_LOCATION),
    effectiveFrom: formatDate(today),
    effectiveTill: formatDate(tillDate),
  };
}
