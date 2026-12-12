export interface BuildSummary {
  runId: string;
  tests: Record<string, 'passed' | 'failed' | 'skipped' | 'timedOut'>;
}

export interface FlakyResult {
  flaky: string[];
  counts: {
    flaky: number;
    failing: number;
    total: number;
  };
  summary?: string;
}

export async function analyzeFlaky(
  _prev: BuildSummary,
  _curr: BuildSummary,
  _hasApiKey: boolean,
): Promise<FlakyResult> {
  return {
    flaky: [],
    counts: { flaky: 0, failing: 0, total: 0 },
  };
}
