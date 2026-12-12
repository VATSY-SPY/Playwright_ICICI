# Playwright ICICI APS

Playwright automation for the DealPro APS workflows.

## Setup

1. Install Node.js and the project dependencies:

   ```powershell
   npm install
   npx playwright install chromium
   ```

2. Copy `.env.example` to `.env` and set `BASE_URL` and the credentials for your authorized test accounts. Keep `.env` local; it is ignored by Git. User fixture rows have blank credentials; configure accounts in `.env`, not in `users.csv`.
3. Replace the sample rows in `src/testdata/indents.csv` and `clearance.csv` with valid, non-production test data for your DealPro test environment. Add any required local-only settings or consignment references to `settings.csv`; do not commit customer data or live references.

## Running tests

Run the complete test suite:

```powershell
npm test
```

Run the Treasury Indent tests:

```powershell
npm run test:indent
```

Without `SCENARIO_FILTER` or `SCENARIO_GROUP`, the indent spec runs its normal workflow test, starting at `START_FROM_STAGE`. To run workflow scenarios, set either or both selectors in `.env`; the current catalog contains 56 scenarios across four groups.

For a scenario run from an existing stage, set `START_FROM_STAGE` and provide one unique **Indent Ref No** for each selected scenario. References are assigned in the selected scenario order. For example:

```env
START_FROM_STAGE=indents_in_process
START_INDENT_REFS=000000IND00001,000000IND00002,000000IND00003
SCENARIO_FILTER=NEW-CLIENT-0[1-3]
SCENARIO_GROUP=NEW-CLIENT
```

`SCENARIO_FILTER` is a regular expression. To run scenarios 10–14, use `NEW-CLIENT-1[0-4]`; to run all 14 New Client scenarios, use `NEW-CLIENT-(0[1-9]|1[0-4])`. Keep `SCENARIO_GROUP=NEW-CLIENT` for either selection.

Do not use a Consignment Ref No in `START_INDENT_REFS`. For `creation`, scenario tests create their own indents and do not need existing indent references. Scenarios that cannot continue from the configured stage fail with an explanation.

These workflows submit changes to DealPro records, including delayed and cancelled statuses. Use only authorized test records in a non-production environment.

## Reports and diagnostics

The Playwright configuration captures screenshots and videos and includes a custom TTA HTML reporter. Reports are written to local report directories and ignored by Git.

New source hooks are included for RCA and flaky-test analysis, but AI analysis remains disabled until an approved provider is configured. No API key is required or assumed by the default configuration.

## Project structure

- `src/pages/`: Playwright page objects and workflow helpers.
- `src/tests/`: Playwright test suites.
- `src/testdata/`: CSV fixture data. Keep local fixture copies sanitized and separate from credentials.
- `src/utils/`: Custom reporting and self-healing utilities.
- `src/ai/`: Optional RCA and flaky-analysis integration hooks.

## Security

- Never commit `.env`, passwords, tokens, customer/account data, or live workflow references.
- Keep the sample CSV files sanitized; use only approved test data in local working copies.
