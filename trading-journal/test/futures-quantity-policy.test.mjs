import test from "node:test";
import assert from "node:assert/strict";
import {
  FINANCIAL_STATUS,
  evaluateTradeFinancials,
  resolveInstrument,
} from "../src/lib/trade-financials.mjs";

test("standard and micro futures declare whole-contract quantity precision in metadata", () => {
  assert.equal(resolveInstrument("NQ").quantityDecimals, 0);
  assert.equal(resolveInstrument("ES").quantityDecimals, 0);
  assert.equal(resolveInstrument("MNQ").quantityDecimals, 0);
  assert.equal(resolveInstrument("MES").quantityDecimals, 0);
  assert.equal(resolveInstrument("NQ").tickSize * resolveInstrument("NQ").multiplier, 5); // $5/tick
  assert.equal(resolveInstrument("MNQ").tickSize * resolveInstrument("MNQ").multiplier, 0.5); // $0.50/tick
  // Non-futures keep their existing unconstrained quantity behavior.
  assert.equal(resolveInstrument("EURUSD").quantityDecimals, null);
  assert.equal(resolveInstrument("AAPL").quantityDecimals, null);
  assert.equal(resolveInstrument("BTCUSD").quantityDecimals, null);
});

test("standard futures reject fractional contracts while preserving integer calculations", () => {
  const rejected = evaluateTradeFinancials({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19990,
    takeProfit: 20030,
    quantity: 0.05,
    accountCurrency: "USD",
    accountBalance: 50000,
  });
  assert.equal(rejected.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(rejected.validation.quantity.ok, false);
  assert.match(rejected.reason, /whole-number contract quantity/i);
  assert.equal(rejected.riskAmount.value, null);
  assert.equal(rejected.riskVerifiable, false);

  const accepted = evaluateTradeFinancials({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19990,
    takeProfit: 20030,
    exitPrice: 20025,
    quantity: 2,
    accountCurrency: "USD",
    accountBalance: 50000,
    fees: 7,
  });
  assert.equal(accepted.status, FINANCIAL_STATUS.VALID);
  assert.equal(accepted.riskAmount.value, 407);
  assert.equal(accepted.pnl.value, 993);
  assert.equal(accepted.rr.value, 3);
  assert.equal(accepted.rMultiple.value, 2.44);
});

test("micro futures reject fractional contracts and calculate tick value correctly", () => {
  const rejected = evaluateTradeFinancials({
    symbol: "MNQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19990,
    takeProfit: 20030,
    quantity: 0.5,
    accountCurrency: "USD",
    accountBalance: 10000,
  });
  assert.equal(rejected.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.equal(rejected.validation.quantity.ok, false);
  assert.match(rejected.reason, /MNQ requires a whole-number contract quantity/i);

  const accepted = evaluateTradeFinancials({
    symbol: "MNQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19990,
    takeProfit: 20030,
    exitPrice: 20015,
    quantity: 3,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 2.5,
  });
  assert.equal(accepted.status, FINANCIAL_STATUS.VALID);
  assert.equal(accepted.instrument.tickSize * accepted.instrument.multiplier, 0.5);
  assert.equal(accepted.riskAmount.value, 62.5); // 10 pts * $2 * 3 contracts + $2.50 fees
  assert.equal(accepted.rewardAmount.value, 180); // 30 pts * $2 * 3
  assert.equal(accepted.rr.value, 3);
  assert.equal(accepted.pnl.value, 87.5); // 15 pts * $2 * 3 - $2.50
  assert.equal(accepted.rMultiple.value, 1.4);
});

test("quantity precision is driven by instrument metadata, not a global assumption", () => {
  const custom = resolveInstrument("TCONTRACT", {
    assetClass: "futures",
    quoteCurrency: "USD",
    multiplier: 2,
    tickSize: 0.25,
    priceDecimals: 2,
    quantityDecimals: 2,
  });
  assert.equal(custom.quantityDecimals, 2);

  const accepted = evaluateTradeFinancials({
    symbol: "TCONTRACT",
    instrumentSpec: {
      assetClass: "futures",
      quoteCurrency: "USD",
      multiplier: 2,
      tickSize: 0.25,
      priceDecimals: 2,
      quantityDecimals: 2,
    },
    side: "long",
    entryPrice: 100,
    stopLoss: 99,
    takeProfit: 101,
    quantity: 0.25,
    accountCurrency: "USD",
    accountBalance: 10000,
  });
  assert.equal(accepted.status, FINANCIAL_STATUS.VALID);
  assert.equal(accepted.riskAmount.value, 0.5);

  const rejected = evaluateTradeFinancials({
    symbol: "TCONTRACT",
    instrumentSpec: {
      assetClass: "futures",
      quoteCurrency: "USD",
      multiplier: 2,
      tickSize: 0.25,
      priceDecimals: 2,
      quantityDecimals: 2,
    },
    side: "long",
    entryPrice: 100,
    stopLoss: 99,
    takeProfit: 101,
    quantity: 0.255,
    accountCurrency: "USD",
    accountBalance: 10000,
  });
  assert.equal(rejected.status, FINANCIAL_STATUS.INVALID_INPUT);
  assert.match(rejected.reason, /at most 2 decimal places/i);
});
