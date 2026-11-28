export interface BusinessPartnerADIIData {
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

export const requiredBusinessPartnerADIIEnvironment = [
  'ADII_PARTNER_NAME',
  'ADII_ADDRESS_LINE_1',
  'ADII_ADDRESS_LINE_2',
  'ADII_ADDRESS_LINE_3',
  'ADII_COUNTRY',
  'ADII_STATE',
  'ADII_CITY',
  'ADII_PIN_CODE',
  'ADII_TELEPHONE',
  'ADII_HOME_BRANCH_CODE',
  'ADII_TREASURY_BRANCH_CODE',
  'ADII_MAPPING_BRANCH',
  'ADII_MAPPING_PRODUCT',
  'ADII_MAPPING_CURRENCY',
  'ADII_ACCOUNT_NUMBER',
  'ADII_CUSTOMER_ID',
  'ADII_LOCATION',
] as const;

// Optional .env keys (defaults are used when missing):
//   ADII_VALIDITY_YEARS (default 5), ADII_LICENSE_AUTHORITY, ADII_PAYMENT_MODE, ADII_COMMUNICATION, ADII_COMMUNICATION_CODE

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
export function createBusinessPartnerADIIData(
  env: Record<string, string | undefined>,
  runId: string,
  applicationDate: Date = new Date(),
): BusinessPartnerADIIData {
  const codeSuffix = runId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  const today = new Date(applicationDate);
  // All "Till" / "Expiry" dates are set well beyond a year so the record never expires during
  // testing. Override with ADII_VALIDITY_YEARS in .env if the application limits the range.
  const validityYears = Number(env.ADII_VALIDITY_YEARS) > 1 ? Number(env.ADII_VALIDITY_YEARS) : 5;
  const nextYear = new Date(today);
  nextYear.setFullYear(today.getFullYear() + validityYears);
  const configuredPartnerName = env.ADII_PARTNER_NAME?.trim() || 'Playwright ADII Partner';
  const toEmailIds = `adii-${codeSuffix.toLowerCase()}@example.com`;

  return {
    partnerName: `${configuredPartnerName} ${codeSuffix}`,
    addressLines: [
      env.ADII_ADDRESS_LINE_1?.trim() || `Automation Address ${codeSuffix}`,
      env.ADII_ADDRESS_LINE_2?.trim() || 'Business Partner Test Address',
      env.ADII_ADDRESS_LINE_3?.trim() || 'Business Partner Address Line 3',
    ],
    country: env.ADII_COUNTRY ?? '',
    state: env.ADII_STATE ?? '',
    city: env.ADII_CITY ?? '',
    pinCode: env.ADII_PIN_CODE ?? '',
    telephone: env.ADII_TELEPHONE ?? '',
    fax: env.ADII_TELEPHONE ?? '',
    partnerCode: `A${codeSuffix}`,
    personName: 'Playwright Test Contact',
    toEmailIds,
    ccEmailIds: `adii-cc-${codeSuffix.toLowerCase()}@example.com`,
    bccEmailIds: `adii-bcc-${codeSuffix.toLowerCase()}@example.com`,
    designation: 'Automation Contact',
    mobileNumber: '9999999999',
    homeBranchCode: env.ADII_HOME_BRANCH_CODE ?? '',
    treasuryBranchCode: env.ADII_TREASURY_BRANCH_CODE ?? '',
    licenseAuthority: env.ADII_LICENSE_AUTHORITY ?? 'Regulatory',
    licenseDetails: `Playwright test license ${codeSuffix}`,
    licenseFromDate: formatDate(today),
    licenseTillDate: formatDate(nextYear),
    leiCode: env.ADII_LEI_CODE?.trim() || createLeiCode(runId),
    leiExpiryDate: formatDate(nextYear),
    counterPartyCode: `CP${codeSuffix}`,
    remark: `Playwright ADII test ${codeSuffix}`,
    mappingBranch: env.ADII_MAPPING_BRANCH ?? '',
    mappingProduct: env.ADII_MAPPING_PRODUCT ?? '',
    mappingCurrency: env.ADII_MAPPING_CURRENCY ?? '',
    // Empty = the first real option in the dropdown is used
    paymentMode: env.ADII_PAYMENT_MODE ?? 'CASA',
    accountNumber: env.ADII_ACCOUNT_NUMBER ?? '',
    customerId: env.ADII_CUSTOMER_ID ?? '',
    communication: env.ADII_COMMUNICATION ?? '',
    communicationCode: env.ADII_COMMUNICATION_CODE ?? toEmailIds,
    location: env.ADII_LOCATION ?? '',
    effectiveFrom: formatDate(today),
    effectiveTill: formatDate(nextYear),
  };
}
