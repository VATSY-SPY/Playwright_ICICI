import { createLeiCode } from './businessPartnerFFMCData';

export interface BusinessPartnerSupplierData {
  // Business Partner :: Details (main frame)
  partnerName: string;
  addressLines: [string, string, string];
  country: string;
  state: string;
  city: string;
  pinCode: string;
  telephone: string;
  fax: string;
  // Add Supplier :: Details
  supplierShortName: string;
  supplierCode: string;
  bicCode: string;
  giin: string;
  contactNo: string;
  emailId: string;
  ccEmailIds: string;
  bccEmailIds: string;
  leiCode: string;
  leiExpiryDate: string;
  // Account Details > Mapping : Details
  accountNumber: string;
  accountCurrency: string;
  currencyType: string;
  // Effective dates
  effectiveFrom: string;
  effectiveTill: string;
}

/** Fields that are mandatory on the Supplier form and have no sensible default. */
export const requiredBusinessPartnerSupplierEnvironment = [
  'SUPPLIER_PARTNER_NAME',
  'SUPPLIER_ADDRESS_LINE_1',
  'SUPPLIER_ADDRESS_LINE_2',
  'SUPPLIER_COUNTRY',
  'SUPPLIER_STATE',
  'SUPPLIER_CITY',
  'SUPPLIER_PIN_CODE',
  'SUPPLIER_ACCOUNT_NUMBER',
] as const;

// Optional .env keys (defaults are used when missing):
//   SUPPLIER_VALIDITY_YEARS (default 5), SUPPLIER_PARTNER_TYPE (default "Supplier"),
//   SUPPLIER_SHORT_NAME, SUPPLIER_CODE (default: generated per run),
//   SUPPLIER_BIC_CODE (default ICICINBB), SUPPLIER_GIIN (default: generated per run),
//   SUPPLIER_CONTACT_NO, SUPPLIER_EMAIL_ID, SUPPLIER_LEI_CODE, SUPPLIER_SKIP_LEI (Y = leave LEI blank),
//   SUPPLIER_ACCOUNT_CURRENCY (default: first real option), SUPPLIER_CURRENCY_TYPE (Nostro | Non-Nostro, default Nostro),
//   SUPPLIER_TELEPHONE, SUPPLIER_FAX, SUPPLIER_ADDRESS_LINE_3

function formatDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = date.toLocaleString('en', { month: 'short' });
  return `${day}-${month}-${date.getFullYear()}`;
}

/** 3 characters (A-Z, 0-9) that change with every run: 46,656 combinations. */
function shortRunCode(runId: string): string {
  const digits = Number(runId.replace(/\D/g, ''));
  const base = Number.isFinite(digits) && digits > 0 ? digits : Date.now();
  return base.toString(36).toUpperCase().slice(-3).padStart(3, '0');
}

/**
 * @param applicationDate The business date shown in the application's header banner
 *   ("Date: 29-Nov-2026"). All dates are derived from it, NOT from the PC clock.
 */
export function createBusinessPartnerSupplierData(
  env: Record<string, string | undefined>,
  runId: string,
  applicationDate: Date = new Date(),
): BusinessPartnerSupplierData {
  const codeSuffix = runId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
  const today = new Date(applicationDate);
  const validityYears = Number(env.SUPPLIER_VALIDITY_YEARS) > 1 ? Number(env.SUPPLIER_VALIDITY_YEARS) : 5;
  const nextYear = new Date(today);
  nextYear.setFullYear(today.getFullYear() + validityYears);
  const configuredPartnerName = env.SUPPLIER_PARTNER_NAME?.trim() || 'Playwright Supplier Partner';
  const skipLei = env.SUPPLIER_SKIP_LEI?.trim().toUpperCase() === 'Y';
  const lowerSuffix = codeSuffix.toLowerCase();

  return {
    partnerName: `${configuredPartnerName} ${codeSuffix}`,
    addressLines: [
      env.SUPPLIER_ADDRESS_LINE_1?.trim() || `Automation Address ${codeSuffix}`,
      env.SUPPLIER_ADDRESS_LINE_2?.trim() || 'Business Partner Test Address',
      env.SUPPLIER_ADDRESS_LINE_3?.trim() || 'Business Partner Address Line 3',
    ],
    country: env.SUPPLIER_COUNTRY ?? '',
    state: env.SUPPLIER_STATE ?? '',
    city: env.SUPPLIER_CITY ?? '',
    pinCode: env.SUPPLIER_PIN_CODE ?? '',
    telephone: env.SUPPLIER_TELEPHONE?.trim() ?? '',
    fax: env.SUPPLIER_FAX?.trim() || env.SUPPLIER_TELEPHONE?.trim() || '',
    supplierShortName: env.SUPPLIER_SHORT_NAME?.trim() || `SUP${codeSuffix}`,
    // The Supplier Code field accepts only 4 characters: "S" + 3 base-36 characters from the run id
    supplierCode: env.SUPPLIER_CODE?.trim() || `S${shortRunCode(runId)}`,
    bicCode: env.SUPPLIER_BIC_CODE?.trim() || 'ICICINBB',
    // GIIN layout: 6 characters . 5 characters . 2 letters . 3 digits (e.g. AB12CD.12345.LE.356)
    giin: env.SUPPLIER_GIIN?.trim() || `${codeSuffix.slice(0, 6)}.${codeSuffix.slice(-5)}.LE.356`,
    contactNo: env.SUPPLIER_CONTACT_NO?.trim() || '9999999999',
    emailId: env.SUPPLIER_EMAIL_ID?.trim() || `supplier-${lowerSuffix}@example.com`,
    ccEmailIds: `supplier-cc-${lowerSuffix}@example.com`,
    bccEmailIds: `supplier-bcc-${lowerSuffix}@example.com`,
    leiCode: skipLei ? '' : env.SUPPLIER_LEI_CODE?.trim() || createLeiCode(runId),
    leiExpiryDate: skipLei ? '' : formatDate(nextYear),
    accountNumber: env.SUPPLIER_ACCOUNT_NUMBER ?? '',
    // Empty = the first real option in the dropdown is used
    accountCurrency: env.SUPPLIER_ACCOUNT_CURRENCY?.trim() ?? '',
    currencyType: env.SUPPLIER_CURRENCY_TYPE?.trim() || 'Nostro',
    effectiveFrom: formatDate(today),
    effectiveTill: formatDate(nextYear),
  };
}
