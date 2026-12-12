export interface HealCandidate {
  selector: string;
  strategy: string;
  matchCount: number;
  visible: boolean;
  reasoning: string;
}

export interface RejectedCandidate {
  selector: string;
  reason: string;
}

export interface HealReport {
  verified: HealCandidate[];
  rejected: RejectedCandidate[];
  unavailableReason?: string;
  failedSelector: string;
  intent: string;
}
