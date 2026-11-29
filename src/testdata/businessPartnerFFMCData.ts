export interface BusinessPartnerFFMCData {
  partnerName: string;
  addressLines: [string, string, string];
  country: string;
  state: string;
  city: string;
  pinCode: string;
  telephone: string;
  fax: string;
  partnerCode: string;
  personName: string;
  toEmailIds: string;
  ccEmailIds: string;
  bccEmailIds: string;
  designation: string;
  mobileNumber: string;
  homeBranchCode: string;
  treasuryBranchCode: string;
  licenseAuthority: string;
  licenseDetails: string;
  licenseFromDate: string;
  licenseTillDate: string;
  leiCode: string;
  leiExpiryDate: string;
  counterPartyCode: string;
  remark: string;
  mappingBranch: string;
  mappingProduct: string;
  mappingCurrency: string;
  paymentMode: string;
  accountNumber: string;
  customerId: string;
  communication: string;
  communicationCode: string;
  location: string;
  effectiveFrom: string;
  effectiveTill: string;
}

export const requiredBusinessPartnerFFMCEnvironment = [
  'FFMC_PARTNER_NAME',
  'FFMC_ADDRESS_LINE_1',
  'FFMC_ADDRESS_LINE_2',
  'FFMC_ADDRESS_LINE_3',
  'FFMC_COUNTRY',
  'FFMC_STATE',
  'FFMC_CITY',
  'FFMC_PIN_CODE',
  'FFMC_TELEPHONE',
  'FFMC_HOME_BRANCH_CODE',
  'FFMC_TREASURY_BRANCH_CODE',
  'FFMC_MAPPING_BRANCH',
  'FFMC_MAPPING_PRODUCT',
  'FFMC_MAPPING_CURRENCY',
  'FFMC_ACCOUNT_NUMBER',
  'FFMC_CUSTOMER_ID',
  'FFMC_LOCATION',
] as const;

// Optional .env keys (defaults are used when missing):
//   FFMC_VALIDITY_YEARS (default 5), FFMC_LICENSE_AUTHORITY, FFMC_PAYMENT_MODE, FFMC_COMMUNICATION, FFMC_COMMUNICATION_CODE

function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = date.toLocaleString('en', { month: 'short' });
  return `${day}-${month}-${date.getFullYear()}`;
}

/**
 * Build a structurally valid LEI (ISO 17442): 20 characters, the last two being
 * ISO 7064 MOD 97-10 check digits. The application rejects anything else with
 * "LEI Code is incorrect, Kindly re-enter".
 */
export function createLeiCode(runId: string): string {
  const entity = runId
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .padStart(12, '0')
    .slice(-12);
  const base = `549300${entity}`; // 4-char prefix + "00" + 12-char entity id = 18 chars
  const numeric = [...`${base}00`]
    .map((char) => (/[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char))
    .join('');
  let remainder = 0;
  for (const digit of numeric) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  const checkDigits = String(98 - remainder).padStart(2, '0');
  return `${base}${checkDigits}`;
}

/**
 * @param applicationDate The business date shown in the application's header banner
 *   ("Date: 13-Dec-2025"). All dates are derived from it, NOT from the PC clock, because
 *   the app rejects e.g. a License From Date later than its own application date.
 */
export function createBusinessPartnerFFMCData(
  env: Record<string, string | undefined>,
  runId: string,
  applicationDate: Date = new Date(),
): BusinessPartnerFFMCData {
  const codeSuffix = runId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  const today = new Date(applicationDate);
  // All "Till" / "Expiry" dates are set well beyond a year so the record never expires during
  // testing. Override with FFMC_VALIDITY_YEARS in .env if the application limits the range.
  const validityYears = Number(env.FFMC_VALIDITY_YEARS) > 1 ? Number(env.FFMC_VALIDITY_YEARS) : 5;
  const nextYear = new Date(today);
  nextYear.setFullYear(today.getFullYear() + validityYears);
  const configuredPartnerName = env.FFMC_PARTNER_NAME?.trim() || 'Playwright FFMC Partner';
  const toEmailIds = `ffmc-${codeSuffix.toLowerCase()}@example.com`;

  return {
    partnerName: `${configuredPartnerName} ${codeSuffix}`,
    addressLines: [
      env.FFMC_ADDRESS_LINE_1?.trim() || `Automation Address ${codeSuffix}`,
      env.FFMC_ADDRESS_LINE_2?.trim() || 'Business Partner Test Address',
      env.FFMC_ADDRESS_LINE_3?.trim() || 'Business Partner Address Line 3',
    ],
    country: env.FFMC_COUNTRY ?? '',
    state: env.FFMC_STATE ?? '',
    city: env.FFMC_CITY ?? '',
    pinCode: env.FFMC_PIN_CODE ?? '',
    telephone: env.FFMC_TELEPHONE ?? '',
    fax: env.FFMC_FAX?.trim() || env.FFMC_TELEPHONE || '',
    partnerCode: `F${codeSuffix}`,
    personName: 'VATSAL TALAVIA',
    toEmailIds,
    ccEmailIds: `ffmc-cc-${codeSuffix.toLowerCase()}@example.com`,
    bccEmailIds: `ffmc-bcc-${codeSuffix.toLowerCase()}@example.com`,
    designation: 'SDET Engineer',
    mobileNumber: '9999999999',
    homeBranchCode: env.FFMC_HOME_BRANCH_CODE ?? '',
    treasuryBranchCode: env.FFMC_TREASURY_BRANCH_CODE ?? '',
    licenseAuthority: env.FFMC_LICENSE_AUTHORITY ?? 'Regulatory',
    licenseDetails: `Playwright test license ${codeSuffix}`,
    licenseFromDate: formatDate(today),
    licenseTillDate: formatDate(nextYear),
    leiCode: env.FFMC_LEI_CODE?.trim() || createLeiCode(runId),
    leiExpiryDate: formatDate(nextYear),
    counterPartyCode: `CP${codeSuffix}`,
    remark: `Vatsy FFMC test ${codeSuffix}`,
    mappingBranch: env.FFMC_MAPPING_BRANCH ?? '',
    mappingProduct: env.FFMC_MAPPING_PRODUCT ?? '',
    mappingCurrency: env.FFMC_MAPPING_CURRENCY ?? '',
    // Empty = the first real option in the dropdown is used
    paymentMode: env.FFMC_PAYMENT_MODE ?? 'CASA',
    accountNumber: env.FFMC_ACCOUNT_NUMBER ?? '',
    customerId: env.FFMC_CUSTOMER_ID ?? '',
    communication: env.FFMC_COMMUNICATION ?? env.FFMC_COMMUNICATION_TYPE ?? '',
    communicationCode: env.FFMC_COMMUNICATION_CODE ?? toEmailIds,
    location: env.FFMC_LOCATION ?? '',
    effectiveFrom: formatDate(today),
    effectiveTill: formatDate(nextYear),
  };
}
