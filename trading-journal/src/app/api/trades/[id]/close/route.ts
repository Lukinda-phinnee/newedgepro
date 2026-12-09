import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { getTradingAccountById } from "@/lib/db/accounts";
import { closeTradeAtomically, getTradeById } from "@/lib/db/trades";
import { calculateForexNotional, calculateForexPnl, getForexPair } from "@/lib/forex-financials.mjs";
import { hashTradeRequest, isValidIdempotencyKey } from "@/lib/trade-idempotency.mjs";
import { randomUUID } from "node:crypto";
import { getOandaConversionRate } from "@/lib/oanda";

const closeSchema = z.object({
  exitPrice: z.number().finite().positive(),
  fees: z.number().finite().nonnegative().default(0),
}).strict();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const key = request.headers.get("Idempotency-Key") || "";
    if (!isValidIdempotencyKey(key)) {
      return NextResponse.json({ error: { code: "IDEMPOTENCY_KEY_REQUIRED", message: "Provide an Idempotency-Key between 8 and 128 safe characters." } }, { status: 400 });
    }
    const parsed = closeSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: { code: "INVALID_CLOSE", message: "Exit price or closing fees are invalid." } }, { status: 400 });
    const { id } = await context.params;
    const row = await getTradeById(session.user.id, id);
    if (!row) return NextResponse.json({ error: "Trade not found." }, { status: 404 });
    const accountId = String(row.account_id);
    const account = await getTradingAccountById(session.user.id, accountId);
    if (!account) return NextResponse.json({ error: "Trading account not found." }, { status: 404 });
    const payload = { tradeId: id, exitPrice: parsed.data.exitPrice, fees: parsed.data.fees };
    const requestHash = hashTradeRequest(payload);
    const pair = getForexPair(String(row.symbol));
    if (!pair) return NextResponse.json({ error: { code: "CONVERSION_UNAVAILABLE", message: "Closing requires a supported Forex currency pair." } }, { status: 422 });
    if (String(row.status) !== "open") {
      // Let an identical retry be resolved by its stored response; independent close attempts are rejected.
      const replay = await closeTradeAtomically({
        userId: session.user.id, accountId, tradeId: id, key, requestHash, claimToken: randomUUID(),
        exitPrice: parsed.data.exitPrice, fees: parsed.data.fees, pnl: 0, pnlPercentage: 0,
        calculationInputs: { accountCurrency: account.currency }, conversionSource: "none", conversionTimestamp: new Date().toISOString(), quoteToAccountRate: null,
        accountVersion: account.tradeSubmissionVersion ?? 0,
      });
      if (replay.kind === "replay") return NextResponse.json(replay.responseBody, { status: replay.responseStatus || 200 });
      return NextResponse.json({ error: { code: replay.kind === "conflict" ? "IDEMPOTENCY_CONFLICT" : "TRADE_NOT_OPEN", message: replay.kind === "conflict" ? "This idempotency key was already used with a different close request." : "Only open trades can be closed." } }, { status: 409 });
    }
    const closeTimestamp = new Date().toISOString();
    const totalFees = Number(row.fees || 0) + parsed.data.fees;
    let pnl: number;
    let notional: number;
    let conversionRate: number | null = null;
    let conversionSource = "quote_currency_identity";
    let conversionTimestamp = closeTimestamp;
    const accountCurrency = account.currency.toUpperCase();
    try {
      if (accountCurrency !== pair.baseCurrency && accountCurrency !== pair.quoteCurrency) {
        const conversion = await getOandaConversionRate(pair.quoteCurrency, accountCurrency);
        conversionRate = conversion.rate;
        conversionSource = `oanda_v20:${conversion.instruments.join(",")}:midpoint`;
        conversionTimestamp = conversion.timestamp;
      } else {
        conversionSource = accountCurrency === pair.quoteCurrency ? "quote_currency_identity" : "pair_price_inverse";
      }
      pnl = calculateForexPnl({ symbol: String(row.symbol), side: String(row.side) as "long" | "short", entryPrice: Number(row.entry_price), exitPrice: parsed.data.exitPrice, quantityLots: Number(row.quantity), contractSize: Number(row.contract_size || 100_000), accountCurrency, quoteToAccountRate: conversionRate, fees: totalFees });
      notional = calculateForexNotional({ symbol: String(row.symbol), entryPrice: Number(row.entry_price), quantityLots: Number(row.quantity), contractSize: Number(row.contract_size || 100_000), accountCurrency, quoteToAccountRate: conversionRate });
    } catch (error) {
      return NextResponse.json({ error: { code: "FINANCIAL_CALCULATION_UNAVAILABLE", message: error instanceof Error ? error.message : "P&L could not be calculated." } }, { status: 422 });
    }
    const calculationInputs = {
      formula: "signed_price_move × quantity_lots × contract_size × quote_to_account_rate − total_fees",
      symbol: pair.symbol, side: row.side, entryPrice: Number(row.entry_price), exitPrice: parsed.data.exitPrice,
      quantityLots: Number(row.quantity), contractSize: Number(row.contract_size || 100_000),
      openingFees: Number(row.fees || 0), closingFees: parsed.data.fees, totalFees, accountCurrency,
      quoteToAccountRate: conversionRate, conversionSource,
    };
    const result = await closeTradeAtomically({
      userId: session.user.id, accountId, tradeId: id, key, requestHash, claimToken: randomUUID(),
      exitPrice: parsed.data.exitPrice, fees: parsed.data.fees, pnl,
      pnlPercentage: notional > 0 ? Number(((pnl / notional) * 100).toFixed(4)) : 0,
      calculationInputs, conversionSource, conversionTimestamp, quoteToAccountRate: conversionRate,
      accountVersion: account.tradeSubmissionVersion ?? 0,
    });
    if (result.kind === "closed" && result.trade) return NextResponse.json({ trade: result.trade }, { status: 200 });
    if (result.kind === "replay") return NextResponse.json(result.responseBody, { status: result.responseStatus || 200 });
    if (result.kind === "conflict") return NextResponse.json({ error: { code: "IDEMPOTENCY_CONFLICT", message: "This idempotency key was already used with a different close request." } }, { status: 409 });
    return NextResponse.json({ error: { code: "ACCOUNT_STATE_CHANGED", message: "The trade or account changed during closure. Refresh and review the current position." } }, { status: 409 });
  } catch (error) {
    console.error("POST /api/trades/[id]/close error:", error);
    return NextResponse.json({ error: "Failed to close trade." }, { status: 500 });
  }
}
