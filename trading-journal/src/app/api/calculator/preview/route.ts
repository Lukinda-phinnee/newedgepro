import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getTradingAccountById } from "@/lib/db/accounts";
import { resolveServerConversionRate } from "@/lib/fx/oanda-provider";
import { resolveInstrument } from "@/lib/trade-financials.mjs";
import { RuleService } from "@/lib/services/rule-service";
import type { TradeIntent } from "@/types/rules";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

/**
 * Read-only governance preview for a calculator-sized trade intent. This mirrors
 * the server-side checks performed by POST /api/trades (account lookup, symbol
 * resolution, server-side FX resolution, RuleService evaluation) but never
 * persists a trade or a simulation row. It is decision support only: trade
 * creation still evaluates governance independently.
 */
const previewSchema = z.object({
  accountId: z.string().trim().min(1),
  tradeIntent: z.object({
    symbol: z.string().trim().min(1).max(64),
    side: z.enum(["long", "short"]),
    entryPrice: z.number().finite().positive(),
    stopLoss: z.number().finite().positive().nullable().optional(),
    takeProfit: z.number().finite().positive().nullable().optional(),
    quantity: z.number().finite().positive().max(1e12),
    lotSize: z.number().finite().positive().max(1e12).optional(),
    contractSize: z.number().finite().positive().max(1e9).optional(),
    accountCurrency: z.string().optional(),
    accountBalance: z.number().optional(),
    quoteToAccountRate: z.number().finite().nullable().optional(),
    conversionSource: z.string().nullable().optional(),
    conversionTimestamp: z.string().nullable().optional(),
    fees: z.number().finite().min(0).max(1e9).optional(),
    marketSession: z.string().max(80).optional(),
    marketCondition: z.string().max(80).optional(),
    timestamp: z.string().max(80).optional(),
  }),
});

export const POST = withApiRequestContext("/api/calculator/preview", async (request: Request) => {
  let accountIdForLog: string | null = null;
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "calculator_preview", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Please sign in to preview governance." } }, { status: 401 });
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } }, { status: 400 });
    }
    const parsed = previewSchema.safeParse(rawBody);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return NextResponse.json(
        {
          error: {
            code: "INVALID_INTENT",
            field: first?.path.join(".") ?? "tradeIntent",
            message: first?.message ?? "The trade intent is invalid.",
          },
        },
        { status: 400 },
      );
    }

    const { accountId, tradeIntent: input } = parsed.data;
    accountIdForLog = accountId;
    const account = await getTradingAccountById(session.user.id, accountId);
    if (!account) {
      return NextResponse.json({ error: { code: "ACCOUNT_NOT_FOUND", message: "Trading account not found." } }, { status: 404 });
    }
    if (account.status && account.status !== "active") {
      // RuleService does not currently enforce account status; the calculator
      // preview must not present an inactive account as tradeable.
      return NextResponse.json({
        evaluation: null,
        conversion: null,
        error: {
          code: "ACCOUNT_NOT_ACTIVE",
          message: `Account status is ${account.status}; new trades are not permitted.`,
        },
      });
    }

    const openedAt = new Date().toISOString();
    const accountCurrency = account.currency.toUpperCase();
    const rawCurrent = Number(account.currentBalance);
    const rawStarting = Number(account.startingBalance);
    const accountBalance = Number.isFinite(rawCurrent) && rawCurrent > 0
      ? rawCurrent
      : Number.isFinite(rawStarting) && rawStarting > 0
        ? rawStarting
        : undefined;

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

    const needsProviderRate = Boolean(
      instrument
      && instrument.quoteCurrency !== accountCurrency
      && !(instrument.assetClass === "forex" && instrument.baseCurrency === accountCurrency),
    );
    let quoteToAccountRate: number | null = null;
    let conversionSource: string | null = null;
    let conversionTimestamp: string | null = null;
    let conversion: {
      required: boolean;
      status: string;
      rate: number | null;
      source: string | null;
      timestamp: string | null;
      reason: string | null;
    } = { required: needsProviderRate, status: "NOT_REQUIRED", rate: null, source: null, timestamp: null, reason: null };

    if (instrument && needsProviderRate) {
      // Rates supplied by the client are ignored; the provider is authoritative,
      // exactly like POST /api/trades.
      const resolved = await resolveServerConversionRate({
        fromCurrency: instrument.quoteCurrency,
        toCurrency: accountCurrency,
        at: openedAt,
      });
      conversion = {
        required: true,
        status: resolved.status,
        rate: resolved.rate,
        source: resolved.source,
        timestamp: resolved.timestamp,
        reason: resolved.reason,
      };
      if (resolved.status === "VALID" && resolved.rate !== null) {
        quoteToAccountRate = resolved.rate;
        conversionSource = resolved.source;
        conversionTimestamp = resolved.timestamp;
      }
    }

    const tradeIntent: TradeIntent = {
      symbol: input.symbol,
      side: input.side,
      entryPrice: input.entryPrice,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      quantity: input.quantity,
      lotSize: input.lotSize ?? input.quantity,
      contractSize,
      accountCurrency,
      accountBalance,
      quoteToAccountRate,
      conversionSource,
      conversionTimestamp,
      fees: input.fees ?? 0,
      marketSession: input.marketSession,
      marketCondition: input.marketCondition,
      timestamp: openedAt,
    };

    const evaluation = await RuleService.evaluateTradeIntent(session.user.id, accountId, tradeIntent);
    logApiEvent({
      level: evaluation.verdict === "ACCEPT" ? "info" : "warn",
      operation: "calculator_preview",
      outcome: evaluation.verdict.toLowerCase(),
      status: 200,
      accountId,
    });
    return NextResponse.json({
      evaluation,
      conversion,
      accountId,
      evaluatedAt: openedAt,
    });
  } catch (error) {
    logApiEvent({
      level: "error",
      operation: "calculator_preview",
      outcome: "error",
      status: 500,
      error,
      accountId: accountIdForLog ?? undefined,
    });
    return NextResponse.json(
      { error: { code: "CALCULATOR_PREVIEW_FAILED", message: "Governance could not be verified. The calculator will not present a result as authorised." } },
      { status: 500 },
    );
  }
});
