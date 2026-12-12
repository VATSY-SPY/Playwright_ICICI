export interface RcaVerdict {
  severity: string;
  priority: string;
  rootCause: string;
  fixes: string[];
}

export async function analyzeFailure(_input: {
  title: string;
  file: string;
  error: string;
  stack?: string;
}): Promise<RcaVerdict> {
  return {
    severity: 'Unknown',
    priority: 'Normal',
    rootCause: 'AI analysis is not configured.',
    fixes: [],
  };
}
