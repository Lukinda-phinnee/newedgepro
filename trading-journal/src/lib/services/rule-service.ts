import { sql } from "@/lib/db";
import { getEffectiveRuleSet, recordViolation } from "@/lib/db/rules";
import { calculateForexRisk, calculateRiskPercent } from "@/lib/forex-financials.mjs";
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
 * Estimate risk percentage from trade intent parameters.
 */
function estimateRiskPercent(intent: TradeIntent, balance: number, accountCurrency: string): { value: number | null; error: string | null } {
  try {
    const pair = String(intent.symbol).toUpperCase().replace(/[^A-Z]/g, "");
    const quoteCurrency = pair.length === 6 ? pair.slice(3, 6) : "";
    const baseCurrency = pair.length === 6 ? pair.slice(0, 3) : "";
    if (accountCurrency !== quoteCurrency && accountCurrency !== baseCurrency) {
      return { value: null, error: `A verified ${quoteCurrency}-to-${accountCurrency} conversion rate is unavailable for risk evaluation.` };
    }
    const riskAmount = calculateForexRisk({
      symbol: intent.symbol,
      side: intent.side,
      entryPrice: intent.entryPrice,
      stopLoss: intent.stopLoss ?? null,
      quantityLots: intent.lotSize ?? intent.quantity,
      contractSize: 100_000,
      accountCurrency,
      fees: intent.fees ?? 0,
    });
    return { value: calculateRiskPercent(riskAmount, balance), error: null };
  } catch (error) {
    return { value: null, error: error instanceof Error ? error.message : "Forex risk could not be calculated." };
  }
}

/**
 * Calculate Risk-to-Reward ratio (take profit dist / stop loss dist).
 */
function calculateRiskReward(intent: TradeIntent): number | null {
  if (!intent.entryPrice || !intent.stopLoss || !intent.takeProfit) {
    return null;
  }
  const slDist = Math.abs(intent.entryPrice - intent.stopLoss);
  const tpDist = Math.abs(intent.takeProfit - intent.entryPrice);
  if (slDist <= 0) return null;
  return Number((tpDist / slDist).toFixed(2));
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
  ): Promise<void> {
    for (const triggered of evaluation.triggeredRules) {
      await recordViolation(userId, {
        accountId,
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
          attemptStatus: "BLOCKED",
          attemptedTrade: tradeData,
          evaluationId: evaluation.evaluatedAt,
        },
      });

      // Do not extend an existing system lock merely because a blocked request retried.
      if (triggered.ruleId.startsWith("sys-")) continue;
      if (triggered.consequence === "LOCK_ACCOUNT") {
        const lockUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        await sql`
          UPDATE trading_accounts
          SET locked_until = ${lockUntil},
              trade_submission_version = trade_submission_version + 1,
              updated_at = clock_timestamp()
          WHERE id = ${accountId} AND user_id = ${userId}
        `;
      } else if (triggered.consequence === "COOLDOWN") {
        const cooldownUntil = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        await sql`
          UPDATE trading_accounts
          SET cooldown_until = ${cooldownUntil},
              trade_submission_version = trade_submission_version + 1,
              updated_at = clock_timestamp()
          WHERE id = ${accountId} AND user_id = ${userId}
        `;
      }
    }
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
          message: "No active rule set is configured. The attempted trade is blocked until guardrails are enabled.",
        }],
        passedRules: [],
        messages: ["No active trading rules are configured; this trade cannot be checked safely."],
        ruleSetId: effectiveSet.id,
        ruleSetName: effectiveSet.name,
        isGlobalScope,
        evaluatedAt: new Date().toISOString(),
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
          message: "No active per-trade risk limit is configured. Add one before submitting a trade.",
        }],
        passedRules: [],
        messages: ["A per-trade risk guardrail is required; this trade cannot be checked safely."],
        ruleSetId: effectiveSet.id,
        ruleSetName: effectiveSet.name,
        isGlobalScope,
        evaluatedAt: new Date().toISOString(),
      };
    }

    // Fetch account context metrics if available
    let accountBalance = tradeIntent.accountBalance || 50000;
    let accountCurrency = tradeIntent.accountCurrency || "USD";
    let peakBalance = accountBalance;
    let dailyLossPercent = 0;
    let dailyLossUnavailableReason: string | null = null;
    let todayTradesCount = 0;
    let consecutiveLosses = 0;
    let dailyViolationsCount = 0;

    if (accountId) {
      const accRow = await sql`SELECT starting_balance, current_balance, currency FROM trading_accounts WHERE id = ${accountId} AND user_id = ${userId} LIMIT 1`;
      if (accRow.length > 0) {
        accountBalance = Number(accRow[0].current_balance) || Number(accRow[0].starting_balance) || 50000;
        peakBalance = Math.max(accountBalance, Number(accRow[0].starting_balance) || accountBalance);
        accountCurrency = String(accRow[0].currency || "USD").trim().toUpperCase();
      }

      // Query today's trades for daily metrics
      const startOfToday = new Date();
      startOfToday.setUTCHours(0, 0, 0, 0);

      const todayMetrics = await sql`
        SELECT
          COUNT(*) FILTER (WHERE opened_at >= ${startOfToday.toISOString()})::int AS today_trade_count,
          COUNT(*) FILTER (WHERE status = 'open')::int AS open_trade_count,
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
      const openTrades = Number(todayMetrics[0]?.open_trade_count) || 0;
      dailyLossPercent = Number(todayMetrics[0]?.daily_loss_percent) || 0;
      if (openTrades > 0) {
        dailyLossUnavailableReason = "Open positions have no verified mark-to-market P&L.";
      }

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
    const riskEstimate = estimateRiskPercent(tradeIntent, accountBalance, accountCurrency);
    const riskPercent = riskEstimate.value;
    const riskReward = calculateRiskReward(tradeIntent);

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
          actualValue = tradeIntent.symbol?.toUpperCase();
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
          actualValue = Boolean(tradeIntent.stopLoss && tradeIntent.stopLoss > 0);
          break;
        case "has_take_profit":
          actualValue = Boolean(tradeIntent.takeProfit && tradeIntent.takeProfit > 0);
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
        const msg = riskUnavailable
          ? `Risk could not be verified: ${riskEstimate.error || "required Forex specifications are missing."} This trade cannot pass the risk rule.`
          : dailyLossUnavailable
            ? `Daily loss could not be verified: ${dailyLossUnavailableReason} This trade cannot pass the daily loss rule.`
          : rule.userMessage ||
            `Rule violation: ${rule.ruleName} triggered (Value: ${actualValue}, Threshold: ${JSON.stringify(rule.thresholdValue)})`;

        triggeredRules.push({
          ruleId: rule.id,
          ruleName: rule.ruleName,
          ruleCategory: rule.ruleCategory,
          metric: rule.condition,
          operator: rule.comparisonOperator,
          threshold: rule.thresholdValue,
          actualValue: riskUnavailable || dailyLossUnavailable ? "unavailable" : actualValue,
          severity: rule.severity,
          consequence: riskUnavailable || dailyLossUnavailable ? "BLOCK_TRADE" : rule.consequence,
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

    // Decision priority:
    // Any BLOCK, LOCK, BLOCK_TRADE, LOCK_ACCOUNT, or COOLDOWN produces BLOCK.
    // If no hard block but at least one WARN, REDUCE_RISK, REQUIRE_REVIEW, LIMIT_TRADES, or SIZE_REDUCTION, produce WARN.
    // Else ACCEPT.
    let verdict: EvaluationVerdict = "ACCEPT";

    const hasBlock = triggeredRules.some(
      (t) =>
        t.consequence === "BLOCK" ||
        t.consequence === "BLOCK_TRADE" ||
        t.consequence === "LOCK_ACCOUNT" ||
        t.consequence === "COOLDOWN",
    );

    const hasWarn = triggeredRules.some(
      (t) =>
        t.consequence === "WARN" ||
        t.consequence === "REDUCE_RISK" ||
        t.consequence === "REQUIRE_REVIEW" ||
        t.consequence === "LIMIT_TRADES" ||
        t.consequence === "SIZE_REDUCTION" ||
        t.consequence === "AUDIT_FAIL",
    );

    if (hasBlock) {
      verdict = "BLOCK";
    } else if (hasWarn || triggeredRules.length > 0) {
      verdict = "WARN";
    } else {
      verdict = "ACCEPT";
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
