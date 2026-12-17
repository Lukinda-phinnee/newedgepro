/**
 * Auditable backfill of trade financial snapshots for historical rows.
 *
 * Safety rules:
 *  - Never rewrites entry price, stop loss, take profit, exit price or P&L.
 *  - Never fabricates an account balance for a historical trade. Risk percent is
 *    left empty with an explicit reason, because the balance at entry is unknown.
 *  - Only writes values the shared engine can derive from the stored trade-time
 *    prices (risk amount in the quote currency, planned R:R, realized R).
 *  - Dry run by default. Pass --apply to persist.
 *
 * Run: node --env-file=.env.local scripts/backfill-trade-financials.mjs [--apply]
 */
import { neon } from "@neondatabase/serverless";
import { evaluateTradeFinancials, FINANCIAL_STATUS } from "../src/lib/trade-financials.mjs";

const apply = process.argv.includes("--apply");
const sql = neon(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL);

const rows = await sql`
  select t.id, t.symbol, t.side, t.entry_price, t.stop_loss, t.take_profit, t.exit_price,
         t.quantity, t.contract_size, t.fees, t.pnl, t.account_id,
         a.currency as account_currency
  from trades t
  left join trading_accounts a on a.id = t.account_id
  where t.status = 'closed'
    and t.financial_status is null
  order by t.opened_at asc
`;

const plan = [];
for (const row of rows) {
  const result = evaluateTradeFinancials({
    symbol: String(row.symbol),
    side: String(row.side),
    entryPrice: Number(row.entry_price),
    stopLoss: row.stop_loss == null ? null : Number(row.stop_loss),
    takeProfit: row.take_profit == null ? null : Number(row.take_profit),
    exitPrice: row.exit_price == null ? null : Number(row.exit_price),
    quantity: Number(row.quantity),
    contractSize: row.contract_size == null ? undefined : Number(row.contract_size),
    accountCurrency: String(row.account_currency || "USD").toUpperCase(),
    // Deliberately null: a historical balance at entry cannot be reconstructed.
    accountBalance: null,
    fees: Number(row.fees || 0),
  });

  const blocked = result.status === FINANCIAL_STATUS.INVALID_INPUT || result.status === FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT;
  plan.push({
    id: String(row.id),
    symbol: String(row.symbol),
    status: result.status,
    riskAmount: result.riskAmount.value,
    rr: result.rr.value,
    realizedR: result.rMultiple.value,
    reason: result.reason ?? result.reasons[0] ?? null,
    writable: !blocked,
  });
}

console.table(plan.map(({ id, ...rest }) => ({ id: id.slice(0, 8), ...rest })));
console.log(`${plan.length} historical trade(s); ${plan.filter((p) => p.writable).length} can receive a snapshot.`);
if (!apply) {
  console.log("Dry run only. Re-run with --apply to persist snapshots (prices are never modified).");
  process.exit(0);
}

for (const item of plan.filter((p) => p.writable)) {
  await sql`
    update trades
    set risk_amount = ${item.riskAmount},
        risk_percent = null,
        risk_reward = ${item.rr},
        realized_r = ${item.realizedR},
        financial_status = ${FINANCIAL_STATUS.MISSING_DATA},
        financial_reason = 'Historical trade: balance at entry is unavailable, so risk percent was not derived.',
        calculation_version = 'edgepro-backfill-1',
        calculation_inputs = ${JSON.stringify({ engine: "edgepro-trade-financials-1", source: "historical-backfill", balanceAtEntry: null })}::jsonb
    where id = ${item.id} and financial_status is null
  `;
}
console.log(`Applied ${plan.filter((p) => p.writable).length} snapshot(s).`);
