import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Workbook } from 'exceljs';
import { expect, test } from 'playwright/test';
import { readTestData } from '../utils/testData';

test('readTestData reads CSV rows as strings and skips disabled rows', async () => {
  const rows = await readTestData<Record<string, string>>(resolve('src/testdata/LimitDefinationVatsy.csv'), {
    required: ['run', 'scenario', 'customer'],
  });

  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((row) => typeof row.customer === 'string')).toBe(true);
  expect(rows.every((row) => row.run.toUpperCase() !== 'N')).toBe(true);
});

test('readTestData reads the selected XLSX sheet as strings', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'playwright-test-data-'));
  const file = join(directory, 'limits.xlsx');

  try {
    const workbook = new Workbook();
    const worksheet = workbook.addWorksheet('Limits');
    worksheet.addRows([
      ['run', 'scenario', 'amount'],
      ['Y', '  sample  ', 25000],
      ['N', 'disabled', 500],
    ]);
    await workbook.xlsx.writeFile(file);

    const rows = await readTestData<Record<string, string>>(file, {
      sheet: 'Limits',
      required: ['scenario', 'amount'],
    });

    expect(rows).toEqual([{ run: 'Y', scenario: 'sample', amount: '25000' }]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
