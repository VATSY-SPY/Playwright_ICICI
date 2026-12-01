export type FxDebitAccountType = 'Customer Account' | 'Branch Pool Account';

export interface FxBranchPoolData {
  branchPoolAccountNumber: string;
  customerAccountTranId: string;
  /** dd-Mon-yyyy. Optional: when empty the app's prefilled/Txn date is kept. */
  transactionDate?: string;
  tranId: string;
  partTranSerialNumber: string;
}

export interface FxTransactionData {
  entityName: string;
  accountNumber: string;
  orderReference: string;
  debitAccountType: FxDebitAccountType;
  branchPool?: FxBranchPoolData;
}

export interface FxManualPostingData {
  fcTransactionReference: string;
  iCoreTransactionReference: string;
  debitAccountNumber: string;
  creditAccountNumber: string;
  remark: string;
}

function requiredValue(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim();
  if (!value || /^<[^<>]+>$/.test(value)) {
    throw new Error(`Replace the ${name} placeholder with an approved value in the local environment.`);
  }
  return value;
}

export function createFxTransactionData(
  env: Record<string, string | undefined>,
): FxTransactionData {
  return {
    entityName: requiredValue(env, 'FX_ENTITY_NAME'),
    accountNumber: requiredValue(env, 'FX_ACCOUNT_NUMBER'),
    orderReference: requiredValue(env, 'FX_ORDER_REFERENCE'),
    debitAccountType: 'Customer Account',
  };
}

export function createFxBranchPoolTransactionData(
  env: Record<string, string | undefined>,
): FxTransactionData {
  return {
    entityName: requiredValue(env, 'FX_ENTITY_NAME'),
    // Not used for Branch Pool, kept so the shared shape stays valid.
    accountNumber: env.FX_ACCOUNT_NUMBER?.trim() ?? '',
    orderReference:
      env.FX_BRANCH_POOL_ORDER_REFERENCE?.trim() || requiredValue(env, 'FX_ORDER_REFERENCE'),
    debitAccountType: 'Branch Pool Account',
    branchPool: {
      branchPoolAccountNumber: requiredValue(env, 'FX_BRANCH_POOL_ACC_NO'),
      customerAccountTranId: requiredValue(env, 'FX_CUSTOMER_ACCOUNT_TRAN_ID'),
      transactionDate: env.FX_TRANS_DATE?.trim() || undefined,
      tranId: requiredValue(env, 'FX_TRAN_ID'),
      partTranSerialNumber: requiredValue(env, 'FX_PART_TRAN_SERIAL_NUMBER'),
    },
  };
}

export function createFxManualPostingData(
  env: Record<string, string | undefined>,
): FxManualPostingData {
  return {
    fcTransactionReference: requiredValue(env, 'FX_FC_REF'),
    iCoreTransactionReference: requiredValue(env, 'FX_ICORE_REF'),
    debitAccountNumber: requiredValue(env, 'FX_MANUAL_DEBIT_ACCOUNT'),
    creditAccountNumber: requiredValue(env, 'FX_MANUAL_CREDIT_ACCOUNT'),
    remark: requiredValue(env, 'FX_MANUAL_REMARK'),
  };
}
