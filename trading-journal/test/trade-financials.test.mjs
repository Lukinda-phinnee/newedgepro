import assert from "node:assert/strict";
import { test } from "node:test";

import { FINANCIAL_STATUS, evaluateTradeFinancials } from "../src/lib/trade-financials.mjs";

const base = {
  symbol: "FRXGBPUSD",
  side: "long",
  entryPrice: 1.123,
  stopLoss: 1.12,
  takeProfit: 1.132,
  quantity: 0.1,
  accountCurrency: "USD",
  accountBalance: 10_090,
};

test("broker-prefixed pair resolves and produces consistent risk, RR, P&L and R", () => {
  const result = evaluateTradeFinancials({ ...base, exitPrice: 1.132 });

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument?.quoteCurrency, "USD");
  assert.equal(result.instrument?.baseCurrency, "GBP");
  assert.equal(result.riskAmount.value, 30);
  assert.equal(result.riskPercent.value, 0.2973);
  assert.equal(result.rr.value, 3);
  assert.equal(result.pnl.value, 90);
  assert.equal(result.rMultiple.value, 3);
  assert.equal(result.notional.value, 11_230);
  assert.equal(result.riskVerifiable, true);
});

test("stop loss above entry on a long trade is rejected, not silently absolute-valued", () => {
  const result = evaluateTradeFinancials({ ...base, stopLoss: 1.2, exitPrice: 1.132 });

  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskPercent.value, null);
  assert.equal(result.rr.value, null);
  assert.match(result.reason ?? "", /above entry/i);
  assert.match(result.validation.stopLoss.reason ?? "", /below entry/i);
});

test("short trade validates direction and computes risk from the entry-stop distance", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "short",
    entryPrice: 1.1,
    stopLoss: 1.105,
    takeProfit: 1.09,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 10_000,
    exitPrice: 1.09,
  });

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 500);
  assert.equal(result.riskPercent.value, 5);
  assert.equal(result.rr.value, 2);
  assert.equal(result.pnl.value, 1000);
  assert.equal(result.rMultiple.value, 2);
});

test("short trade with a stop below entry is rejected", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "short",
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.09,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 10_000,
  });

  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.match(result.reason ?? "", /below entry/i);
});

test("long target below entry is rejected", () => {
  const result = evaluateTradeFinancials({ ...base, stopLoss: 1.12, takeProfit: 1.11 });
  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.match(result.validation.takeProfit.reason ?? "", /must be above entry/i);
});

test("broker suffix is tolerated by the shared Forex parser", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD.pro",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.11,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 10_000,
  });

  assert.equal(result.instrument?.symbol, "EURUSD");
  assert.equal(result.riskAmount.value, 500);
});

test("cross pair without a verified conversion rate fails explicitly", () => {
  const result = evaluateTradeFinancials({
    symbol: "GBPJPY",
    side: "long",
    entryPrice: 188.5,
    stopLoss: 188.0,
    takeProfit: 189.5,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 10_000,
  });

  assert.equal(result.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskVerifiable, false);
  assert.match(result.reason ?? "", /conversion rate/i);
});

test("cross pair with a provided rate converts risk and P&L into the account currency", () => {
  const result = evaluateTradeFinancials({
    symbol: "GBPJPY",
    side: "long",
    entryPrice: 188.5,
    stopLoss: 188.0,
    takeProfit: 189.5,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10_000,
    quoteToAccountRate: 0.0067,
    exitPrice: 189.5,
  });

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 33.5);
  assert.equal(result.rewardAmount.value, 67);
  assert.equal(result.rr.value, 2);
  assert.equal(result.pnl.value, 67);
});

test("account currency equal to the base currency uses the pair price, not an assumed rate", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.25,
    stopLoss: 1.24,
    takeProfit: 1.27,
    quantity: 1,
    accountCurrency: "EUR",
    accountBalance: 10_000,
  });

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  // 0.01 * 100000 = 1000 USD converted at the stop price (1/1.24)
  assert.equal(result.riskAmount.value, 806.46);
});

test("equities use a share multiplier and require an explicit spec only when unknown", () => {
  const result = evaluateTradeFinancials({
    symbol: "AAPL",
    side: "long",
    entryPrice: 100,
    stopLoss: 95,
    takeProfit: 110,
    quantity: 10,
    accountCurrency: "USD",
    accountBalance: 20_000,
  });

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 50);
  assert.equal(result.rewardAmount.value, 100);
  assert.equal(result.rr.value, 2);
  assert.equal(result.notional.value, 1000);
  assert.equal(result.instrument?.assetClass, "stock");
});

test("futures use the contract multiplier rather than Forex lot assumptions", () => {
  const result = evaluateTradeFinancials({
    symbol: "NQ",
    side: "long",
    entryPrice: 15_000,
    stopLoss: 14_990,
    takeProfit: 15_030,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 50_000,
  });

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 200);
  assert.equal(result.rewardAmount.value, 600);
  assert.equal(result.rr.value, 3);
  assert.equal(result.notional.value, 300_000);
});

test("crypto is supported without Forex lot conversion", () => {
  const result = evaluateTradeFinancials({
    symbol: "BTCUSD",
    side: "long",
    entryPrice: 50_000,
    stopLoss: 49_000,
    takeProfit: 53_000,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10_000,
  });

  assert.equal(result.riskAmount.value, 100);
  assert.equal(result.rr.value, 3);
  assert.equal(result.riskPercent.value, 1);
});

test("unknown instruments are unsupported instead of silently treated as Forex", () => {
  const result = evaluateTradeFinancials({ ...base, symbol: "ZZZ9" });
  assert.equal(result.status, FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT);
  assert.equal(result.riskAmount.value, null);
});

test("missing take profit keeps risk valid but leaves R:R explicitly unavailable", () => {
  const { takeProfit: _unused, ...withoutTarget } = base;
  const result = evaluateTradeFinancials(withoutTarget);

  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 30);
  assert.equal(result.rr.value, null);
  assert.equal(result.rr.status, FINANCIAL_STATUS.MISSING_DATA);
  assert.match(result.rr.reason ?? "", /take profit/i);
});

test("missing stop loss leaves risk unverifiable", () => {
  const { stopLoss: _unused, ...withoutStop } = base;
  const result = evaluateTradeFinancials(withoutStop);

  assert.equal(result.status, FINANCIAL_STATUS.MISSING_DATA);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskVerifiable, false);
});

test("risk percentage never falls back to notional exposure", () => {
  const result = evaluateTradeFinancials({ ...base, accountBalance: null });
  assert.equal(result.riskAmount.value, 30);
  assert.equal(result.riskPercent.value, null);
  assert.equal(result.riskPercent.status, FINANCIAL_STATUS.MISSING_DATA);
  assert.equal(result.riskVerifiable, false);
});

test("fees are included in risk and P&L exactly once", () => {
  const result = evaluateTradeFinancials({ ...base, fees: 5, exitPrice: 1.132 });
  assert.equal(result.riskAmount.value, 35);
  assert.equal(result.pnl.value, 85);
  assert.equal(result.rMultiple.value, 2.43);
});

test("excess price precision is rejected against the instrument specification", () => {
  const result = evaluateTradeFinancials({ ...base, entryPrice: 1.123456 });
  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.match(result.validation.entry.reason ?? "", /decimal places/i);
});

test("zero and negative prices are rejected", () => {
  const zero = evaluateTradeFinancials({ ...base, entryPrice: 0 });
  assert.equal(zero.status, FINANCIAL_STATUS.INVALID_INPUT);
  const negative = evaluateTradeFinancials({ ...base, stopLoss: -1 });
  assert.equal(negative.validation.stopLoss.ok, false);
});

test("invalid direction is rejected", () => {
  const result = evaluateTradeFinancials({ ...base, side: "sideways" });
  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.match(result.reason ?? "", /long or short/i);
});

test("snapshot records the exact inputs used for the calculation", () => {
  const result = evaluateTradeFinancials({ ...base, exitPrice: 1.132 });
  const snapshot = result.snapshot;
  assert.ok(snapshot && "engine" in snapshot);
  assert.equal(snapshot.engine, "edgepro-trade-financials-1");
  assert.equal(snapshot.entryPrice, 1.123);
  assert.equal(snapshot.stopLoss, 1.12);
  assert.equal(snapshot.accountBalance, 10_090);
});

test("a long stop above entry is invalid and exposes no risk, RR or R-multiple", () => {
  const result = evaluateTradeFinancials({ ...base, stopLoss: 1.2, exitPrice: 1.132 });

  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(result.validation.stopLoss.ok, false);
  assert.match(result.validation.stopLoss.reason ?? "", /below entry/i);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskPercent.value, null);
  assert.equal(result.rr.value, null);
  assert.equal(result.rMultiple.value, null);
});

test("realized R-multiple stays unavailable until a realized exit exists", () => {
  const result = evaluateTradeFinancials({ ...base });

  assert.equal(result.rMultiple.value, null);
  assert.equal(result.rMultiple.status, FINANCIAL_STATUS.MISSING_DATA);
  assert.match(result.rMultiple.reason ?? "", /realized/i);
});
