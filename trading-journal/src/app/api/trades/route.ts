import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getUserTradesPage, createTrade } from "@/lib/db/trades";
import { getTradingAccountById } from "@/lib/db/accounts";
import { calculateRealizedR, evaluateTradeFinancials, FINANCIAL_STATUS, resolveInstrument } from "@/lib/trade-financials.mjs";
import { resolveServerConversionRate } from "@/lib/fx/oanda-provider";
import { getTradeSubmissionDisposition, RuleService } from "@/lib/services/rule-service";
import type { RuleEvaluationResult } from "@/types/rules";
import { hashTradeRequest, isValidIdempotencyKey } from "@/lib/trade-idempotency.mjs";
import { randomUUID } from "node:crypto";
import { parseTradeListQuery } from "@/lib/trade-list-query.mjs";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const tradeCreateSchema = z.object({
  accountId: z.string().uuid(),
  symbol: z.string().trim().min(1).max(20).transform((value) => value.toUpperCase()),
  side: z.enum(["long", "short"]),
  entryPrice: z.number().finite().positive(),
  exitPrice: z.number().finite().positive().nullable().optional(),
  quantity: z.number().finite().positive(),
  stopLoss: z.number().finite().positive().nullable().optional(),
  takeProfit: z.number().finite().positive().nullable().optional(),
  fees: z.number().finite().nonnegative().default(0),
  contractSize: z.number().finite().positive().optional(),
  /** Explicit planning flag; the server never infers it from an unrelated field. */
  isPlanned: z.boolean().optional(),
  manualGrossPnl: z.number().finite().optional(),
  strategy: z.string().max(100).nullable().optional(),
  marketSession: z.string().max(30).nullable().optional(),
  marketCondition: z.string().max(30).nullable().optional(),
  confidence: z.number().int().min(1).max(5).nullable().optional(),
  plannedEntry: z.number().finite().positive().nullable().optional(),
  notes: z.string().max(10000).nullable().optional(),
  openedAt: z.string().datetime({ offset: true }).optional(),
  closedAt: z.string().datetime({ offset: true }).nullable().optional(),
  reviewStatus: z.enum(["unreviewed", "reviewed", "flagged"]).optional(),
  screenshots: z.array(z.string().max(2_000_000)).max(10).optional(),
  screenshotTitles: z.array(z.string().max(200)).max(10).optional(),
}).strict();

function invalidField(validation: {
  entry: { ok: boolean };
  quantity: { ok: boolean };
  stopLoss: { ok: boolean };
  takeProfit: { ok: boolean };
}): string {
  if (!validation.entry.ok) return "entryPrice";
  if (!validation.quantity.ok) return "quantity";
  if (!validation.stopLoss.ok) return "stopLoss";
  if (!validation.takeProfit.ok) return "takeProfit";
  return "trade";
}

export const GET = withApiRequestContext("/api/trades", async (request: NextRequest) => {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const parsedQuery = parseTradeListQuery(searchParams);
    if (!parsedQuery.ok) {
      logApiEvent({
        level: "warn",
        operation: "list_trades",
        outcome: "invalid_query",
        status: 400,
        errorCategory: "VALIDATION_ERROR",
      });
      return NextResponse.json(
        {
          error: parsedQuery.error.message,
          code: parsedQuery.error.code,
          field: parsedQuery.error.field,
        },
        { status: 400 },
      );
    }

    const result = await getUserTradesPage(session.user.id, parsedQuery.params);
    logApiEvent({
      level: "info",
      operation: "list_trades",
      outcome: "success",
      status: 200,
      accountId: parsedQuery.params.accountId,
    });

    return NextResponse.json({
      trades: result.trades,
      pagination: result.pagination,
      summary: result.summary,
    });
  } catch (error) {
    logApiEvent({
      level: "error",
      operation: "list_trades",
      outcome: "error",
      status: 500,
      error,
    });
    return NextResponse.json(
      { error: "Failed to fetch trades" },
      { status: 500 },
    );
  }
});

export const POST = withApiRequestContext("/api/trades", async (request: NextRequest) => {
  let accountIdForLog: string | null = null;
  let tradeIdForLog: string | null = null;
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "create_trade", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const idempotencyKey = request.headers.get("Idempotency-Key") || "";
    if (!isValidIdempotencyKey(idempotencyKey)) {
      logApiEvent({ level: "warn", operation: "create_trade", outcome: "invalid_idempotency_key", status: 400, errorCategory: "VALIDATION_ERROR" });
      return NextResponse.json(
        {
          error: {
            code: "IDEMPOTENCY_KEY_REQUIRED",
            message: "Provide an Idempotency-Key between 8 and 128 safe characters.",
          },
        },
        { status: 400 },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      logApiEvent({ level: "warn", operation: "create_trade", outcome: "invalid_json", status: 400, errorCategory: "VALIDATION_ERROR" });
      return NextResponse.json(
        {
          error: {
            code: "INVALID_TRADE",
            field: "body",
            message: "Request body must be valid JSON.",
          },
        },
        { status: 400 },
      );
    }
    const parsed = tradeCreateSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      logApiEvent({
        level: "warn",
        operation: "create_trade",
        outcome: "invalid_trade",
        status: 400,
        errorCategory: "VALIDATION_ERROR",
      });
      return NextResponse.json(
        {
          error: {
            code: "INVALID_TRADE",
            field: issue?.path?.[0] ?? "trade",
            message: issue?.message ?? "Trade fields are invalid or contain unsupported values.",
          },
        },
        { status: 400 },
      );
    }
    const input = parsed.data;
    accountIdForLog = input.accountId;
    const hashable: Record<string, unknown> = { ...input };
    delete hashable.closedAt;
    const requestHash = hashTradeRequest(hashable);
    const claimToken = randomUUID();
    const account = await getTradingAccountById(session.user.id, input.accountId);
    if (!account) {
      logApiEvent({ level: "warn", operation: "create_trade", outcome: "account_not_found", status: 404, errorCategory: "NOT_FOUND", accountId: input.accountId });
      return NextResponse.json({ error: "Trading account not found." }, { status: 404 });
    }

    const openedAt = input.openedAt || new Date().toISOString();
    const exitPrice = input.exitPrice ?? null;
    const status = exitPrice === null ? "open" : "closed";
    const accountCurrency = account.currency.toUpperCase();
    // Balance snapshot is taken from the account row now and persisted with the
    // trade; it is never reconstructed as current_balance - pnl.
    const rawCurrent = Number(account.currentBalance);
    const rawStarting = Number(account.startingBalance);
    const accountBalance = Number.isFinite(rawCurrent) && rawCurrent > 0
      ? rawCurrent
      : Number.isFinite(rawStarting) && rawStarting > 0
        ? rawStarting
        : null;

    let instrument: ReturnType<typeof resolveInstrument> | null = null;
    try {
      instrument = resolveInstrument(input.symbol, { contractSize: input.contractSize });
    } catch {
      instrument = null;
    }
    const contractSize = instrument
      ? instrument.assetClass === "forex"
        ? (input.contractSize ?? instrument.multiplier)
        : instrument.multiplier
      : (input.contractSize ?? 100_000);

    // Conversion is resolved server-side from the FX provider. A rate supplied
    // by the client is not accepted by the schema and is never trusted.
    let quoteToAccountRate: number | null = null;
    let conversionSource: string | null = null;
    let conversionTimestamp: string | null = null;
    const needsProviderRate = Boolean(
      instrument
      && instrument.quoteCurrency !== accountCurrency
      && !(instrument.assetClass === "forex" && instrument.baseCurrency === accountCurrency),
    );
    if (instrument && needsProviderRate) {
      const conversion = await resolveServerConversionRate({
        fromCurrency: instrument.quoteCurrency,
        toCurrency: accountCurrency,
        at: openedAt,
      });
      if (conversion.status === "VALID" && conversion.rate !== null) {
        quoteToAccountRate = conversion.rate;
        conversionSource = conversion.source;
        conversionTimestamp = conversion.timestamp;
      }
    }

    // One authoritative calculation. Every downstream decision (validation,
    // governance, persistence, display) reads these values — none recomputes.
    const financials = evaluateTradeFinancials({
      symbol: input.symbol,
      side: input.side,
      entryPrice: input.entryPrice,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      exitPrice,
      quantity: input.quantity,
      contractSize,
      accountCurrency,
      accountBalance,
      quoteToAccountRate,
      conversionSource,
      conversionTimestamp,
      fees: input.fees,
    });

    if (financials.status === FINANCIAL_STATUS.INVALID_INPUT) {
      logApiEvent({
        level: "warn",
        operation: "create_trade",
        outcome: "invalid_trade_configuration",
        status: 422,
        errorCategory: "VALIDATION_ERROR",
        accountId: input.accountId,
      });
      return NextResponse.json(
        {
          error: {
            code: "INVALID_TRADE_CONFIGURATION",
            field: invalidField(financials.validation),
            message: financials.reason ?? "The trade configuration is invalid.",
            validation: financials.validation,
          },
        },
        { status: 422 },
      );
    }
    if (financials.status === FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT) {
      logApiEvent({
        level: "warn",
        operation: "create_trade",
        outcome: "unsupported_instrument",
        status: 422,
        errorCategory: "VALIDATION_ERROR",
        accountId: input.accountId,
      });
      return NextResponse.json(
        {
          error: {
            code: "UNSUPPORTED_INSTRUMENT",
            field: "symbol",
            message: financials.reason ?? "This instrument has no financial specification.",
          },
        },
        { status: 422 },
      );
    }

    let pnl = 0;
    let pnlPercentage = 0;
    if (status === "closed") {
      if (financials.pnl.value !== null) {
        pnl = financials.pnl.value;
      } else if (input.manualGrossPnl !== undefined) {
        pnl = Number((input.manualGrossPnl - input.fees).toFixed(2));
      } else {
        return NextResponse.json(
          {
            error: {
              code: "FINANCIAL_CALCULATION_UNAVAILABLE",
              message: financials.pnl.reason
                ?? "Realized P&L cannot be verified. Provide gross realized P&L from the broker statement.",
            },
          },
          { status: 422 },
        );
      }
      // P&L % is the realized return on the account balance snapshot, not a
      // notional-exposure ratio (that is stored separately).
      pnlPercentage = financials.returnOnAccountPercent.value ?? 0;
    }
    const realizedR = status === "closed"
      ? calculateRealizedR({
          pnl,
          initialRisk: financials.riskAmount.value,
          initialRiskStatus: financials.riskAmount.status,
        })
      : { status: FINANCIAL_STATUS.MISSING_DATA, value: null as number | null, reason: "The trade is still open." };

    let ruleEvaluation: RuleEvaluationResult;

    try {
      ruleEvaluation = await RuleService.evaluateTradeIntent(
        session.user.id,
        input.accountId,
        {
          symbol: input.symbol,
          side: input.side,
          entryPrice: input.entryPrice,
          stopLoss: input.stopLoss ?? null,
          takeProfit: input.takeProfit ?? null,
          quantity: input.quantity,
          lotSize: input.quantity,
          contractSize,
          accountCurrency,
          accountBalance: accountBalance ?? undefined,
          conversionSource: conversionSource ?? undefined,
          conversionTimestamp: conversionTimestamp ?? undefined,
          fees: input.fees,
          quoteToAccountRate,
          marketSession: input.marketSession || undefined,
          marketCondition: input.marketCondition || undefined,
          timestamp: openedAt,
        },
      );
      logApiEvent({
        level: ruleEvaluation.verdict === "ACCEPT" ? "info" : "warn",
        operation: "rule_evaluation",
        outcome: ruleEvaluation.verdict.toLowerCase(),
        status: 200,
        accountId: input.accountId,
      });
    } catch (evalErr) {
      logApiEvent({
        level: "warn",
        operation: "rule_evaluation",
        outcome: "failed",
        status: 503,
        error: evalErr,
        accountId: input.accountId,
      });
      return NextResponse.json(
        { error: "Trade guardrails could not be checked. Please retry before saving." },
        { status: 503 },
      );
    }

    const ruleVerdict = ruleEvaluation.verdict;
    const ruleViolationsCount = ruleEvaluation.triggeredRules.length;
    const disposition = getTradeSubmissionDisposition(ruleVerdict);

    // A BLOCK verdict is enforced by the server: the trade is never persisted,
    // and the blocked attempt is recorded separately with its violations.
    if (disposition === "blocked") {
      logApiEvent({
        level: "warn",
        operation: "create_trade",
        outcome: "blocked_by_rules",
        status: 422,
        errorCategory: "RULE_BLOCKED",
        accountId: input.accountId,
      });
      try {
        await RuleService.recordBlockedAttempt(
          session.user.id,
          input.accountId,
          {
            symbol: input.symbol,
            side: input.side,
            entryPrice: input.entryPrice,
            exitPrice,
            quantity: input.quantity,
            stopLoss: input.stopLoss ?? null,
            takeProfit: input.takeProfit ?? null,
            fees: input.fees,
            openedAt,
          },
          ruleEvaluation,
        );
      } catch (recordError) {
        logApiEvent({
          level: "warn",
          operation: "record_blocked_attempt",
          outcome: "failed",
          status: 500,
          error: recordError,
          accountId: input.accountId,
        });
      }

      return NextResponse.json(
        {
          error: {
            code: "TRADE_BLOCKED",
            message:
              ruleEvaluation.messages[0]
              ?? "A mandatory trading rule is violated, so this trade cannot be logged.",
            violations: ruleEvaluation.triggeredRules,
          },
          evaluation: ruleEvaluation,
        },
        { status: 422 },
      );
    }

    const isPlanned = input.isPlanned === true;

    const created = await createTrade(session.user.id, {
      accountId: input.accountId,
      symbol: input.symbol,
      side: input.side,
      entryPrice: input.entryPrice,
      exitPrice,
      quantity: input.quantity,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      fees: input.fees,
      contractSize,
      quoteToAccountRate,
      riskAmount: financials.riskAmount.value,
      riskPercent: financials.riskPercent.value,
      riskReward: financials.rr.value,
      realizedR: realizedR.value,
      financialStatus: financials.status,
      financialReason: financials.reason ?? financials.reasons[0] ?? null,
      accountBalanceAtEntry: accountBalance,
      returnOnAccountPercent: financials.returnOnAccountPercent.value,
      notionalExposurePercent: financials.notionalExposurePercent.value,
      isPlanned,
      accountCurrency,
      calculationVersion: financials.version,
      calculationInputs: financials.snapshot as Record<string, unknown>,
      conversionSource: financials.conversion.source,
      conversionTimestamp: financials.conversion.timestamp,
      pnl,
      pnlPercentage,
      status,
      strategy: input.strategy || null,
      marketSession: input.marketSession || null,
      marketCondition: input.marketCondition || null,
      confidence: input.confidence ?? null,
      plannedEntry: input.plannedEntry ?? null,
      notes: input.notes || null,
      openedAt,
      closedAt: status === "closed" ? input.closedAt || new Date().toISOString() : null,
      reviewStatus: input.reviewStatus || "unreviewed",
      followedRules: ruleVerdict === "ACCEPT" ? "yes" : "partial",
      screenshots: input.screenshots ?? [],
      screenshotTitles: input.screenshotTitles ?? [],
      ruleVerdict,
      ruleViolationsCount,
      ruleEvaluation: { ...ruleEvaluation },
      expectedAccountVersion: account.tradeSubmissionVersion ?? 0,
      idempotency: {
        key: idempotencyKey,
        requestHash,
        claimToken,
      },
    });

    if (created.kind === "conflict") {
      logApiEvent({
        level: "warn",
        operation: "create_trade",
        outcome: "idempotency_conflict",
        status: 409,
        errorCategory: "CONFLICT",
        accountId: input.accountId,
      });
      return NextResponse.json(
        {
          error: {
            code: "IDEMPOTENCY_CONFLICT",
            message: "This idempotency key was already used with a different trade request.",
          },
        },
        { status: 409 },
      );
    }
    if (created.kind === "replay") {
      logApiEvent({
        level: "info",
        operation: "create_trade",
        outcome: "idempotent_replay",
        status: created.responseStatus ?? 201,
        tradeId: created.trade?.id ?? null,
        accountId: input.accountId,
      });
      return NextResponse.json(created.responseBody ?? { trade: created.trade }, {
        status: created.responseStatus ?? 201,
      });
    }
    if (created.kind !== "created" || !created.trade) {
      logApiEvent({
        level: "warn",
        operation: "create_trade",
        outcome: "account_state_changed",
        status: 409,
        errorCategory: "CONFLICT",
        accountId: input.accountId,
      });
      return NextResponse.json({
        error: { code: "ACCOUNT_STATE_CHANGED", message: "The account changed while this trade was being checked. Review the current limits and submit again." },
      }, { status: 409 });
    }
    const newTrade = created.trade;
    tradeIdForLog = newTrade.id;

    // Record warnings against the persisted trade (BLOCKs never reach this point).
    if (ruleEvaluation.triggeredRules.length > 0) {
      try {
        const { recordViolation } = await import("@/lib/db/rules");
        for (const trig of ruleEvaluation.triggeredRules) {
          await recordViolation(session.user.id, {
            accountId: newTrade.accountId,
            ruleId: trig.ruleId?.startsWith("sys-") ? null : trig.ruleId,
            tradeId: newTrade.id,
            violationName: trig.ruleName,
            ruleType: (trig.ruleCategory || "RISK").toUpperCase(),
            severity: trig.severity,
            actionTaken: trig.consequence,
            metadata: {
              metric: trig.metric,
              threshold: trig.threshold,
              actualValue: trig.actualValue,
              message: trig.message,
              tradeSymbol: newTrade.symbol,
              consequence: trig.consequence,
              verdict: ruleVerdict,
            },
          });
        }
      } catch (err) {
        logApiEvent({
          level: "warn",
          operation: "record_trade_violations",
          outcome: "failed",
          status: 500,
          error: err,
          tradeId: newTrade.id,
          accountId: newTrade.accountId,
        });
      }
    }

    logApiEvent({
      level: "info",
      operation: "create_trade",
      outcome: "created",
      status: 201,
      tradeId: newTrade.id,
      accountId: newTrade.accountId,
    });
    return NextResponse.json(
      { trade: newTrade, evaluation: ruleEvaluation, financials },
      { status: 201 },
    );
  } catch (error) {
    logApiEvent({
      level: "error",
      operation: "create_trade",
      outcome: "error",
      status: 500,
      error,
      tradeId: tradeIdForLog,
      accountId: accountIdForLog,
    });
    return NextResponse.json(
      { error: "Failed to create trade" },
      { status: 500 },
    );
  }
});
