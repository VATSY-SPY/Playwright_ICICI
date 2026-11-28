export interface FxTransactionData {
  entityName: string;
  accountNumber: string;
  orderReference: string;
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
