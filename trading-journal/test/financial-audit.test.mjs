import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateRealizedR,
  evaluateTradeFinancials,
  FINANCIAL_STATUS,
  resolveInstrument,
} from "../src/lib/trade-financials.mjs";

test("EURUSD account-currency identity: risk, RR, account return and notional exposure use distinct denominators", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.09,
    takeProfit: 1.13,
    exitPrice: 1.12,
    quantity: 1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 1000);
  assert.equal(result.riskPercent.value, 10);
  assert.equal(result.rewardAmount.value, 3000);
  assert.equal(result.rr.value, 3);
  assert.equal(result.notional.value, 110000);
  assert.equal(result.notionalExposurePercent.value, 1100);
  assert.equal(result.pnl.value, 2000);
  assert.equal(result.returnOnAccountPercent.value, 20);
  assert.equal(result.rMultiple.value, 2);
});

test("forex fees are included in risk and realized P&L", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.09,
    takeProfit: 1.13,
    exitPrice: 1.12,
    quantity: 1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 50,
  });
  assert.equal(result.riskAmount.value, 1050);
  assert.equal(result.riskPercent.value, 10.5);
  assert.equal(result.pnl.value, 1950);
  assert.equal(result.rMultiple.value, 1.86);
  assert.equal(result.returnOnAccountPercent.value, 19.5);
});

test("broker-prefixed FRXGBPUSD resolves and the corrected stop yields 30 USD risk", () => {
  const result = evaluateTradeFinancials({
    symbol: "FRXGBPUSD",
    side: "long",
    entryPrice: 1.123,
    stopLoss: 1.12,
    takeProfit: 1.132,
    exitPrice: 1.132,
    quantity: 0.1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10090,
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.symbol, "GBPUSD");
  assert.equal(result.riskAmount.value, 30);
  assert.equal(result.riskPercent.value, 0.2973);
  assert.equal(result.rr.value, 3);
  assert.equal(result.pnl.value, 90);
  assert.equal(result.returnOnAccountPercent.value, 0.892);
  assert.equal(result.notionalExposurePercent.value, 111.2983);
  assert.equal(result.rMultiple.value, 3);
});

test("the reported historical trade (long stop above entry) is invalid and yields no risk or RR", () => {
  const result = evaluateTradeFinancials({
    symbol: "FRXGBPUSD",
    side: "long",
    entryPrice: 1.123,
    stopLoss: 1.2,
    takeProfit: 1.132,
    exitPrice: 1.132,
    quantity: 0.1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10090,
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(result.validation.stopLoss.ok, false);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskAmount.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(result.riskPercent.value, null);
  assert.equal(result.rr.value, null);
  assert.equal(result.rr.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(result.riskVerifiable, false);
  assert.match(result.validation.stopLoss.reason, /below entry/i);
});

test("short trade directional validation and metrics", () => {
  const valid = evaluateTradeFinancials({
    symbol: "GBPUSD",
    side: "short",
    entryPrice: 1.3,
    stopLoss: 1.31,
    takeProfit: 1.28,
    exitPrice: 1.28,
    quantity: 0.1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10000,
  });
  assert.equal(valid.status, FINANCIAL_STATUS.VALID);
  assert.equal(valid.riskAmount.value, 100);
  assert.equal(valid.rr.value, 2);
  assert.equal(valid.pnl.value, 200);

  const invalidTarget = evaluateTradeFinancials({
    symbol: "GBPUSD",
    side: "short",
    entryPrice: 1.3,
    stopLoss: 1.31,
    takeProfit: 1.32,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10000,
  });
  assert.equal(invalidTarget.validation.takeProfit.ok, false);
  assert.equal(invalidTarget.rr.value, null);
});

test("cross pair without conversion rate is MISSING_CONVERSION_RATE and never fabricates risk", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURGBP",
    side: "long",
    entryPrice: 0.85,
    stopLoss: 0.84,
    takeProfit: 0.87,
    exitPrice: 0.87,
    quantity: 1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(result.riskAmount.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(result.riskPercent.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(result.pnl.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(result.riskVerifiable, false);
});

test("cross pair with a verified conversion rate produces account-currency risk", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURGBP",
    side: "long",
    entryPrice: 0.85,
    stopLoss: 0.84,
    takeProfit: 0.87,
    exitPrice: 0.87,
    quantity: 1,
    contractSize: 100000,
    accountCurrency: "USD",
    accountBalance: 10000,
    quoteToAccountRate: 1.27,
    conversionSource: "test-feed",
    conversionTimestamp: "2026-12-14T11:59:30.000Z",
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 1270);
  assert.equal(result.riskPercent.value, 12.7);
  assert.equal(result.conversion.rate, 1.27);
  assert.equal(result.conversion.source, "test-feed");
  assert.equal(result.conversion.timestamp, "2026-12-14T11:59:30.000Z");
});

test("stock uses share multiplier 1 and its own price distance, not Forex pips", () => {
  const result = evaluateTradeFinancials({
    symbol: "AAPL",
    side: "long",
    entryPrice: 100,
    stopLoss: 95,
    takeProfit: 110,
    exitPrice: 110,
    quantity: 10,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 5,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.assetClass, "stock");
  assert.equal(result.instrument.multiplier, 1);
  assert.equal(result.riskAmount.value, 55);
  assert.equal(result.riskPercent.value, 0.55);
  assert.equal(result.rewardAmount.value, 100);
  assert.equal(result.rr.value, 2);
  assert.equal(result.notional.value, 1000);
  assert.equal(result.notionalExposurePercent.value, 10);
  assert.equal(result.pnl.value, 95);
  assert.equal(result.rMultiple.value, 1.73);
  assert.equal(result.returnOnAccountPercent.value, 0.95);
});

test("futures use the contract multiplier (NQ 20)", () => {
  const result = evaluateTradeFinancials({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19990,
    takeProfit: 20020,
    exitPrice: 20020,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 50000,
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.assetClass, "futures");
  assert.equal(result.instrument.multiplier, 20);
  assert.equal(result.riskAmount.value, 200);
  assert.equal(result.riskPercent.value, 0.4);
  assert.equal(result.rewardAmount.value, 400);
  assert.equal(result.pnl.value, 400);
  assert.equal(result.returnOnAccountPercent.value, 0.8);
  assert.equal(result.rMultiple.value, 2);
});

test("crypto uses its own multiplier and precision", () => {
  const result = evaluateTradeFinancials({
    symbol: "BTCUSD",
    side: "long",
    entryPrice: 50000,
    stopLoss: 49000,
    takeProfit: 52000,
    exitPrice: 52000,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 0,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.assetClass, "crypto");
  assert.equal(result.riskAmount.value, 100);
  assert.equal(result.riskPercent.value, 1);
  assert.equal(result.rewardAmount.value, 200);
  assert.equal(result.notional.value, 5000);
  assert.equal(result.notionalExposurePercent.value, 50);
  assert.equal(result.returnOnAccountPercent.value, 2);
});

test("an instrument without a specification is UNSUPPORTED_INSTRUMENT", () => {
  assert.throws(
    () => resolveInstrument("FOOBAR"),
    (error) => error.financialStatus === FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT,
  );
  const result = evaluateTradeFinancials({
    symbol: "FOOBAR",
    side: "long",
    entryPrice: 100,
    stopLoss: 90,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 1000,
  });
  assert.equal(result.status, FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT);
  assert.equal(result.instrument, null);
  assert.equal(result.riskAmount.value, null);
});

test("missing stop loss makes risk unavailable while RR stays unavailable", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    takeProfit: 1.12,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10000,
  });
  assert.equal(result.status, FINANCIAL_STATUS.MISSING_DATA);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskPercent.value, null);
  assert.equal(result.rr.value, null);
  assert.equal(result.riskVerifiable, false);
});

test("realized R uses stored initial risk, never a recomputed denominator", () => {
  assert.equal(calculateRealizedR({ pnl: 90, initialRisk: 30, initialRiskStatus: "VALID" }).value, 3);
  const noRisk = calculateRealizedR({ pnl: 90, initialRisk: null });
  assert.equal(noRisk.value, null);
  assert.match(noRisk.reason, /no verified initial risk/i);
  const invalidRisk = calculateRealizedR({ pnl: 90, initialRisk: 30, initialRiskStatus: "MISSING_CONVERSION_RATE" });
  assert.equal(invalidRisk.value, null);
  assert.match(invalidRisk.reason, /not verified/i);
  const noPnl = calculateRealizedR({ pnl: null, initialRisk: 30, initialRiskStatus: "VALID" });
  assert.equal(noPnl.value, null);
});

test("realized R regression: lifecycle close uses opening-fee-inclusive initial risk snapshot", () => {
  // Lifecycle close record: stop-distance risk $100 + $2 opening fee = $102 initial risk.
  // Gross $200 - $5 total fees = $195 net P&L. R = 195 / 102 = 1.91 (not 195 / 103 = 1.89).
  const opened = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.11,
    quantity: 0.2,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 2,
  });
  assert.equal(opened.riskAmount.value, 102);
  assert.equal(opened.riskAmount.status, FINANCIAL_STATUS.VALID);

  const closed = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.11,
    exitPrice: 1.11,
    quantity: 0.2,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 5,
  });
  assert.equal(closed.pnl.value, 195);
  // At close the engine's recomputed risk includes total fees ($100 + $5 = $105);
  // that value must NOT be used as the realized-R denominator.
  assert.equal(closed.riskAmount.value, 105);
  const realized = calculateRealizedR({
    pnl: closed.pnl.value,
    initialRisk: opened.riskAmount.value,
    initialRiskStatus: opened.riskAmount.status,
  });
  assert.equal(realized.status, FINANCIAL_STATUS.VALID);
  assert.equal(realized.value, 1.91);
  assert.notEqual(realized.value, 1.86); // 195 / 105
  assert.notEqual(realized.value, 1.89); // 195 / 103

  // Closed-at-creation record with a single $3 fees field: initial risk $103,
  // net P&L $197, R = 197 / 103 = 1.91.
  const closedAtCreate = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.095,
    takeProfit: 1.11,
    exitPrice: 1.11,
    quantity: 0.2,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 3,
  });
  assert.equal(closedAtCreate.riskAmount.value, 103);
  assert.equal(closedAtCreate.pnl.value, 197);
  assert.equal(calculateRealizedR({
    pnl: closedAtCreate.pnl.value,
    initialRisk: closedAtCreate.riskAmount.value,
    initialRiskStatus: closedAtCreate.riskAmount.status,
  }).value, 1.91);
});
