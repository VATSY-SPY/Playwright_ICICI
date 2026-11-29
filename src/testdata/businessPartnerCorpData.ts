import { createLeiCode } from './businessPartnerFFMCData';

export interface BusinessPartnerCorpData {
  // Business Partner :: Details (main frame)
  partnerName: string;
  addressLines: [string, string, string];
  country: string;
  state: string;
  city: string;
  pinCode: string;
  telephone: string;
  fax: string;
  // Add : Corp :: Details
  customerCode: string;
  retMurexCode: string;
  retMurexDefaultDealer: string;
  personName: string;
  designation: string;
  toEmailIds: string;
  mobileNumber: string;
  ccEmailIds: string;
  bccEmailIds: string;
  homeBranchCode: string;
  treasuryBranchCode: string;
  leiCode: string;
  leiExpiryDate: string;
  counterPartyCode: string;
  remark: string;
  // Account :: Details > Customer Account : Details
  accountNumber: string;
  accountType: string;
  accountCurrency: string;
  accountProductCode: string;
  accountCustomerId: string;
  // Mapping :: Details
  mappingBranch: string;
  mappingProduct: string;
  mappingCurrency: string;
  // Communication :: Details
  communication: string;
  communicationCode: string;
  // Location Mapping + effective dates
  location: string;
  effectiveFrom: string;
  effectiveTill: string;
}

/** Fields that are mandatory on the Corp form and have no sensible default. */
export const requiredBusinessPartnerCorpEnvironment = [
  'CORP_PARTNER_NAME',
  'CORP_ADDRESS_LINE_1',
  'CORP_ADDRESS_LINE_2',
  'CORP_COUNTRY',
  'CORP_STATE',
  'CORP_CITY',
  'CORP_PIN_CODE',
  'CORP_HOME_BRANCH_CODE',
  'CORP_ACCOUNT_NUMBER',
  'CORP_CUSTOMER_ID',
  'CORP_LOCATION',
] as const;

// Optional .env keys (defaults are used when missing):
//   CORP_VALIDITY_YEARS (default 5), CORP_PARTNER_TYPE (default "Corp"),
//   CORP_CUSTOMER_CODE (default C + run id), CORP_RET_MUREX_CODE, CORP_RET_MUREX_DEFAULT_DEALER,
//   CORP_TREASURY_BRANCH_CODE, CORP_LEI_CODE, CORP_SKIP_LEI (Y = leave LEI blank),
//   CORP_TELEPHONE, CORP_FAX, CORP_ADDRESS_LINE_3,
//   CORP_ACCOUNT_TYPE / CORP_ACCOUNT_CURRENCY (default: first real option), CORP_ACCOUNT_PRODUCT_CODE,
//   CORP_MAPPING_BRANCH / _PRODUCT / _CURRENCY (default "Select All"),
//   CORP_COMMUNICATION_TYPE + CORP_COMMUNICATION_CODE (communication row is skipped when no type is set)

function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = date.toLocaleString('en', { month: 'short' });
  return `${day}-${month}-${date.getFullYear()}`;
}

/**
 * @param applicationDate The business date shown in the application's header banner
 *   ("Date: 29-Nov-2026"). All dates are derived from it, NOT from the PC clock.
 */
export function createBusinessPartnerCorpData(
  env: Record<string, string | undefined>,
  runId: string,
  applicationDate: Date = new Date(),
): BusinessPartnerCorpData {
  const codeSuffix = runId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  const today = new Date(applicationDate);
  const validityYears = Number(env.CORP_VALIDITY_YEARS) > 1 ? Number(env.CORP_VALIDITY_YEARS) : 5;
  const nextYear = new Date(today);
  nextYear.setFullYear(today.getFullYear() + validityYears);
  const configuredPartnerName = env.CORP_PARTNER_NAME?.trim() || 'Playwright Corp Partner';
  const toEmailIds = `corp-${codeSuffix.toLowerCase()}@example.com`;
  const skipLei = env.CORP_SKIP_LEI?.trim().toUpperCase() === 'Y';

  return {
    partnerName: `${configuredPartnerName} ${codeSuffix}`,
    addressLines: [
      env.CORP_ADDRESS_LINE_1?.trim() || `Automation Address ${codeSuffix}`,
      env.CORP_ADDRESS_LINE_2?.trim() || 'Business Partner Test Address',
      env.CORP_ADDRESS_LINE_3?.trim() || 'Business Partner Address Line 3',
    ],
    country: env.CORP_COUNTRY ?? '',
    state: env.CORP_STATE ?? '',
    city: env.CORP_CITY ?? '',
    pinCode: env.CORP_PIN_CODE ?? '',
    telephone: env.CORP_TELEPHONE?.trim() ?? '',
    fax: env.CORP_FAX?.trim() || env.CORP_TELEPHONE?.trim() || '',
    customerCode: env.CORP_CUSTOMER_CODE?.trim() || `C${codeSuffix}`,
    retMurexCode: env.CORP_RET_MUREX_CODE?.trim() ?? '',
    retMurexDefaultDealer: env.CORP_RET_MUREX_DEFAULT_DEALER?.trim() ?? '',
    personName: 'VATSAL TALAVIA',
    designation: 'SDET Engineer',
    toEmailIds,
    mobileNumber: '9999999999',
    ccEmailIds: `corp-cc-${codeSuffix.toLowerCase()}@example.com`,
    bccEmailIds: `corp-bcc-${codeSuffix.toLowerCase()}@example.com`,
    homeBranchCode: env.CORP_HOME_BRANCH_CODE ?? '',
    treasuryBranchCode: env.CORP_TREASURY_BRANCH_CODE?.trim() ?? '',
    leiCode: skipLei ? '' : env.CORP_LEI_CODE?.trim() || createLeiCode(runId),
    leiExpiryDate: skipLei ? '' : formatDate(nextYear),
    counterPartyCode: `CP${codeSuffix}`,
    remark: `Vatsy Corp test ${codeSuffix}`,
    accountNumber: env.CORP_ACCOUNT_NUMBER ?? '',
    // Empty = the first real option in the dropdown is used
    accountType: env.CORP_ACCOUNT_TYPE?.trim() ?? '',
    accountCurrency: env.CORP_ACCOUNT_CURRENCY?.trim() ?? '',
    accountProductCode: env.CORP_ACCOUNT_PRODUCT_CODE?.trim() ?? '',
    accountCustomerId: env.CORP_CUSTOMER_ID ?? '',
    mappingBranch: env.CORP_MAPPING_BRANCH?.trim() || 'Select All',
    mappingProduct: env.CORP_MAPPING_PRODUCT?.trim() || 'Select All',
    mappingCurrency: env.CORP_MAPPING_CURRENCY?.trim() || 'Select All',
    communication: env.CORP_COMMUNICATION_TYPE?.trim() ?? env.CORP_COMMUNICATION?.trim() ?? '',
    communicationCode: env.CORP_COMMUNICATION_CODE?.trim() ?? '',
    location: env.CORP_LOCATION ?? '',
    effectiveFrom: formatDate(today),
    effectiveTill: formatDate(nextYear),
  };
}
