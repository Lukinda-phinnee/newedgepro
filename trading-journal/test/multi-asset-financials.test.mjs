import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTradeFinancials, FINANCIAL_STATUS, resolveInstrument } from "../src/lib/trade-financials.mjs";

test("forex monetary calculation: lot quantity, point value and fees", () => {
  const result = evaluateTradeFinancials({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1,
    stopLoss: 1.09,
    takeProfit: 1.12,
    exitPrice: 1.12,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 2,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.multiplier, 100000);
  assert.equal(result.distances.pipSize, 0.0001);
  assert.ok(Math.abs(result.distances.stop - 0.01) < 1e-12);
  assert.equal(result.distances.stopUnits, 100); // 100 pips at 0.1 lot
  assert.equal(result.riskAmount.value, 102); // 100 + 2 entry fee
  assert.equal(result.riskPercent.value, 1.02);
  assert.equal(result.rewardAmount.value, 200);
  assert.equal(result.rr.value, 2);
  assert.equal(result.notional.value, 11000);
  assert.equal(result.notionalExposurePercent.value, 110);
  assert.equal(result.pnl.value, 198); // 200 gross - 2 fee
  assert.equal(result.rMultiple.value, 1.94);
  assert.equal(result.returnOnAccountPercent.value, 1.98);
});

test("stock monetary calculation: share quantity, price distance and fees", () => {
  const result = evaluateTradeFinancials({
    symbol: "AAPL",
    side: "long",
    entryPrice: 150,
    stopLoss: 145,
    takeProfit: 160,
    exitPrice: 158,
    quantity: 10,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 5,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.assetClass, "stock");
  assert.equal(result.instrument.multiplier, 1);
  assert.equal(result.instrument.tickSize, 0.01);
  assert.equal(result.distances.stop, 5);
  assert.equal(result.riskAmount.value, 55); // 5 * 10 shares + 5 fee
  assert.equal(result.riskPercent.value, 0.55);
  assert.equal(result.rewardAmount.value, 100);
  assert.equal(result.rr.value, 2);
  assert.equal(result.notional.value, 1500);
  assert.equal(result.notionalExposurePercent.value, 15);
  assert.equal(result.pnl.value, 75); // 8 * 10 - 5 fee
  assert.equal(result.rMultiple.value, 1.36);
  assert.equal(result.returnOnAccountPercent.value, 0.75);
});

test("futures monetary calculation: NQ multiplier, tick value, point value, quantity and fees", () => {
  const instrument = resolveInstrument("NQ");
  assert.equal(instrument.multiplier, 20);
  assert.equal(instrument.tickSize, 0.25);
  assert.equal(instrument.tickSize * instrument.multiplier, 5); // $5 per 0.25-point tick

  const result = evaluateTradeFinancials({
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
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.assetClass, "futures");
  assert.equal(result.instrument.multiplier, 20);
  assert.equal(result.distances.stopUnits, 40); // 10 points = 40 ticks
  assert.equal(result.distances.targetUnits, 120); // 30 points = 120 ticks
  assert.equal(result.riskAmount.value, 407); // 10 pts * $20 * 2 contracts + $7
  assert.equal(result.riskPercent.value, 0.814);
  assert.equal(result.rewardAmount.value, 1200); // 30 pts * $20 * 2
  assert.equal(result.rr.value, 3);
  assert.equal(result.notional.value, 800000); // 20000 * 20 * 2
  assert.equal(result.notionalExposurePercent.value, 1600);
  assert.equal(result.pnl.value, 993); // 25 pts * $20 * 2 - $7
  assert.equal(result.rMultiple.value, 2.44);
  assert.equal(result.returnOnAccountPercent.value, 1.986);
});

test("futures monetary calculation: ES tick value and fee treatment", () => {
  const result = evaluateTradeFinancials({
    symbol: "ES",
    side: "short",
    entryPrice: 5000,
    stopLoss: 5010,
    takeProfit: 4980,
    exitPrice: 4980,
    quantity: 1,
    accountCurrency: "USD",
    accountBalance: 50000,
    fees: 5,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.multiplier, 50);
  assert.equal(result.instrument.tickSize, 0.25);
  assert.equal(result.instrument.tickSize * result.instrument.multiplier, 12.5); // $12.50/tick
  assert.equal(result.riskAmount.value, 505); // 10 pts * $50 + $5
  assert.equal(result.rewardAmount.value, 1000); // 20 pts * $50
  assert.equal(result.rr.value, 2);
  assert.equal(result.pnl.value, 995); // 20 pts * $50 - $5
  assert.equal(result.rMultiple.value, 1.97);
  assert.equal(result.returnOnAccountPercent.value, 1.99);
});

test("crypto monetary calculation: coin quantity, multiplier and fees", () => {
  const result = evaluateTradeFinancials({
    symbol: "BTCUSD",
    side: "long",
    entryPrice: 50000,
    stopLoss: 49000,
    takeProfit: 52000,
    exitPrice: 51000,
    quantity: 0.1,
    accountCurrency: "USD",
    accountBalance: 10000,
    fees: 10,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.instrument.assetClass, "crypto");
  assert.equal(result.instrument.multiplier, 1);
  assert.equal(result.instrument.tickSize, 0.01);
  assert.equal(result.riskAmount.value, 110); // 1000 * 0.1 + 10 fee
  assert.equal(result.riskPercent.value, 1.1);
  assert.equal(result.rewardAmount.value, 200);
  assert.equal(result.rr.value, 2);
  assert.equal(result.notional.value, 5000);
  assert.equal(result.notionalExposurePercent.value, 50);
  assert.equal(result.pnl.value, 90); // 1000 * 0.1 - 10 fee
  assert.equal(result.rMultiple.value, 0.82);
  assert.equal(result.returnOnAccountPercent.value, 0.9);
});
