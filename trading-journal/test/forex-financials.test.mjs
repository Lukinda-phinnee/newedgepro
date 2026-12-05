import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateForexNotional,
  calculateForexPipInfo,
  calculateForexPnl,
  calculateForexRisk,
  calculateRiskPercent,
  getForexPair,
} from "../src/lib/forex-financials.mjs";

const standard = { quantityLots: 0.1, contractSize: 100_000 };

test("EUR/USD standard lot risk and long win/loss match quote-currency arithmetic", () => {
  const shared = { symbol: "EURUSD", side: "long", entryPrice: "1.10000", accountCurrency: "USD", ...standard };
  // 0.1 × 100,000 EUR × (1.10000 − 1.09000) USD/EUR = 100 USD.
  assert.equal(calculateForexRisk({ ...shared, stopLoss: "1.09000" }), 100);
  // 0.1 × 100,000 × (1.10100 − 1.10000) = 10 USD before costs.
  assert.equal(calculateForexPnl({ ...shared, exitPrice: "1.10100" }), 10);
  assert.equal(calculateForexPnl({ ...shared, exitPrice: "1.09900" }), -10);
});

test("GBP/USD scales with lots and supports custom contract specifications", () => {
  const result = calculateForexPnl({
    symbol: "GBPUSD", side: "long", entryPrice: "1.25000", exitPrice: "1.25100",
    quantityLots: "0.2", contractSize: "100000", accountCurrency: "USD",
  });
  assert.equal(result, 20);
  const microContract = calculateForexRisk({
    symbol: "GBPUSD", side: "long", entryPrice: "1.25000", stopLoss: "1.24000",
    quantityLots: "1", contractSize: "10000", accountCurrency: "USD",
  });
  assert.equal(microContract, 100);
});

test("USD/JPY in JPY account currency uses quote currency directly", () => {
  // 0.1 × 100,000 USD × 0.10 JPY/USD = 1,000 JPY.
  assert.equal(calculateForexRisk({
    symbol: "USDJPY", side: "long", entryPrice: "150.00", stopLoss: "149.90",
    ...standard, accountCurrency: "JPY",
  }), 1000);
  assert.equal(calculateForexPnl({
    symbol: "USDJPY", side: "short", entryPrice: "150.00", exitPrice: "149.90",
    ...standard, accountCurrency: "JPY",
  }), 1000);
});

test("USD/JPY in USD account converts the JPY risk at the stop price", () => {
  // 1,000 JPY ÷ 149.90 JPY/USD = 6.671... USD; risk rounds upward.
  assert.equal(calculateForexRisk({
    symbol: "USDJPY", side: "long", entryPrice: "150.00", stopLoss: "149.90",
    ...standard, accountCurrency: "USD",
  }), 6.68);
});

test("EUR/JPY requires and applies explicit JPY-to-USD conversion", () => {
  const args = {
    symbol: "EURJPY", side: "long", entryPrice: "160.00", stopLoss: "159.90",
    ...standard, accountCurrency: "USD", quoteToAccountRate: "0.00670",
  };
  assert.equal(calculateForexRisk(args), 6.7);
  assert.equal(calculateForexPnl({ ...args, exitPrice: "160.10" }), 6.7);
});

test("EUR/GBP conversion to EUR uses the pair's inverse price", () => {
  // 100 GBP risk ÷ 0.8400 GBP/EUR = 119.047... EUR, rounded upward.
  assert.equal(calculateForexRisk({
    symbol: "EURGBP", side: "long", entryPrice: "0.8500", stopLoss: "0.8400",
    quantityLots: 0.01, contractSize: 100_000, accountCurrency: "EUR",
  }), 11.91);
});

test("non-USD account currency uses the pair-implied quote conversion", () => {
  // The account currency is the base currency, so quote cash is converted at 1 / exit.
  // 10 USD ÷ 1.251 USD/GBP = 7.9936... GBP, rounded to 7.99.
  assert.equal(calculateForexPnl({
    symbol: "GBPUSD", side: "long", entryPrice: "1.2500", exitPrice: "1.2510",
    ...standard, accountCurrency: "GBP", quoteToAccountRate: "0.79",
  }), 7.99);
});

test("short trade risk checks stop direction and P&L direction is signed", () => {
  const args = { symbol: "EURUSD", side: "short", entryPrice: "1.1000", quantityLots: "0.1", accountCurrency: "USD" };
  assert.equal(calculateForexRisk({ ...args, stopLoss: "1.1100" }), 100);
  assert.equal(calculateForexPnl({ ...args, exitPrice: "1.0900" }), 100);
  assert.equal(calculateForexPnl({ ...args, exitPrice: "1.1100" }), -100);
  assert.throws(() => calculateForexRisk({ ...args, stopLoss: "1.0900" }), /Stop loss must be/);
});

test("fees are deducted once in account currency and exact decimal prices are retained", () => {
  assert.equal(calculateForexPnl({
    symbol: "EURUSD", side: "long", entryPrice: "1.10000", exitPrice: "1.10100",
    ...standard, accountCurrency: "USD", fees: "3.25",
  }), 6.75);
  assert.equal(calculateForexPnl({
    symbol: "EURUSD", side: "long", entryPrice: "1.100000", exitPrice: "1.100005",
    quantityLots: "0.01", contractSize: "100000", accountCurrency: "USD",
  }), 0.01);
});

test("stop risk includes account-currency commission before rounding up", () => {
  const beforeFees = calculateForexRisk({ symbol: "EURUSD", side: "long", entryPrice: 1.08, stopLoss: 1.079, quantityLots: 0.1, accountCurrency: "USD" });
  const withFees = calculateForexRisk({ symbol: "EURUSD", side: "long", entryPrice: 1.08, stopLoss: 1.079, quantityLots: 0.1, accountCurrency: "USD", fees: 3.25 });
  assert.equal(beforeFees, 10);
  assert.equal(withFees, 13.25);
});

test("notional and risk percentage use account-currency values", () => {
  assert.equal(calculateForexNotional({
    symbol: "EURUSD", entryPrice: "1.1000", quantityLots: "0.1", accountCurrency: "USD",
  }), 11000);
  assert.equal(calculateRiskPercent(100, 10000), 1);
});

test("unknown conversions, symbols, currencies and invalid specifications fail closed", () => {
  assert.throws(() => calculateForexPnl({
    symbol: "EURGBP", side: "long", entryPrice: 0.85, exitPrice: 0.86,
    ...standard, accountCurrency: "USD",
  }), /conversion rate.*required/i);
  assert.throws(() => calculateForexRisk({
    symbol: "XAUUSD", side: "long", entryPrice: 2000, stopLoss: 1990,
    ...standard, accountCurrency: "USD",
  }), /Unsupported Forex/);
  assert.throws(() => calculateForexRisk({
    symbol: "EURUSD", side: "long", entryPrice: 1.1, stopLoss: 1.09,
    ...standard, accountCurrency: "XYZ",
  }), /supported three-letter account currency/);
  assert.throws(() => calculateForexRisk({
    symbol: "EURUSD", side: "long", entryPrice: 1.1, stopLoss: 1.09,
    quantityLots: -0.1, accountCurrency: "USD",
  }), /greater than zero/);
  assert.equal(getForexPair("NQ"), null);
});

test("risk rounds upward to cents so precision never understates the configured risk", () => {
  const risk = calculateForexRisk({
    symbol: "EURUSD", side: "long", entryPrice: "1.1000", stopLoss: "1.099999",
    quantityLots: "0.01", accountCurrency: "USD",
  });
  assert.equal(risk, 0.01);
});

test("Forex pip display uses JPY and non-JPY pip sizes from the shared instrument parser", () => {
  const jpy = calculateForexPipInfo({ symbol: "USDJPY", entryPrice: 150.2, exitPrice: 150.35, side: "long", stopLoss: 150.1, takeProfit: 150.5 });
  assert.deepEqual([jpy.pipSize, jpy.diff, jpy.slPips, jpy.tpPips], [0.01, 15, 10, 30]);
  const nonJpy = calculateForexPipInfo({ symbol: "EURUSD", entryPrice: 1.08, exitPrice: 1.08125, side: "long", stopLoss: 1.079, takeProfit: 1.083 });
  assert.deepEqual([nonJpy.pipSize, nonJpy.diff, nonJpy.slPips, nonJpy.tpPips], [0.0001, 12.5, 10, 30]);
  assert.equal(calculateForexPipInfo({ symbol: "XAUUSD", entryPrice: 2000, exitPrice: 2001, side: "long" }), null);
});
