export const RULE_CLASSIFICATIONS: Readonly<{
  RULE_BREACH: "RULE_BREACH";
  ACCOUNT_STATE: "ACCOUNT_STATE";
  SYSTEM_RESTRICTION: "SYSTEM_RESTRICTION";
  MISSING_INFORMATION: "MISSING_INFORMATION";
  UNVERIFIED_FINANCIAL: "UNVERIFIED_FINANCIAL";
  UNSUPPORTED_INSTRUMENT: "UNSUPPORTED_INSTRUMENT";
  INVALID_CONFIGURATION: "INVALID_CONFIGURATION";
}>;

export type RuleClassification =
  (typeof RULE_CLASSIFICATIONS)[keyof typeof RULE_CLASSIFICATIONS];

export function classifyUnavailableFinancial(financialStatus: string | null | undefined): RuleClassification;
export function isHardBlockConsequence(consequence: string | null | undefined): boolean;
export function isUnverifiedClassification(classification: string | null | undefined): boolean;
export function deriveVerdict(
  triggeredRules: ReadonlyArray<{ consequence?: string | null; classification?: string | null }>,
): "ACCEPT" | "WARN" | "BLOCK" | "UNVERIFIED";
export function getSubmissionDisposition(
  verdict: string | null | undefined,
): "accepted" | "warned" | "blocked";
