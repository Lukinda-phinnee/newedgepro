/**
 * Pure governance decision policy shared by the rule engine and its tests.
 *
 * Verdict state transitions:
 *   ACCEPT      no rule triggered; every mandatory financial check was verified.
 *   WARN        only warnings (or optional unverified metrics such as a missing
 *               take profit when a min-R:R rule is configured) were triggered.
 *   BLOCK       an actual rule breach or account-state restriction was triggered.
 *   UNVERIFIED  a mandatory financial input (risk, balance, conversion, daily
 *               loss) could not be verified, so the trade is blocked but the
 *               reason is missing/unverifiable information, not a breach.
 *
 * Only ACCEPT and WARN may be persisted. UNVERIFIED and BLOCK are fail-closed.
 */

export const RULE_CLASSIFICATIONS = Object.freeze({
  RULE_BREACH: "RULE_BREACH",
  ACCOUNT_STATE: "ACCOUNT_STATE",
  SYSTEM_RESTRICTION: "SYSTEM_RESTRICTION",
  MISSING_INFORMATION: "MISSING_INFORMATION",
  UNVERIFIED_FINANCIAL: "UNVERIFIED_FINANCIAL",
  UNSUPPORTED_INSTRUMENT: "UNSUPPORTED_INSTRUMENT",
  INVALID_CONFIGURATION: "INVALID_CONFIGURATION",
});

const HARD_BLOCK_CONSEQUENCES = new Set([
  "BLOCK",
  "BLOCK_TRADE",
  "LOCK_ACCOUNT",
  "COOLDOWN",
]);

const UNVERIFIED_CLASSIFICATIONS = new Set([
  RULE_CLASSIFICATIONS.MISSING_INFORMATION,
  RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL,
  RULE_CLASSIFICATIONS.UNSUPPORTED_INSTRUMENT,
  RULE_CLASSIFICATIONS.INVALID_CONFIGURATION,
]);

/**
 * Classify why a financial metric could not be verified from the engine status.
 */
export function classifyUnavailableFinancial(financialStatus) {
  if (financialStatus === "UNSUPPORTED_INSTRUMENT") {
    return RULE_CLASSIFICATIONS.UNSUPPORTED_INSTRUMENT;
  }
  if (financialStatus === "INVALID_INPUT") {
    return RULE_CLASSIFICATIONS.INVALID_CONFIGURATION;
  }
  if (financialStatus === "MISSING_CONVERSION_RATE") {
    return RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL;
  }
  return RULE_CLASSIFICATIONS.MISSING_INFORMATION;
}

export function isHardBlockConsequence(consequence) {
  return HARD_BLOCK_CONSEQUENCES.has(consequence);
}

export function isUnverifiedClassification(classification) {
  return UNVERIFIED_CLASSIFICATIONS.has(classification);
}

/**
 * Derive the governance verdict from the list of triggered rules.
 * Fail-closed: any hard-block trigger is blocked; when every hard block is an
 * unverifiable/missing-input condition the verdict is UNVERIFIED instead of
 * BLOCK so callers never describe missing data as an actual rule breach.
 */
export function deriveVerdict(triggeredRules) {
  if (!Array.isArray(triggeredRules) || triggeredRules.length === 0) {
    return "ACCEPT";
  }
  const hardBlocks = triggeredRules.filter((rule) =>
    isHardBlockConsequence(rule.consequence),
  );
  if (hardBlocks.length > 0) {
    const allUnverified = hardBlocks.every((rule) =>
      isUnverifiedClassification(rule.classification),
    );
    return allUnverified ? "UNVERIFIED" : "BLOCK";
  }
  return "WARN";
}

/** Submission disposition: only ACCEPT/WARN persist. Unknown verdicts fail closed. */
export function getSubmissionDisposition(verdict) {
  if (verdict === "ACCEPT") return "accepted";
  if (verdict === "WARN") return "warned";
  return "blocked";
}
