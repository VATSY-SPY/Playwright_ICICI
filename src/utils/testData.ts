import { extname } from 'node:path';
import { Workbook, type Worksheet } from 'exceljs';

export interface ReadOptions {
  /** Sheet name for .xlsx (defaults to the first sheet). Ignored for .csv */
  sheet?: string;
  /** Columns that must exist in the header row - fails fast with a clear message */
  required?: string[];
}

/**
 * Reads .xlsx and .csv files into an array of objects.
 *  - first row = column headers (must match the keys of your data interface)
 *  - every value is returned as a trimmed string
 *  - empty rows are skipped; rows with Run = N are skipped
 */
export async function readTestData<T>(file: string, opts: ReadOptions = {}): Promise<T[]> {
  const workbook = new Workbook();
  const extension = extname(file).toLowerCase();
  let worksheet: Worksheet | undefined;

  if (extension === '.csv') {
    worksheet = await workbook.csv.readFile(file);
  } else if (extension === '.xlsx') {
    await workbook.xlsx.readFile(file);
    const sheetName = opts.sheet ?? workbook.worksheets[0]?.name;
    worksheet = sheetName ? workbook.getWorksheet(sheetName) : undefined;
  } else {
    throw new Error(`Unsupported test data format "${extension || '(no extension)'}" in ${file}. Use .csv or .xlsx.`);
  }

  if (!worksheet) {
    const sheetName = opts.sheet ?? workbook.worksheets[0]?.name ?? '(first sheet)';
    throw new Error(`Sheet "${sheetName}" not found in ${file}. Available: ${workbook.worksheets.map((sheet) => sheet.name).join(', ')}`);
  }

  const headerRow = worksheet.getRow(1);
  const headers = Array.from({ length: headerRow.cellCount }, (_, index) =>
    headerRow.getCell(index + 1).text.trim(),
  );
  const missing = (opts.required ?? []).filter((column) => !headers.includes(column));
  if (missing.length) {
    throw new Error(`${file}: missing column(s) ${missing.join(', ')}. Found: ${headers.filter(Boolean).join(', ')}`);
  }

  const clean: Record<string, string>[] = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const values: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (header) values[header] = row.getCell(index + 1).text.trim();
    });
    if (Object.values(values).some((value) => value !== '')) clean.push(values);
  });

  return clean.filter((row) => (row.run ?? 'Y').toUpperCase() !== 'N') as T[];
}
