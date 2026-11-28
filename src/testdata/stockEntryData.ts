export interface StockDetailsData {
  product: string;
  currency: string;
  denomination: string;
  quantity: string;
  issuer?: string;
  amexCode?: string;
  prefix?: string;
  numberOfBooks?: string;
  inventoryType?: string;
  bookSize?: string;
  from?: string;
  to?: string;
  consignmentRefNo?: string;
  indentRefNo?: string;
  remarks: string;
}

export interface StockEntryWorkflowData {
  addStock: {
    transactionType: string;
    details: StockDetailsData;
  };
  transferOutToTeller: {
    transactionType: string;
    tellerLoginId: string;
    details: StockDetailsData;
  };
}

export function createStockEntryData(runId: string, tellerLoginId: string): StockEntryWorkflowData {
  const referenceRunId = runId.replace(/[^a-zA-Z0-9]/g, '').slice(-8).padStart(8, '0');

  return {
    addStock: {
      transactionType: 'ADDSTOCK',
      details: {
        product: 'CN',
        currency: 'USD',
        denomination: '100',
        quantity: '100000',
        consignmentRefNo: `C${referenceRunId}A000000000`,
        indentRefNo: `I${referenceRunId}A0000`,
        remarks: `Playwright AddStock ${runId}`,
      },
    },
    transferOutToTeller: {
      transactionType: 'TRANSFEROUT',
      tellerLoginId,
      details: {
        product: 'CN',
        currency: 'USD',
        denomination: '100',
        quantity: '10000',
        consignmentRefNo: `T${referenceRunId}B000000000`,
        indentRefNo: `J${referenceRunId}B0000`,
        remarks: `Playwright Teller Transfer ${runId}`,
      },
    },
  };
}
