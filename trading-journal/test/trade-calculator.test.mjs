import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateTrade,
  extractGovernanceRiskCaps,
  getCalculatorInstrument,
  getConversionRequirement,
} from "../src/lib/trade-calculator.mjs";

function makeAccount(overrides = {}) {
  return {
    id: "account-a",
    name: "Test Account",
    currency: "USD",
    currentBalance: 100_000,
    startingBalance: 100_000,
    riskPerTradePercent: 1,
    status: "active",
    metrics: { dailyLossRemaining: 5_000, drawdownRemaining: 5_000 },
    ...overrides,
  };
}

function riskRule(threshold = 1, overrides = {}) {
  return {
    id: "rule-risk",
    ruleName: "Risk per trade",
    condition: "risk_per_trade",
    comparisonOperator: ">",
    thresholdValue: threshold,
    isActive: true,
    consequence: "BLOCK",
    classification: "hard",
    ...overrides,
  };
}

function calc(input = {}) {
  const {
    account = makeAccount(),
    rules = [riskRule()],
    openExposure = { totalRiskAmount: 0, unverifiedCount: 0 },
    ...rest
  } = input;
  return calculateTrade({ account, rules, openExposure, ...rest });
}

function issueCodes(result) {
  return result.issues.map((item) => item.code);
}

const validConversion = {
  status: "VALID",
  rate: 0.0067,
  source: "test-provider",
  timestamp: new Date().toISOString(),
};

test("Forex pip distance, pip value and position sizing use the shared financial engine", () => {
  const result = calc({
    symbol: "EURUSD",
    side: "long",
    entryPrice: "1.1000",
    stopLoss: "1.0900",
    takeProfit: "1.1200",
    riskPercent: "1",
  });
  assert.equal(result.status, "OK");
  assert.equal(result.category, "forex");
  assert.equal(result.distances.unit, "pips");
  assert.equal(result.distances.pipSize, 0.0001);
  assert.equal(result.forex.stopPips, 100);
  assert.equal(result.forex.targetPips, 200);
  assert.equal(result.forex.pipSize, 0.0001);
  assert.equal(result.forex.pipValue, 10);
  assert.equal(result.allowedQuantity, 1);
  assert.equal(result.actualRisk, 1000);
  assert.equal(result.actualRiskPercent, 1);
  assert.equal(result.grossReward, 2000);
  assert.equal(result.grossRr, 2);
  assert.equal(result.estimatedFees, 0);
  assert.equal(result.netReward, 2000);
});

test("Major and JPY Forex pairs size from their own pip sizes and conversion rules", () => {
  const gbp = calc({
    symbol: "GBPUSD",
    side: "long",
    entryPrice: "1.2500",
    stopLoss: "1.2400",
    takeProfit: "1.2700",
    riskPercent: "1",
  });
  assert.equal(gbp.status, "OK");
  assert.equal(gbp.forex.pipSize, 0.0001);
  assert.equal(gbp.forex.stopPips, 100);
  assert.equal(gbp.forex.pipValue, 10);
  assert.equal(gbp.allowedQuantity, 1);

  const jpy = calc({
    symbol: "USDJPY",
    side: "long",
    entryPrice: "150.00",
    stopLoss: "149.00",
    takeProfit: "152.00",
    riskPercent: "1",
  });
  assert.equal(jpy.status, "OK");
  assert.equal(jpy.forex.pipSize, 0.01);
  assert.equal(jpy.forex.stopPips, 100);
  assert.equal(jpy.forex.targetPips, 200);
  assert.equal(jpy.forex.pipValue, 6.66666667);
  assert.equal(jpy.allowedQuantity, 1.48999999);
  assert.ok(jpy.actualRisk <= 1000);
  assert.ok(jpy.actualRisk > 999);
  assert.equal(jpy.conversion.required, false);
});

test("Broker-prefixed and suffixed Forex symbols resolve through the shared parser", () => {
  const prefixed = calc({
    symbol: "frxGBPUSD",
    side: "long",
    entryPrice: "1.2500",
    stopLoss: "1.2400",
    takeProfit: "1.2700",
    riskPercent: "1",
  });
  const suffixed = calc({
    symbol: "EURUSD.pro",
    side: "short",
    entryPrice: "1.1000",
    stopLoss: "1.1100",
    takeProfit: "1.0800",
    riskPercent: "1",
  });
  assert.equal(prefixed.status, "OK");
  assert.equal(prefixed.instrument.symbol, "GBPUSD");
  assert.equal(prefixed.forex.pipSize, 0.0001);
  assert.equal(prefixed.forex.stopPips, 100);
  assert.equal(suffixed.status, "OK");
  assert.equal(suffixed.instrument.symbol, "EURUSD");
  assert.equal(suffixed.forex.stopPips, 100);
  assert.equal(suffixed.forex.targetPips, 200);
});

test("Cross-currency Forex quotes require a fresh verified conversion and apply it", () => {
  const base = {
    symbol: "EURJPY",
    side: "long",
    entryPrice: "160.00",
    stopLoss: "159.90",
    takeProfit: "160.20",
    riskPercent: "1",
  };

  const withRate = calc({ ...base, conversion: validConversion });
  assert.equal(withRate.status, "OK");
  assert.equal(withRate.conversion.required, true);
  assert.equal(withRate.conversion.status, "VALID");
  assert.equal(withRate.conversion.rate, 0.0067);
  assert.equal(withRate.conversion.source, "test-provider");
  assert.equal(withRate.forex.pipValue, 6.7);
  assert.ok(withRate.allowedQuantity > 0);
  assert.ok(withRate.actualRisk <= 1000);
  assert.equal(withRate.finalize?.status, undefined);

  const requirement = getConversionRequirement({ symbol: "EURJPY", accountCurrency: "USD" });
  assert.deepEqual(
    { required: requirement.required, from: requirement.from, to: requirement.to },
    { required: true, from: "JPY", to: "USD" },
  );
});

test("Missing and stale conversion rates fail closed as UNVERIFIED", () => {
  const base = {
    symbol: "EURJPY",
    side: "long",
    entryPrice: "160.00",
    stopLoss: "159.90",
    takeProfit: "160.20",
    riskPercent: "1",
  };
  const missing = calc(base);
  assert.equal(missing.status, "UNVERIFIED");
  assert.ok(issueCodes(missing).includes("CONVERSION_MISSING"));
  assert.equal(missing.allowedQuantity, null);
  assert.equal(missing.conversion.status, "MISSING_RATE");

  const stale = calc({
    ...base,
    conversion: { ...validConversion, timestamp: "2000-01-01T00:00:00.000Z" },
  });
  assert.equal(stale.status, "UNVERIFIED");
  assert.ok(issueCodes(stale).includes("CONVERSION_STALE"));
  assert.equal(stale.allowedQuantity, null);
});

test("Long and short directional validation reports explicit errors without Math.abs", () => {
  const longStop = calc({
    symbol: "EURUSD", side: "long", entryPrice: "1.1000", stopLoss: "1.1000", takeProfit: "1.1200",
  });
  assert.equal(longStop.status, "INVALID_INPUT");
  assert.ok(issueCodes(longStop).includes("STOP_DIRECTION"));
  assert.equal(longStop.allowedQuantity, null);

  const longTarget = calc({
    symbol: "EURUSD", side: "long", entryPrice: "1.1000", stopLoss: "1.0900", takeProfit: "1.0900",
  });
  assert.ok(issueCodes(longTarget).includes("TARGET_DIRECTION"));

  const shortStop = calc({
    symbol: "EURUSD", side: "short", entryPrice: "1.1000", stopLoss: "1.1000", takeProfit: "1.0800",
  });
  assert.ok(issueCodes(shortStop).includes("STOP_DIRECTION"));

  const shortTarget = calc({
    symbol: "EURUSD", side: "short", entryPrice: "1.1000", stopLoss: "1.1100", takeProfit: "1.1200",
  });
  assert.ok(issueCodes(shortTarget).includes("TARGET_DIRECTION"));

  for (const result of [longStop, longTarget, shortStop, shortTarget]) {
    assert.equal(result.status, "INVALID_INPUT");
    assert.equal(result.rawQuantity, null);
  }
});

test("Zero or negative prices and missing prices are invalid messages, not silent corrections", () => {
  const missing = calc({ symbol: "EURUSD", side: "long", entryPrice: "", stopLoss: null, takeProfit: undefined });
  assert.equal(missing.status, "INVALID_INPUT");
  for (const code of ["MISSING_ENTRY", "MISSING_STOP_LOSS", "MISSING_TAKE_PROFIT"]) {
    assert.ok(issueCodes(missing).includes(code));
  }
  const negative = calc({
    symbol: "EURUSD", side: "long", entryPrice: "-1", stopLoss: "0", takeProfit: "-2",
  });
  assert.equal(negative.status, "INVALID_INPUT");
  assert.ok(issueCodes(negative).includes("INVALID_PRICE"));
  assert.equal(negative.issues.filter((item) => item.code === "INVALID_PRICE").length, 3);
});

test("Stock position sizing uses price movement, percentage movement and permitted quantity", () => {
  const result = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(result.status, "OK");
  assert.equal(result.category, "stocks");
  assert.equal(result.stocks.stopPoints, 1);
  assert.equal(result.stocks.targetPoints, 2);
  assert.equal(result.stocks.stopPercent, 1);
  assert.equal(result.stocks.targetPercent, 2);
  assert.equal(result.rawQuantity, 1000);
  assert.equal(result.allowedQuantity, 1000);
  assert.equal(result.quantityStep, 1);
  assert.equal(result.actualRisk, 1000);
  assert.equal(result.grossReward, 2000);
});

test("Futures tick distances, tick value and contract sizing use the stored contract specification", () => {
  const result = calc({
    symbol: "NQ",
    side: "long",
    entryPrice: "18000",
    stopLoss: "17990",
    takeProfit: "18030",
    riskPercent: "1",
    commission: "2",
  });
  assert.equal(result.status, "OK");
  assert.equal(result.category, "futures");
  assert.equal(result.futures.tickSize, 0.25);
  assert.equal(result.futures.stopTicks, 40);
  assert.equal(result.futures.targetTicks, 120);
  assert.equal(result.futures.tickValue, 5);
  assert.equal(result.rawQuantity, 4.99);
  assert.equal(result.allowedQuantity, 4);
  assert.equal(result.quantityStep, 1);
  assert.equal(result.actualRisk, 802);
  assert.equal(result.grossReward, 2400);
  assert.equal(result.estimatedFees, 2);
  assert.equal(result.netReward, 2398);
});

test("Crypto position sizing reports price movement, quantity and account-currency risk", () => {
  const result = calc({
    symbol: "BTCUSD",
    side: "long",
    entryPrice: "60000",
    stopLoss: "59000",
    takeProfit: "62000",
    riskPercent: "1",
  });
  assert.equal(result.status, "OK");
  assert.equal(result.category, "crypto");
  assert.equal(result.crypto.stopPriceMove, 1000);
  assert.equal(result.crypto.targetPriceMove, 2000);
  assert.equal(result.crypto.stopPercent, 1.6667);
  assert.equal(result.crypto.targetPercent, 3.3333);
  assert.equal(result.rawQuantity, 1);
  assert.equal(result.allowedQuantity, 1);
  assert.equal(result.actualRisk, 1000);
  assert.equal(result.grossReward, 2000);
});

test("Quantity rounds DOWN to the permitted increment and recalculated risk never exceeds budget", () => {
  const result = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "97",
    takeProfit: "109",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(result.status, "OK");
  assert.equal(result.rawQuantity, 333.33333333);
  assert.equal(result.allowedQuantity, 333);
  assert.equal(result.quantityStep, 1);
  assert.equal(result.actualRisk, 999);
  assert.ok(result.actualRisk <= result.riskBudget.effectiveAmount);
  assert.equal(result.actualRiskPercent, 0.999);

  const fractional = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "94",
    takeProfit: "112",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 1, quantityIncrement: "0.5" },
  });
  assert.equal(fractional.status, "OK");
  assert.equal(fractional.allowedQuantity, 166.5);
  assert.equal(fractional.quantityStep, 0.5);
  assert.ok(fractional.actualRisk <= fractional.riskBudget.effectiveAmount);
});

test("Commission and fee assumptions reduce allowed size and net reward", () => {
  const result = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    commission: "10",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(result.status, "OK");
  assert.equal(result.rawQuantity, 990);
  assert.equal(result.allowedQuantity, 990);
  assert.equal(result.estimatedFees, 10);
  assert.equal(result.actualRisk, 1000);
  assert.equal(result.grossReward, 1980);
  assert.equal(result.netReward, 1970);
  assert.equal(result.netRr, 1.97);
  assert.equal(result.costs.source, "user_assumptions");
  assert.equal(result.values.actualRisk, "engine");
  assert.equal(result.values.estimatedFees, "estimated");
});

test("Remaining daily drawdown capacity limits the effective risk budget", () => {
  const result = calc({
    account: makeAccount({ metrics: { dailyLossRemaining: 500, drawdownRemaining: 5000 } }),
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(result.status, "OK");
  assert.equal(result.riskBudget.effectiveAmount, 500);
  assert.equal(result.riskBudget.permittedAmount, 500);
  assert.equal(result.riskBudget.limitingKey, "daily_loss_remaining");
  assert.equal(result.allowedQuantity, 500);
  assert.equal(result.actualRisk, 500);
  assert.equal(result.actualRiskPercent, 0.5);
  assert.equal(result.riskBudget.manualOverrideBlocked, true);
  assert.ok(issueCodes(result).includes("RISK_REQUEST_EXCEEDS_PERMITTED"));
});

test("Remaining overall drawdown capacity limits the effective risk budget", () => {
  const result = calc({
    account: makeAccount({ metrics: { dailyLossRemaining: 5000, drawdownRemaining: 300 } }),
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(result.status, "OK");
  assert.equal(result.riskBudget.effectiveAmount, 300);
  assert.equal(result.riskBudget.limitingKey, "drawdown_remaining");
  assert.equal(result.allowedQuantity, 300);
  assert.equal(result.actualRisk, 300);
  assert.ok(issueCodes(result).includes("RISK_REQUEST_EXCEEDS_PERMITTED"));
});

test("Existing open exposure limits the effective risk budget after remaining drawdown", () => {
  const result = calc({
    account: makeAccount({ metrics: { dailyLossRemaining: 5000, drawdownRemaining: 1000 } }),
    openExposure: { totalRiskAmount: 800, unverifiedCount: 0 },
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(result.status, "OK");
  assert.equal(result.riskBudget.effectiveAmount, 200);
  assert.equal(result.riskBudget.limitingKey, "open_exposure");
  assert.equal(result.allowedQuantity, 200);
  assert.equal(result.actualRisk, 200);
  assert.ok(issueCodes(result).includes("RISK_REQUEST_EXCEEDS_PERMITTED"));

  const unverified = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    openExposure: { totalRiskAmount: 0, unverifiedCount: 1 },
  });
  assert.equal(unverified.status, "UNVERIFIED");
  assert.ok(issueCodes(unverified).includes("OPEN_EXPOSURE_UNVERIFIED"));
});

test("No remaining risk capacity is an explicit error", () => {
  const result = calc({
    account: makeAccount({ metrics: { dailyLossRemaining: 0, drawdownRemaining: 5000 } }),
    symbol: "EURUSD",
    side: "long",
    entryPrice: "1.1",
    stopLoss: "1.09",
    takeProfit: "1.12",
    riskPercent: "1",
  });
  assert.equal(result.status, "INVALID_INPUT");
  assert.ok(issueCodes(result).includes("NO_RISK_CAPACITY"));
  assert.equal(result.allowedQuantity, null);
});

test("Unsupported instruments and missing contract specifications fail closed", () => {
  const metal = calc({
    symbol: "XAUUSD", side: "long", entryPrice: "2000", stopLoss: "1990", takeProfit: "2020",
  });
  assert.equal(metal.status, "UNSUPPORTED_INSTRUMENT");
  assert.ok(issueCodes(metal).includes("UNSUPPORTED_INSTRUMENT"));

  const unknown = calc({
    symbol: "NOTREAL", side: "long", entryPrice: "100", stopLoss: "99", takeProfit: "102",
  });
  assert.equal(unknown.status, "UNSUPPORTED_INSTRUMENT");

  const incompleteSpec = calc({
    symbol: "MYSTERY",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    instrumentSpec: { quoteCurrency: "USD" },
  });
  assert.equal(incompleteSpec.status, "UNSUPPORTED_INSTRUMENT");

  const info = getCalculatorInstrument({ symbol: "NQ" });
  assert.equal(info.status, "OK");
  assert.equal(info.category, "futures");
});

test("Invalid quantity increments are rejected explicitly", () => {
  const zero = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityIncrement: "0" },
  });
  assert.equal(zero.status, "INVALID_INPUT");
  assert.ok(issueCodes(zero).includes("INVALID_QUANTITY_INCREMENT"));

  const tooPrecise = calc({
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0, quantityIncrement: "0.5" },
  });
  assert.equal(tooPrecise.status, "INVALID_INPUT");
  assert.ok(issueCodes(tooPrecise).includes("INVALID_QUANTITY_INCREMENT"));
});

test("Account governance rules constrain risk and instrument permission", () => {
  const limited = calc({
    rules: [riskRule(0.5), { ...riskRule(), id: "rule-hard", ruleName: "Hard cap", thresholdValue: 0.25 }],
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
    riskPercent: "1",
    instrumentSpec: { quantityDecimals: 0 },
  });
  assert.equal(limited.status, "OK");
  assert.equal(limited.riskBudget.effectiveAmount, 250);
  assert.equal(limited.riskBudget.effectivePercent, 0.25);
  assert.equal(limited.riskBudget.limitingRuleId, "rule-hard");
  assert.equal(limited.allowedQuantity, 250);

  const disallowed = calc({
    rules: [
      riskRule(),
      {
        id: "rule-instrument",
        ruleName: "Allowed symbols",
        condition: "instrument",
        comparisonOperator: "IN",
        thresholdValue: ["EURUSD"],
        isActive: true,
      },
    ],
    symbol: "GBPUSD",
    side: "long",
    entryPrice: "1.25",
    stopLoss: "1.24",
    takeProfit: "1.27",
  });
  assert.equal(disallowed.status, "INVALID_INPUT");
  assert.ok(issueCodes(disallowed).includes("INSTRUMENT_NOT_PERMITTED"));
});

test("Governance outcomes and risk caps flow from the authoritative rule shape", () => {
  const noRules = calc({
    symbol: "EURUSD",
    side: "long",
    entryPrice: "1.1",
    stopLoss: "1.09",
    takeProfit: "1.12",
    rules: [],
  });
  assert.equal(noRules.status, "UNVERIFIED");
  assert.ok(issueCodes(noRules).includes("RULES_UNAVAILABLE"));

  const missingRiskRule = calc({
    symbol: "EURUSD",
    side: "long",
    entryPrice: "1.1",
    stopLoss: "1.09",
    takeProfit: "1.12",
    rules: [
      {
        id: "rule-rr",
        ruleName: "Minimum RR",
        condition: "min_rr",
        comparisonOperator: ">=",
        thresholdValue: 2,
        isActive: true,
      },
    ],
  });
  assert.equal(missingRiskRule.status, "UNVERIFIED");
  assert.ok(issueCodes(missingRiskRule).includes("RISK_RULE_REQUIRED"));

  const caps = extractGovernanceRiskCaps({
    verdict: "WARN",
    triggeredRules: [
      {
        ruleId: "recovery-1",
        ruleName: "Recovery mode",
        metric: "risk_per_trade",
        classification: "WARN",
        threshold: 0.5,
      },
      { ruleId: "position-1", ruleName: "Max size", metric: "position_size", threshold: 2 },
      { ruleId: "other", ruleName: "Other", metric: "risk_per_trade", threshold: "not-a-number" },
    ],
  });
  assert.deepEqual(caps, [
    { ruleId: "recovery-1", label: "Recovery mode", percent: 0.5 },
  ]);
});

test("Account switching recalculates currency, balance, risk budget and position size", () => {
  const usdAccount = makeAccount();
  const eurAccount = makeAccount({
    id: "account-b",
    name: "EUR Account",
    currency: "EUR",
    currentBalance: 20_000,
    startingBalance: 20_000,
    riskPerTradePercent: 0.5,
    metrics: { dailyLossRemaining: 5_000, drawdownRemaining: 5_000 },
  });
  const base = {
    symbol: "AAPL",
    side: "long",
    entryPrice: "100",
    stopLoss: "99",
    takeProfit: "102",
  };
  const first = calc({ ...base, account: usdAccount, riskPercent: "1", instrumentSpec: { quantityDecimals: 0 } });
  assert.equal(first.status, "OK");
  assert.equal(first.actualRisk, 1000);
  assert.equal(first.allowedQuantity, 1000);

  const converted = calc({
    ...base,
    account: eurAccount,
    riskPercent: "0.5",
    instrumentSpec: { quantityDecimals: 0 },
    conversion: {
      status: "VALID",
      rate: 0.9,
      source: "test-provider",
      timestamp: new Date().toISOString(),
    },
  });
  assert.equal(converted.status, "OK");
  assert.equal(converted.conversion.required, true);
  assert.equal(converted.conversion.status, "VALID");
  assert.equal(converted.riskBudget.effectiveAmount, 100);
  assert.ok(converted.allowedQuantity > 0);
  assert.ok(converted.actualRisk <= 100);
  assert.notEqual(converted.allowedQuantity, first.allowedQuantity);
});
