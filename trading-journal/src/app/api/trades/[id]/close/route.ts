import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getTradingAccountById } from "@/lib/db/accounts";
import { closeTradeAtomically, getTradeById } from "@/lib/db/trades";
import {
  calculateRealizedR,
  evaluateTradeFinancials,
  FINANCIAL_STATUS,
  resolveInstrument,
} from "@/lib/trade-financials.mjs";
import { resolveServerConversionRate } from "@/lib/fx/oanda-provider";
import { hashTradeRequest, isValidIdempotencyKey } from "@/lib/trade-idempotency.mjs";
import { randomUUID } from "node:crypto";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const closeSchema = z.object({
  exitPrice: z.number().finite().positive(),
  fees: z.number().finite().nonnegative().default(0),
}).strict();

export const POST = withApiRequestContext("/api/trades/[id]/close", async (request: NextRequest, _requestContext, routeContext) => {
  let tradeIdForLog: string | null = null;
  let accountIdForLog: string | null = null;
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const key = request.headers.get("Idempotency-Key") || "";
    if (!isValidIdempotencyKey(key)) {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "invalid_idempotency_key", status: 400, errorCategory: "VALIDATION_ERROR" });
      return NextResponse.json({ error: { code: "IDEMPOTENCY_KEY_REQUIRED", message: "Provide an Idempotency-Key between 8 and 128 safe characters." } }, { status: 400 });
    }
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "invalid_json", status: 400, errorCategory: "VALIDATION_ERROR" });
      return NextResponse.json({ error: { code: "INVALID_CLOSE", message: "Request body must be valid JSON." } }, { status: 400 });
    }
    const parsed = closeSchema.safeParse(rawBody);
    if (!parsed.success) {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "invalid_close", status: 400, errorCategory: "VALIDATION_ERROR" });
      return NextResponse.json({ error: { code: "INVALID_CLOSE", message: "Exit price or closing fees are invalid." } }, { status: 400 });
    }
    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    tradeIdForLog = id;
    const row = await getTradeById(session.user.id, id);
    if (!row) {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", tradeId: id });
      return NextResponse.json({ error: "Trade not found." }, { status: 404 });
    }
    const accountId = String(row.account_id);
    accountIdForLog = accountId;
    const account = await getTradingAccountById(session.user.id, accountId);
    if (!account) {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "account_not_found", status: 404, errorCategory: "NOT_FOUND", tradeId: id, accountId });
      return NextResponse.json({ error: "Trading account not found." }, { status: 404 });
    }
    const payload = { tradeId: id, exitPrice: parsed.data.exitPrice, fees: parsed.data.fees };
    const requestHash = hashTradeRequest(payload);

    if (String(row.status) !== "open") {
      // Let an identical retry be resolved by its stored response; independent close attempts are rejected.
      const replay = await closeTradeAtomically({
        userId: session.user.id, accountId, tradeId: id, key, requestHash, claimToken: randomUUID(),
        exitPrice: parsed.data.exitPrice, fees: parsed.data.fees, pnl: 0, pnlPercentage: 0,
        calculationInputs: { accountCurrency: account.currency }, conversionSource: "none", conversionTimestamp: new Date().toISOString(), quoteToAccountRate: null,
        accountVersion: account.tradeSubmissionVersion ?? 0,
      });
      if (replay.kind === "replay") return NextResponse.json(replay.responseBody, { status: replay.responseStatus || 200 });
      if (replay.kind === "in_progress") {
        return NextResponse.json(
          { error: { code: "IDEMPOTENCY_IN_PROGRESS", message: "This close request is already being processed. Retry with the same Idempotency-Key." } },
          { status: 409 },
        );
      }
      return NextResponse.json({ error: { code: replay.kind === "conflict" ? "IDEMPOTENCY_CONFLICT" : "TRADE_NOT_OPEN", message: replay.kind === "conflict" ? "This idempotency key was already used with a different close request." : "Only open trades can be closed." } }, { status: 409 });
    }

    const closeTimestamp = new Date().toISOString();
    const accountCurrency = account.currency.toUpperCase();
    const totalFees = Number(row.fees || 0) + parsed.data.fees;

    let instrument: ReturnType<typeof resolveInstrument> | null = null;
    try {
      instrument = resolveInstrument(String(row.symbol), {
        contractSize: row.contract_size != null ? Number(row.contract_size) : undefined,
      });
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "UNSUPPORTED_INSTRUMENT",
            message: "This instrument has no financial specification, so the close cannot be verified.",
          },
        },
        { status: 422 },
      );
    }
    // Forex honours the trade's stored contract size; every other asset class
    // must use its own resolved multiplier (legacy rows defaulted to 100000).
    const contractSize = instrument.assetClass === "forex"
      ? (row.contract_size != null ? Number(row.contract_size) : instrument.multiplier)
      : instrument.multiplier;

    // Resolve the rate needed for this instrument pair at close time.
    let conversionRate: number | null = null;
    let conversionSource: string | null = "quote_currency_identity";
    let conversionTimestamp: string | null = closeTimestamp;
    const needsProviderRate = instrument.quoteCurrency !== accountCurrency
      && !(instrument.assetClass === "forex" && instrument.baseCurrency === accountCurrency);
    if (needsProviderRate) {
      const conversion = await resolveServerConversionRate({
        fromCurrency: instrument.quoteCurrency,
        toCurrency: accountCurrency,
        at: closeTimestamp,
      });
      if (conversion.status === "VALID" && conversion.rate !== null) {
        conversionRate = conversion.rate;
        conversionSource = conversion.source;
        conversionTimestamp = conversion.timestamp;
      } else {
        conversionSource = null;
      }
    } else if (instrument.assetClass === "forex" && instrument.baseCurrency === accountCurrency) {
      conversionSource = "pair_price_inverse";
    }

    const rawCurrent = Number(account.currentBalance);
    const rawStarting = Number(account.startingBalance);
    const preCloseBalance = Number.isFinite(rawCurrent) && rawCurrent > 0
      ? rawCurrent
      : Number.isFinite(rawStarting) && rawStarting > 0
        ? rawStarting
        : null;

    // One authoritative evaluation: P&L, notional and account return all come
    // from the shared engine using the validated instrument specification.
    const financials = evaluateTradeFinancials({
      symbol: String(row.symbol),
      side: String(row.side) as "long" | "short",
      entryPrice: Number(row.entry_price),
      stopLoss: row.stop_loss == null ? null : Number(row.stop_loss),
      takeProfit: row.take_profit == null ? null : Number(row.take_profit),
      exitPrice: parsed.data.exitPrice,
      quantity: Number(row.quantity),
      contractSize,
      accountCurrency,
      accountBalance: preCloseBalance,
      quoteToAccountRate: conversionRate,
      conversionSource,
      conversionTimestamp,
      fees: totalFees,
    });

    if (financials.pnl.status !== FINANCIAL_STATUS.VALID || financials.pnl.value === null) {
      return NextResponse.json(
        {
          error: {
            code: "FINANCIAL_CALCULATION_UNAVAILABLE",
            message: financials.pnl.reason ?? "Realized P&L could not be verified for this instrument.",
          },
        },
        { status: 422 },
      );
    }
    const pnl = financials.pnl.value;

    // Realized R is measured against the risk stored when the trade was opened.
    // Recomputing initial risk at close (with new fees/FX/balance) would change
    // the denominator; legacy rows without a verified snapshot yield null.
    const storedRisk = row.risk_amount == null ? null : Number(row.risk_amount);
    const storedRiskStatus = row.financial_status
      ? String(row.financial_status)
      : storedRisk !== null
        ? "UNKNOWN"
        : undefined;
    const realizedR = calculateRealizedR({
      pnl,
      initialRisk: storedRisk,
      initialRiskStatus: storedRiskStatus,
    });

    const calculationInputs = {
      ...(financials.snapshot as Record<string, unknown>),
      openingFees: Number(row.fees || 0),
      closingFees: parsed.data.fees,
      totalFees,
      closedAt: closeTimestamp,
      storedRiskSnapshot: storedRisk,
    };

  const result = await closeTradeAtomically({
      userId: session.user.id, accountId, tradeId: id, key, requestHash, claimToken: randomUUID(),
      exitPrice: parsed.data.exitPrice, fees: parsed.data.fees, pnl,
      pnlPercentage: financials.returnOnAccountPercent.value ?? 0,
      returnOnAccountPercent: financials.returnOnAccountPercent.value,
      notionalExposurePercent: financials.notionalExposurePercent.value,
      calculationInputs,
      calculationVersion: financials.version,
      conversionSource: conversionSource ?? "missing_conversion_rate",
      conversionTimestamp: financials.conversion.timestamp ?? closeTimestamp,
      quoteToAccountRate: conversionRate,
      realizedR: realizedR.value,
      closedAt: closeTimestamp,
      accountVersion: account.tradeSubmissionVersion ?? 0,
  });
    if (result.kind === "closed" && result.trade) {
      logApiEvent({ level: "info", operation: "close_trade", outcome: "closed", status: 200, tradeId: id, accountId });
      return NextResponse.json({ trade: result.trade }, { status: 200 });
    }
    if (result.kind === "replay") {
      logApiEvent({ level: "info", operation: "close_trade", outcome: "idempotent_replay", status: result.responseStatus || 200, tradeId: id, accountId });
      return NextResponse.json(result.responseBody, { status: result.responseStatus || 200 });
    }
    if (result.kind === "conflict") {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "idempotency_conflict", status: 409, errorCategory: "CONFLICT", tradeId: id, accountId });
      return NextResponse.json({ error: { code: "IDEMPOTENCY_CONFLICT", message: "This idempotency key was already used with a different close request." } }, { status: 409 });
    }
    if (result.kind === "in_progress") {
      logApiEvent({ level: "warn", operation: "close_trade", outcome: "in_progress", status: 409, errorCategory: "CONFLICT", tradeId: id, accountId });
      return NextResponse.json({ error: { code: "IDEMPOTENCY_IN_PROGRESS", message: "This close request is already being processed. Retry with the same Idempotency-Key." } }, { status: 409 });
    }
    logApiEvent({ level: "warn", operation: "close_trade", outcome: "account_state_changed", status: 409, errorCategory: "CONFLICT", tradeId: id, accountId });
    return NextResponse.json({ error: { code: "ACCOUNT_STATE_CHANGED", message: "The trade or account changed during closure. Refresh and review the current position." } }, { status: 409 });
  } catch (error) {
    logApiEvent({ level: "error", operation: "close_trade", outcome: "error", status: 500, error, tradeId: tradeIdForLog, accountId: accountIdForLog });
    return NextResponse.json({ error: "Failed to close trade." }, { status: 500 });
  }
});
