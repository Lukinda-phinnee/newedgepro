import { createHash, randomUUID } from "node:crypto";

import { sql } from "@/lib/db";
import { getEffectiveRuleSet, recordViolation } from "@/lib/db/rules";
import { evaluateTradeFinancials } from "@/lib/trade-financials.mjs";
import { getForexPair } from "@/lib/forex-financials.mjs";
import {
  RULE_CLASSIFICATIONS,
  classifyUnavailableFinancial,
  deriveVerdict,
  getSubmissionDisposition,
  isUnverifiedClassification,
} from "@/lib/governance-policy.mjs";
import type {
  ComparisonOperator,
  EvaluationVerdict,
  RuleEvaluationResult,
  TradeIntent,
  TriggeredRule,
} from "@/types/rules";

/**
 * Compare an extracted actual value against a threshold using the rule's comparison operator.
 */
function evaluateComparison(
  actual: unknown,
  operator: ComparisonOperator,
  threshold: unknown,
): boolean {
  if (actual === undefined || actual === null) {
    return false; // Unknown metrics or unextractable values don't trigger violations
  }

  // List membership operators: IN / NOT_IN
  if (operator === "IN" || operator === "NOT_IN") {
    let list: unknown[] = [];
    if (Array.isArray(threshold)) {
      list = threshold;
    } else if (typeof threshold === "string") {
      try {
        const parsed = JSON.parse(threshold);
        list = Array.isArray(parsed) ? parsed : [threshold];
      } catch {
        list = threshold.split(",").map((s) => s.trim());
      }
    }

    const actualStr = String(actual).toUpperCase().trim();
    const listNormalized = list.map((item) => String(item).toUpperCase().trim());
    const isIncluded = listNormalized.includes(actualStr);

    return operator === "IN" ? isIncluded : !isIncluded;
  }

  // Boolean comparison
  if (typeof actual === "boolean" || typeof threshold === "boolean") {
    const bActual = Boolean(actual);
    const bThreshold = Boolean(threshold);
    if (operator === "==") return bActual === bThreshold;
    if (operator === "!=") return bActual !== bThreshold;
    return false;
  }

  // Numeric comparisons
  const numActual = Number(actual);
  const numThreshold = Number(threshold);

  if (isNaN(numActual) || isNaN(numThreshold)) {
    // String comparison fallback
    const strActual = String(actual);
    const strThreshold = String(threshold);
    if (operator === "==") return strActual === strThreshold;
    if (operator === "!=") return strActual !== strThreshold;
    return false;
  }

  switch (operator) {
    case ">":
      return numActual > numThreshold;
    case ">=":
      return numActual >= numThreshold;
    case "<":
      return numActual < numThreshold;
    case "<=":
      return numActual <= numThreshold;
    case "==":
      return numActual === numThreshold;
    case "!=":
      return numActual !== numThreshold;
    default:
      return false;
  }
}

/**
 * Evaluate a trade intent with the authoritative financial engine, so the rule
 * engine never re-derives risk, R:R or pip distance with its own formulas.
 */
function evaluateIntentFinancials(intent: TradeIntent, balance: number, accountCurrency: string) {
  const snapshotBalance = typeof intent.accountBalance === "number"
    && Number.isFinite(intent.accountBalance)
    && intent.accountBalance > 0
    ? intent.accountBalance
    : balance;
  return evaluateTradeFinancials({
    symbol: intent.symbol,
    side: intent.side,
    entryPrice: intent.entryPrice,
    stopLoss: intent.stopLoss ?? null,
    takeProfit: intent.takeProfit ?? null,
    quantity: intent.lotSize ?? intent.quantity,
    contractSize: intent.contractSize ?? 100_000,
    accountCurrency,
    accountBalance: Number.isFinite(snapshotBalance) && snapshotBalance > 0 ? snapshotBalance : null,
    quoteToAccountRate: intent.quoteToAccountRate ?? null,
    conversionSource: intent.conversionSource ?? null,
    conversionTimestamp: intent.conversionTimestamp ?? null,
    fees: intent.fees ?? 0,
  });
}

export type TradeSubmissionDisposition = "accepted" | "warned" | "blocked";

/**
 * Single mapping from a governance verdict to the persistence decision.
 * A BLOCK verdict must never reach the database as an accepted trade.
 */
export function getTradeSubmissionDisposition(verdict: EvaluationVerdict): TradeSubmissionDisposition {
  // ACCEPT/WARN persist; BLOCK, UNVERIFIED and unknown verdicts fail closed.
  return getSubmissionDisposition(verdict);
}

/**
 * Derive market session from timestamp or explicit intent session.
 */
function deriveSession(intent: TradeIntent): string {
  if (intent.marketSession) return intent.marketSession;
  const d = intent.timestamp ? new Date(intent.timestamp) : new Date();
  const utcHour = d.getUTCHours();

  if (utcHour >= 0 && utcHour < 8) return "Asian";
  if (utcHour >= 7 && utcHour < 16) return "London";
  if (utcHour >= 12 && utcHour < 21) return "New York";
  return "Asian";
}

/**
 * Derive day of week name.
 */
function deriveDayOfWeek(intent: TradeIntent): string {
  if (intent.dayOfWeek) return intent.dayOfWeek;
  const d = intent.timestamp ? new Date(intent.timestamp) : new Date();
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return days[d.getUTCDay()];
}

export class RuleService {
  static async recordBlockedAttempt(
    userId: string,
    accountId: string,
    tradeData: Record<string, unknown>,
    evaluation: RuleEvaluationResult,
    options: { idempotencyKey?: string; requestHash?: string } = {},
  ): Promise<string> {
    // Blocked attempts, their violations and any account lock/cooldown are
    // written in a single atomic statement so a partial audit trail can never
    // survive a crashed request.
    const idempotencyKey = options.idempotencyKey ?? `blocked-${randomUUID()}`;
    const requestHash = options.requestHash
      ?? createHash("sha256").update(JSON.stringify(tradeData)).digest("hex");
    const hasLock = evaluation.triggeredRules.some(
      (triggered) => !triggered.ruleId.startsWith("sys-") && triggered.consequence === "LOCK_ACCOUNT",
    );
    const hasCooldown = evaluation.triggeredRules.some(
      (triggered) => !triggered.ruleId.startsWith("sys-") && triggered.consequence === "COOLDOWN",
    );
    const lockUntil = hasLock ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null;
    const cooldownUntil = hasCooldown ? new Date(Date.now() + 60 * 60 * 1000).toISOString() : null;
    const violations = evaluation.triggeredRules.map((triggered) => ({
      ruleId: triggered.ruleId.startsWith("sys-") ? null : triggered.ruleId,
      violationName: triggered.ruleName,
      ruleType: triggered.ruleCategory.toUpperCase(),
      severity: triggered.severity,
      actionTaken: triggered.consequence,
      metadata: {
        metric: triggered.metric,
        threshold: triggered.threshold,
        actualValue: triggered.actualValue,
        message: triggered.message,
        tradeSymbol: tradeData.symbol,
        consequence: triggered.consequence,
        classification: triggered.classification ?? null,
        attemptStatus: "BLOCKED",
        attemptedTrade: tradeData,
        evaluationId: evaluation.evaluatedAt,
      },
    }));
    const rows = await sql`
      WITH attempt AS (
        INSERT INTO blocked_trade_attempts (
          user_id, account_id, idempotency_key, request_hash, attempted_trade, rule_evaluation
        ) VALUES (
          ${userId}, ${accountId}, ${idempotencyKey}, ${requestHash},
          ${JSON.stringify(tradeData)}::jsonb, ${JSON.stringify(evaluation)}::jsonb
        )
        ON CONFLICT (user_id, account_id, idempotency_key)
        DO UPDATE SET rule_evaluation = EXCLUDED.rule_evaluation
        RETURNING id
      ), recorded AS (
        INSERT INTO rule_violations (
          user_id, account_id, rule_id, blocked_attempt_id, violation_name,
          rule_type, severity, action_taken, metadata
        )
        SELECT
          ${userId}, ${accountId}, item."ruleId"::uuid, (SELECT id FROM attempt),
          item."violationName", item."ruleType", item."severity", item."actionTaken",
          item.metadata || jsonb_build_object('attemptId', (SELECT id::text FROM attempt))
        FROM jsonb_to_recordset(${JSON.stringify(violations)}::jsonb) AS item(
          "ruleId" text, "violationName" text, "ruleType" text, "severity" text,
          "actionTaken" text, metadata jsonb
        )
        RETURNING id
      ), account_update AS (
        UPDATE trading_accounts
        SET locked_until = CASE WHEN ${hasLock} THEN ${lockUntil}::timestamptz ELSE locked_until END,
            cooldown_until = CASE WHEN ${hasCooldown} THEN ${cooldownUntil}::timestamptz ELSE cooldown_until END,
            trade_submission_version = trade_submission_version + CASE WHEN ${hasLock || hasCooldown} THEN 1 ELSE 0 END,
            updated_at = clock_timestamp()
        WHERE id = ${accountId} AND user_id = ${userId} AND ${hasLock || hasCooldown}
        RETURNING id
      )
      SELECT id FROM attempt
    `;
    return String(rows[0].id);
  }

  /**
   * The shared evaluator: evaluates a trade intent against active rules.
   * If accountId is null, evaluates against the user's active Global System Rule Set.
   */
  static async evaluateTradeIntent(
    userId: string,
    accountId: string | null | undefined,
    tradeIntent: TradeIntent,
  ): Promise<RuleEvaluationResult> {
    const effectiveSet = await getEffectiveRuleSet(userId, accountId);
    const isGlobalScope = !accountId || effectiveSet.accountId === null;

    // Check if account is locked or in cooldown
    let isLocked = false;
    let isCooldown = false;
    let lockUntil: string | undefined;
    let cooldownUntil: string | undefined;

    if (accountId) {
      const accRows = await sql`
        SELECT cooldown_until, locked_until FROM trading_accounts WHERE id = ${accountId} AND user_id = ${userId} LIMIT 1
      `;
      if (accRows.length > 0) {
        const now = new Date();
        if (accRows[0].locked_until && new Date(accRows[0].locked_until) > now) {
          isLocked = true;
          lockUntil = new Date(accRows[0].locked_until).toISOString();
        }
        if (accRows[0].cooldown_until && new Date(accRows[0].cooldown_until) > now) {
          isCooldown = true;
          cooldownUntil = new Date(accRows[0].cooldown_until).toISOString();
        }
      }
    }

    // No configured guardrails is an unknown safety state, not implicit permission.
    const rules = (effectiveSet.rules || []).filter((r) => r.isActive);
    if (!effectiveSet.isActive || rules.length === 0) {
      return {
        verdict: "BLOCK",
        triggeredRules: [{
          ruleId: "sys-no-active-rules",
          ruleName: "No Active Trading Guardrails",
          ruleCategory: "Risk",
          metric: "rule_configuration",
          operator: "==",
          threshold: "active_rules_required",
          actualValue: "unavailable",
          severity: "CRITICAL",
          consequence: "BLOCK_TRADE",
          classification: RULE_CLASSIFICATIONS.SYSTEM_RESTRICTION,
          message: "No active rule set is configured. The attempted trade is blocked until guardrails are enabled.",
        }],
        passedRules: [],
        messages: ["No active trading rules are configured; this trade cannot be checked safely."],
        ruleSetId: effectiveSet.id,
        ruleSetName: effectiveSet.name,
        isGlobalScope,
        evaluatedAt: new Date().toISOString(),
        financialStatus: null,
        unverified: false,
      };
    }
    if (!rules.some((rule) => rule.condition.toLowerCase().trim() === "risk_per_trade")) {
      return {
        verdict: "BLOCK",
        triggeredRules: [{
          ruleId: "sys-risk-rule-required",
          ruleName: "Per-Trade Risk Rule Required",
          ruleCategory: "Risk",
          metric: "risk_per_trade",
          operator: "==",
          threshold: "active_risk_rule_required",
          actualValue: "unavailable",
          severity: "CRITICAL",
          consequence: "BLOCK_TRADE",
          classification: RULE_CLASSIFICATIONS.SYSTEM_RESTRICTION,
          message: "No active per-trade risk limit is configured. Add one before submitting a trade.",
        }],
        passedRules: [],
        messages: ["A per-trade risk guardrail is required; this trade cannot be checked safely."],
        ruleSetId: effectiveSet.id,
        ruleSetName: effectiveSet.name,
        isGlobalScope,
        evaluatedAt: new Date().toISOString(),
        financialStatus: null,
        unverified: false,
      };
    }

    // Fetch account context metrics if available
    let accountBalance = tradeIntent.accountBalance ?? 0;
    let accountCurrency = tradeIntent.accountCurrency || "USD";
    let peakBalance = accountBalance;
    let dailyLossPercent = 0;
    const dailyLossUnavailableReason: string | null = null;
    let todayTradesCount = 0;
    let consecutiveLosses = 0;
    let dailyViolationsCount = 0;

    if (accountId) {
      const accRow = await sql`SELECT starting_balance, current_balance, currency FROM trading_accounts WHERE id = ${accountId} AND user_id = ${userId} LIMIT 1`;
      if (accRow.length > 0) {
        const dbBalance = Number(accRow[0].current_balance) || Number(accRow[0].starting_balance) || 0;
        // The submission route passes the same balance snapshot it persists;
        // prefer it so rule evaluation and the stored risk % never diverge.
        accountBalance = typeof tradeIntent.accountBalance === "number"
          && Number.isFinite(tradeIntent.accountBalance)
          && tradeIntent.accountBalance > 0
          ? tradeIntent.accountBalance
          : dbBalance;
        peakBalance = Math.max(accountBalance, Number(accRow[0].starting_balance) || accountBalance);
        accountCurrency = String(accRow[0].currency || "USD").trim().toUpperCase();
      }

      // Query today's trades for daily metrics
      const startOfToday = new Date();
      startOfToday.setUTCHours(0, 0, 0, 0);

      const todayMetrics = await sql`
        SELECT
          COUNT(*) FILTER (WHERE opened_at >= ${startOfToday.toISOString()})::int AS today_trade_count,
          COALESCE(SUM(pnl) FILTER (
            WHERE status = 'closed' AND closed_at >= ${startOfToday.toISOString()}
          ), 0)::text AS day_pnl,
          CASE
            WHEN COALESCE(SUM(pnl) FILTER (
              WHERE status = 'closed' AND closed_at >= ${startOfToday.toISOString()}
            ), 0) < 0 THEN ROUND(
              ABS(COALESCE(SUM(pnl) FILTER (
                WHERE status = 'closed' AND closed_at >= ${startOfToday.toISOString()}
              ), 0))
              / NULLIF(${accountBalance}::numeric - COALESCE(SUM(pnl) FILTER (
                WHERE status = 'closed' AND closed_at >= ${startOfToday.toISOString()}
              ), 0), 0) * 100,
              12
            )::text
            ELSE '0'
          END AS daily_loss_percent
        FROM trades
        WHERE account_id = ${accountId} AND user_id = ${userId}
          AND (opened_at >= ${startOfToday.toISOString()}
            OR (status = 'closed' AND closed_at >= ${startOfToday.toISOString()})
            OR status = 'open')
      `;

      todayTradesCount = Number(todayMetrics[0]?.today_trade_count) || 0;
      dailyLossPercent = Number(todayMetrics[0]?.daily_loss_percent) || 0;

      // Query recent closed trades for consecutive loss count
      const recentClosed = await sql`
        SELECT pnl FROM trades
        WHERE account_id = ${accountId}
          AND status = 'closed'
        ORDER BY opened_at DESC
        LIMIT 10
      `;

      for (const r of recentClosed) {
        if (r.pnl !== null && Number(r.pnl) < 0) {
          consecutiveLosses++;
        } else {
          break; // Stop at first non-loss
        }
      }

      // Count today's violations
      const todayViolations = await sql`
        SELECT COUNT(id)::int as count
        FROM rule_violations
        WHERE account_id = ${accountId}
          AND created_at >= ${startOfToday.toISOString()}
      `;
      dailyViolationsCount = Number(todayViolations[0]?.count) || 0;
    }

    const currentDrawdownPercent = peakBalance > 0 ? Math.max(0, ((peakBalance - accountBalance) / peakBalance) * 100) : 0;
    const session = deriveSession(tradeIntent);
    const dayOfWeek = deriveDayOfWeek(tradeIntent);
    const financials = evaluateIntentFinancials(tradeIntent, accountBalance, accountCurrency);
    const riskPercent = financials.riskPercent.value;
    const riskEstimate = {
      value: riskPercent,
      error: financials.riskPercent.reason ?? financials.riskAmount.reason,
    };
    const riskReward = financials.rr.value;

    const triggeredRules: TriggeredRule[] = [];
    const passedRules: Array<{ ruleId: string; ruleName: string; metric: string }> = [];
    const messages: string[] = [];

    // Check account lockout first
    if (isLocked) {
      triggeredRules.push({
        ruleId: "sys-locked",
        ruleName: "Account Trading Lock Active",
        ruleCategory: "Discipline",
        metric: "account_lock",
        operator: "==",
        threshold: true,
        actualValue: true,
        severity: "CRITICAL",
        consequence: "LOCK_ACCOUNT",
        classification: RULE_CLASSIFICATIONS.ACCOUNT_STATE,
        message: `Account is currently locked from trading until ${lockUntil ? new Date(lockUntil).toLocaleTimeString() : "next session"} due to previous rule breach.`,
      });
      messages.push(`Account locked: No new trade entries permitted.`);
    }

    if (isCooldown) {
      triggeredRules.push({
        ruleId: "sys-cooldown",
        ruleName: "Cooling-off Period Active",
        ruleCategory: "Frequency",
        metric: "cooldown",
        operator: "==",
        threshold: true,
        actualValue: true,
        severity: "HIGH",
        consequence: "COOLDOWN",
        classification: RULE_CLASSIFICATIONS.ACCOUNT_STATE,
        message: `Account is in a mandatory cooling-off period until ${cooldownUntil ? new Date(cooldownUntil).toLocaleTimeString() : "shortly"}.`,
      });
      messages.push(`Cooldown active: Step away until time elapsed.`);
    }

    // Step 5: Extract each rule's current value and compare
    for (const rule of rules) {
      const metric = rule.condition.toLowerCase().trim();
      let actualValue: unknown = undefined;

      switch (metric) {
        // Risk
        case "risk_per_trade":
          actualValue = riskPercent;
          break;
        case "daily_loss":
          actualValue = dailyLossUnavailableReason ? null : Number(dailyLossPercent.toFixed(2));
          break;
        case "drawdown":
        case "recovery_drawdown_trigger":
          actualValue = Number(currentDrawdownPercent.toFixed(2));
          break;
        case "position_size":
          actualValue = tradeIntent.lotSize || tradeIntent.quantity;
          break;
        case "min_rr":
          actualValue = riskReward;
          break;

        // Frequency
        case "max_trades_per_day":
        case "trade_count":
          actualValue = todayTradesCount;
          break;
        case "consecutive_losses":
          actualValue = consecutiveLosses;
          break;
        case "trades_per_session":
          actualValue = todayTradesCount; // Approximation
          break;

        // Recovery — consecutive loss account trigger (account-wide streak, not daily-reset)
        case "consecutive_loss_trigger":
          actualValue = consecutiveLosses;
          break;

        // Eligibility
        case "instrument":
        case "symbol":
          actualValue =
            getForexPair(tradeIntent.symbol ?? "")?.symbol ??
            String(tradeIntent.symbol ?? "").trim().toUpperCase();
          break;
        case "session":
          actualValue = session;
          break;
        case "day_of_week":
          actualValue = dayOfWeek;
          break;

        // Recovery
        case "recovery_loss_limit":
          actualValue = Number(dailyLossPercent.toFixed(2));
          break;

        // Discipline
        case "violation_count":
          actualValue = dailyViolationsCount;
          break;
        case "require_plan_review":
          actualValue = false; // By default not requiring
          break;

        // Checklist
        case "has_stop_loss":
          actualValue = financials.validation.stopLoss.ok;
          break;
        case "has_take_profit":
          actualValue = financials.validation.takeProfit.ok;
          break;

        default:
          actualValue = undefined;
          break;
      }

      // Check if this condition triggers a violation
      // Note: for "has_stop_loss", rule says comparison "==" with threshold true.
      // If actualValue is true, rule evaluates to true (stop loss exists). But we want violation when stop loss is missing!
      // In the schema, Checklist rules verify that criterion is met.
      let isViolation = false;

      if (metric === "risk_per_trade" && riskPercent === null) {
        isViolation = true;
      } else if (metric === "daily_loss" && dailyLossUnavailableReason) {
        isViolation = true;
      } else if (metric === "min_rr" && riskReward === null) {
        // A missing or invalid target must not silently satisfy a minimum R:R rule.
        isViolation = true;
      } else if (metric === "has_stop_loss") {
        // Triggers violation if stop loss is false/missing
        isViolation = !actualValue;
      } else if (metric === "has_take_profit") {
        isViolation = !actualValue;
      } else {
        isViolation = evaluateComparison(actualValue, rule.comparisonOperator, rule.thresholdValue);
      }

      if (isViolation) {
        const riskUnavailable = metric === "risk_per_trade" && riskPercent === null;
        const dailyLossUnavailable = metric === "daily_loss" && Boolean(dailyLossUnavailableReason);
        const rrUnavailable = metric === "min_rr" && riskReward === null;
        let classification: TriggeredRule["classification"] = RULE_CLASSIFICATIONS.RULE_BREACH;
        if (riskUnavailable) {
          const failureStatus = financials.riskPercent.status !== "VALID"
            ? financials.riskPercent.status
            : financials.riskAmount.status;
          classification = classifyUnavailableFinancial(failureStatus);
        } else if (dailyLossUnavailable) {
          classification = RULE_CLASSIFICATIONS.MISSING_INFORMATION;
        } else if (rrUnavailable) {
          classification = !financials.validation.takeProfit.ok
            && /must be|positive|precision/i.test(financials.validation.takeProfit.reason ?? "")
            ? RULE_CLASSIFICATIONS.INVALID_CONFIGURATION
            : RULE_CLASSIFICATIONS.MISSING_INFORMATION;
        } else if (metric === "has_stop_loss" || metric === "has_take_profit") {
          const leg = metric === "has_stop_loss"
            ? financials.validation.stopLoss
            : financials.validation.takeProfit;
          classification = !leg.ok && /must be|positive|precision/i.test(leg.reason ?? "")
            ? RULE_CLASSIFICATIONS.INVALID_CONFIGURATION
            : leg.ok
              ? RULE_CLASSIFICATIONS.RULE_BREACH
              : RULE_CLASSIFICATIONS.MISSING_INFORMATION;
        }
        const msg = riskUnavailable
          ? `Risk could not be verified: ${riskEstimate.error || "required Forex specifications are missing."} This trade cannot pass the risk rule.`
          : dailyLossUnavailable
            ? `Daily loss could not be verified: ${dailyLossUnavailableReason} This trade cannot pass the daily loss rule.`
          : rrUnavailable
            ? `Risk-to-reward could not be verified: ${financials.rr.reason ?? "a valid stop loss and take profit are required."} The minimum R:R rule cannot be considered satisfied.`
          : rule.userMessage ||
            `Rule violation: ${rule.ruleName} triggered (Value: ${actualValue}, Threshold: ${JSON.stringify(rule.thresholdValue)})`;

        triggeredRules.push({
          ruleId: rule.id,
          ruleName: rule.ruleName,
          ruleCategory: rule.ruleCategory,
          metric: rule.condition,
          operator: rule.comparisonOperator,
          threshold: rule.thresholdValue,
          actualValue: riskUnavailable || dailyLossUnavailable || rrUnavailable ? "unavailable" : actualValue,
          severity: rule.severity,
          consequence: riskUnavailable || dailyLossUnavailable ? "BLOCK_TRADE" : rule.consequence,
          classification,
          message: msg,
        });

        messages.push(msg);

        // If this is a consecutive loss recovery trigger with REDUCE_RISK,
        // additionally enforce the reduced risk % against the current trade intent.
        if (
          metric === "consecutive_loss_trigger" &&
          rule.consequence === "REDUCE_RISK"
        ) {
          const reducedRiskPercent =
            typeof rule.consequenceParams?.reducedRiskPercent === "number"
              ? (rule.consequenceParams.reducedRiskPercent as number)
              : 1.0;
          if (riskPercent === null || riskPercent > reducedRiskPercent) {
            const riskMsg = riskPercent === null
              ? `Recovery mode active, but risk could not be verified: ${riskEstimate.error || "required Forex specifications are missing."}`
              : `Recovery mode active: Trade risk ${riskPercent.toFixed(2)}% exceeds your reduced limit of ${reducedRiskPercent}% while on a loss streak. Reduce your position size to continue.`;
            triggeredRules.push({
              ruleId: `${rule.id}-risk-enforcement`,
              ruleName: `${rule.ruleName} — Risk Limit Enforcement`,
              ruleCategory: rule.ruleCategory,
              metric: "risk_per_trade",
              operator: ">",
              threshold: reducedRiskPercent,
              actualValue: riskPercent ?? "unavailable",
              severity: "HIGH",
              consequence: "BLOCK_TRADE",
              classification: riskPercent === null
                ? RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL
                : RULE_CLASSIFICATIONS.RULE_BREACH,
              message: riskMsg,
            });
            messages.push(riskMsg);
          } else {
            const okMsg = `Recovery mode active (${consecutiveLosses} consecutive losses). Trade risk ${riskPercent.toFixed(2)}% is within your reduced limit of ${reducedRiskPercent}%. Proceed with caution.`;
            messages.push(okMsg);
          }
        }
      } else {
        passedRules.push({
          ruleId: rule.id,
          ruleName: rule.ruleName,
          metric: rule.condition,
        });
      }
    }

    // Decision priority (see governance-policy.mjs):
    // - any hard-block trigger -> BLOCK, or UNVERIFIED when every hard block is
    //   an unverifiable/missing-input condition (never reported as a breach);
    // - otherwise any triggered rule -> WARN;
    // - otherwise ACCEPT.
    const verdict: EvaluationVerdict = deriveVerdict(triggeredRules);

    if (verdict === "ACCEPT") {
      messages.push("Trade intent conforms to all active trading rules and safety criteria.");
    }

    return {
      verdict,
      triggeredRules,
      passedRules,
      messages,
      ruleSetId: effectiveSet.id,
      ruleSetName: effectiveSet.name,
      isGlobalScope,
      evaluatedAt: new Date().toISOString(),
      accountLocked: isLocked,
      accountCooldown: isCooldown,
      lockUntil,
      cooldownUntil,
      financialStatus: financials.status,
      unverified: triggeredRules.some((rule) => isUnverifiedClassification(rule.classification)),
    };
  }

  /**
   * Evaluates trade data against active rules, logs violations to rule_violations table if tradeId is provided,
   * applies account lockout/cooldown if triggered, and returns the evaluation result.
   */
  static async evaluateAndRecordTrade(
    userId: string,
    accountId: string,
    tradeData: {
      symbol: string;
      side?: "long" | "short";
      entryPrice: number;
      exitPrice?: number | null;
      quantity: number;
      stopLoss?: number | null;
      takeProfit?: number | null;
      marketSession?: string | null;
      marketCondition?: string | null;
      pnl?: number | null;
      openedAt?: string | null;
    },
    tradeId?: string,
  ): Promise<RuleEvaluationResult> {
    const tradeIntent: TradeIntent = {
      accountId,
      symbol: tradeData.symbol,
      side: tradeData.side || "long",
      entryPrice: tradeData.entryPrice,
      stopLoss: tradeData.stopLoss,
      takeProfit: tradeData.takeProfit,
      quantity: tradeData.quantity,
      lotSize: tradeData.quantity,
      marketSession: tradeData.marketSession || undefined,
      marketCondition: tradeData.marketCondition || undefined,
      timestamp: tradeData.openedAt || new Date().toISOString(),
    };

    const evalResult = await this.evaluateTradeIntent(userId, accountId, tradeIntent);

    if (tradeId && evalResult.triggeredRules.length > 0) {
      for (const trig of evalResult.triggeredRules) {
        await recordViolation(userId, {
          accountId,
          ruleId: trig.ruleId.startsWith("sys-") ? null : trig.ruleId,
          tradeId,
          violationName: trig.ruleName,
          ruleType: trig.ruleCategory.toUpperCase(),
          severity: trig.severity,
          actionTaken: trig.consequence,
          metadata: {
            metric: trig.metric,
            threshold: trig.threshold,
            actualValue: trig.actualValue,
            message: trig.message,
            tradeSymbol: tradeData.symbol,
            consequence: trig.consequence,
          },
        });

        // Apply account state changes for LOCK (24 hours) or COOLDOWN (1 hour)
        if (trig.consequence === "LOCK_ACCOUNT") {
          const lockUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
          await sql`
            UPDATE trading_accounts
            SET locked_until = ${lockUntil}, trade_submission_version = trade_submission_version + 1, updated_at = clock_timestamp()
            WHERE id = ${accountId} AND user_id = ${userId}
          `;
        } else if (trig.consequence === "COOLDOWN") {
          const cooldownUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString();
          await sql`
            UPDATE trading_accounts
            SET cooldown_until = ${cooldownUntil}, trade_submission_version = trade_submission_version + 1, updated_at = clock_timestamp()
            WHERE id = ${accountId} AND user_id = ${userId}
          `;
        }
      }
    }

    return evalResult;
  }

  /**
   * Post-trade evaluator called after a trade closes.
   */
  static async postTradeEvaluate(
    userId: string,
    trade: {
      id: string;
      accountId: string;
      symbol: string;
      side?: "long" | "short";
      entryPrice: number;
      exitPrice?: number | null;
      pnl?: number | null;
      quantity: number;
      stopLoss?: number | null;
      takeProfit?: number | null;
      marketSession?: string | null;
      openedAt?: string | null;
    },
  ): Promise<RuleEvaluationResult> {
    return this.evaluateAndRecordTrade(userId, trade.accountId, trade, trade.id);
  }
}
