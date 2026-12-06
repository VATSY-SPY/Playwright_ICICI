import fs from 'fs';
import path from 'path';

function parseCsv(input: Buffer): Record<string, string>[] {
  const text = input.toString('utf8').replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ',') {
      row.push(field.trim());
      field = '';
    } else if (char === '\n' || char === '\r') {
      row.push(field.trim());
      field = '';
      if (row.some(value => value !== '')) rows.push(row);
      row = [];
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else {
      field += char;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some(value => value !== '')) rows.push(row);
  }

  const [headers = [], ...records] = rows;
  return records.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ''])));
}

/** Reads src/testdata/<file> and returns one object per row (header row = keys). */
export function readCsv<T = Record<string, string>>(file: string): T[] {
  const full = path.resolve(process.cwd(), 'src', 'testdata', file);
  return parseCsv(fs.readFileSync(full)) as T[];
}

export interface IndentRow {
  indentTo: 'Vault' | 'Client';
  consignmentType: string;   // blank = supplier/location flow, "2" = consignment flow
  supplierCode: string;
  locationName: string;
  consignmentRef: string;
  customerFilter: string;
  customerCode: string;
  bankBranchFilter: string;
  bankBranch: string;
  ccy: string;               // used to find the row in queues (AUD, THB, SGD ...)
  ccyValue: string;          // encoded <option value> of #selectedCurrency
  denomination: string;
  amount: string;
  nostro: string;
}

export interface UserRow {
  role: 'dealer' | 'creator' | 'manager' | 'stock';
  loginId: string;
  password: string;
}

export interface ClearanceRow {
  stage: 'creator' | 'manager';
  selectId: string;          // which checkbox (#selectId<N>) to tick in Indents In Process
  billEntryNumber: string;
  transportDocNumber: string;
  invoiceNumber: string;
  invoiceAmount: string;
  clearingAgent: string;
  logisticsPartner: string;
  landingLocation: string;   // optional
}

export const indents = () => readCsv<IndentRow>('indents.csv');
export const users = () => readCsv<UserRow>('users.csv');
export const clearance = () => readCsv<ClearanceRow>('clearance.csv');

/** settings.csv is key,value pairs. */
export function settings(): Record<string, string> {
  return Object.fromEntries(readCsv<{ key: string; value: string }>('settings.csv').map(r => [r.key, r.value]));
}
