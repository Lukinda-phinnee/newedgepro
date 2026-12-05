import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getUserTrades, createTrade } from "@/lib/db/trades";
import { getTradingAccountById } from "@/lib/db/accounts";
import { calculateForexNotional, calculateForexPnl, getForexPair } from "@/lib/forex-financials.mjs";
import { getTradeSubmissionDisposition } from "@/lib/trade-submission-policy.mjs";
import type { RuleEvaluationResult } from "@/types/rules";

const tradeCreateSchema = z.object({
  accountId: z.string().uuid(),
  symbol: z.string().trim().min(3).max(20).transform((value) => value.toUpperCase()),
  side: z.enum(["long", "short"]),
  entryPrice: z.number().finite().positive(),
  exitPrice: z.number().finite().positive().nullable().optional(),
  quantity: z.number().finite().positive(),
  stopLoss: z.number().finite().positive().nullable().optional(),
  takeProfit: z.number().finite().positive().nullable().optional(),
  fees: z.number().finite().nonnegative().default(0),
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
}).strict();


export async function GET(request: NextRequest) {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const accountId = searchParams.get("accountId") || undefined;

    const trades = await getUserTrades(session.user.id, accountId);

    return NextResponse.json({ trades });
  } catch (error) {
    console.error("GET /api/trades error:", error);
    return NextResponse.json(
      { error: "Failed to fetch trades" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const parsed = tradeCreateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: { code: "INVALID_TRADE", message: "Trade fields are invalid or contain unsupported values." } }, { status: 400 });
    }
    const input = parsed.data;
    const account = await getTradingAccountById(session.user.id, input.accountId);
    if (!account) {
      return NextResponse.json({ error: "Trading account not found." }, { status: 404 });
    }

    const openedAt = input.openedAt || new Date().toISOString();
    const exitPrice = input.exitPrice ?? null;
    const status = exitPrice === null ? "open" : "closed";
    const accountCurrency = account.currency.toUpperCase();
    const forexPair = getForexPair(input.symbol);
    let pnl = 0;
    let pnlPercentage = 0;
    try {
      if (status === "closed" && forexPair) {
        pnl = calculateForexPnl({
          symbol: input.symbol,
          side: input.side,
          entryPrice: input.entryPrice,
          exitPrice: input.exitPrice as number,
          quantityLots: input.quantity,
          contractSize: 100_000,
          accountCurrency,
          fees: input.fees,
        });
        const notional = calculateForexNotional({
          symbol: input.symbol,
          entryPrice: input.entryPrice,
          quantityLots: input.quantity,
          contractSize: 100_000,
          accountCurrency,
        });
        pnlPercentage = notional > 0 ? Number(((pnl / notional) * 100).toFixed(4)) : 0;
      } else if (status === "closed") {
        if (input.manualGrossPnl === undefined) {
          return NextResponse.json({
            error: { code: "MANUAL_PNL_REQUIRED", message: "This instrument has no verified contract specification. Provide gross realized P&L from the broker statement." },
          }, { status: 422 });
        }
        pnl = Number((input.manualGrossPnl - input.fees).toFixed(2));
      }
    } catch (calculationError) {
      return NextResponse.json({
        error: {
          code: "FINANCIAL_CALCULATION_UNAVAILABLE",
          message: calculationError instanceof Error ? calculationError.message : "Required instrument or currency conversion data is unavailable.",
        },
      }, { status: 422 });
    }

    let ruleEvaluation: RuleEvaluationResult;

    try {
      const { RuleService } = await import("@/lib/services/rule-service");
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
          fees: input.fees,
          marketSession: input.marketSession || undefined,
          marketCondition: input.marketCondition || undefined,
          timestamp: openedAt,
        },
      );
    } catch (evalErr) {
      console.warn("Rule evaluation prior to trade creation error:", evalErr);
      return NextResponse.json(
        { error: "Trade guardrails could not be checked. Please retry before saving." },
        { status: 503 },
      );
    }

    const ruleVerdict = ruleEvaluation.verdict;
    const ruleViolationsCount = ruleEvaluation.triggeredRules.length;
    const attemptedTrade = {
      symbol: input.symbol,
      side: input.side,
      entryPrice: input.entryPrice,
      exitPrice,
      quantityLots: input.quantity,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      accountCurrency,
      attemptedStatus: status,
    };

    if (getTradeSubmissionDisposition(ruleVerdict) === "BLOCK") {
      try {
        const { RuleService } = await import("@/lib/services/rule-service");
        await RuleService.recordBlockedAttempt(session.user.id, input.accountId, attemptedTrade, ruleEvaluation);
      } catch (auditError) {
        console.error("Blocked trade attempt could not be audited:", auditError);
        return NextResponse.json({
          error: { code: "BLOCKED_AUDIT_FAILED", message: "The trade was blocked, but its attempt could not be saved to the audit log. No trade was created." },
          evaluation: ruleEvaluation,
        }, { status: 503 });
      }
      return NextResponse.json({
        error: { code: "TRADE_BLOCKED", message: "This trade was blocked by the active rules." },
        evaluation: ruleEvaluation,
        attempt: { status: "BLOCKED", recorded: true },
      }, { status: 409 });
    }

    const newTrade = await createTrade(session.user.id, {
      accountId: input.accountId,
      symbol: input.symbol,
      side: input.side,
      entryPrice: input.entryPrice,
      exitPrice,
      quantity: input.quantity,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      fees: input.fees,
      contractSize: 100_000,
      quoteToAccountRate: null,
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
      ruleVerdict,
      ruleViolationsCount,
      ruleEvaluation: { ...ruleEvaluation },
      expectedAccountVersion: account.tradeSubmissionVersion ?? 0,
    });

    if (!newTrade) {
      return NextResponse.json({
        error: { code: "ACCOUNT_STATE_CHANGED", message: "The account changed while this trade was being checked. Review the current limits and submit again." },
      }, { status: 409 });
    }

    // Record violation records linked to the new trade ID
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
            },
          });
        }
      } catch (err) {
        console.warn("Post-trade violation recording warning:", err);
      }
    }

    return NextResponse.json({ trade: newTrade, evaluation: ruleEvaluation }, { status: 201 });
  } catch (error) {
    console.error("POST /api/trades error:", error);
    return NextResponse.json(
      { error: "Failed to create trade" },
      { status: 500 },
    );
  }
}

