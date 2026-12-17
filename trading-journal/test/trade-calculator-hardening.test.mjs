import test from "node:test";
import assert from "node:assert/strict";
import {
  SPEC_QUALITY,
  calculateTrade,
  extractGovernanceRiskCaps,
} from "../src/lib/trade-calculator.mjs";
import { resolveAuthoritativeCalculatorState } from "../src/lib/calculator-ui-state.mjs";

const baseAccount = {
  id: "acc-1",
  name: "Test Account",
  currency: "USD",
  currentBalance: 10_000,
  startingBalance: 10_000,
  riskPerTradePercent: 1,
  status: "active",
  metrics: {
    dailyLossRemaining: 400,
    drawdownRemaining: 1_000,
  },
};

const baseRules = [
  {
    id: "rule-risk",
    ruleName: "Max 1% risk per trade",
    condition: "risk_per_trade",
    comparisonOperator: ">",
    thresholdValue: "1",
    isActive: true,
    consequence: "BLOCK_TRADE",
  },
];

const zeroExposure = { totalRiskAmount: 0, unverifiedCount: 0, tradesCount: 0 };

// ---------------------------------------------------------------------------
// P0: Eliminate provisional oversizing & fail-closed governance gating
// ---------------------------------------------------------------------------

test("P0: unresolved governance preview (null or loading) never displays provisional quantity as permitted", () => {
  const result = calculateTrade({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19995,
    takeProfit: 20015,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
  });
  assert.equal(result.status, "OK");
  assert.equal(result.allowedQuantity, 1);

  const pendingNull = resolveAuthoritativeCalculatorState({
    result,
    preview: null,
    previewKey: "k1",
    accountId: "acc-1",
    activeAccountId: "acc-1",
  });
  assert.equal(pendingNull.status, "PENDING");
  assert.equal(pendingNull.canDisplayPermitted, false);
  assert.equal(pendingNull.permittedQuantity, null);

  const pendingLoading = resolveAuthoritativeCalculatorState({
    result,
    preview: { key: "k1", status: "loading" },
    previewKey: "k1",
    accountId: "acc-1",
    activeAccountId: "acc-1",
  });
  assert.equal(pendingLoading.status, "PENDING");
  assert.equal(pendingLoading.canDisplayPermitted, false);
  assert.equal(pendingLoading.permittedQuantity, null);
});

test("P0: failed, timed-out, or incomplete governance preview fails closed", () => {
  const result = { status: "OK", allowedQuantity: 2 };

  const errored = resolveAuthoritativeCalculatorState({
    result,
    preview: { key: "k1", status: "error", message: "Governance verification timed out." },
    previewKey: "k1",
    accountId: "acc-1",
    activeAccountId: "acc-1",
  });
  assert.equal(errored.status, "ERROR");
  assert.equal(errored.canDisplayPermitted, false);
  assert.equal(errored.permittedQuantity, null);

  const incomplete = resolveAuthoritativeCalculatorState({
    result,
    preview: { key: "k1", status: "ready", evaluation: null },
    previewKey: "k1",
    accountId: "acc-1",
    activeAccountId: "acc-1",
  });
  assert.equal(incomplete.status, "ERROR");
  assert.equal(incomplete.canDisplayPermitted, false);
  assert.equal(incomplete.permittedQuantity, null);
});

test("P0: stale preview key and account switch invalidate previous preview results", () => {
  const result = { status: "OK", allowedQuantity: 2 };

  const staleKey = resolveAuthoritativeCalculatorState({
    result,
    preview: { key: "old-key", status: "ready", evaluation: { verdict: "ACCEPT" } },
    previewKey: "new-key",
    accountId: "acc-1",
    activeAccountId: "acc-1",
  });
  assert.equal(staleKey.status, "PENDING");
  assert.equal(staleKey.canDisplayPermitted, false);
  assert.equal(staleKey.permittedQuantity, null);

  const switchedAccount = resolveAuthoritativeCalculatorState({
    result,
    preview: { key: "k1", status: "ready", evaluation: { verdict: "ACCEPT" } },
    previewKey: "k1",
    accountId: "acc-1",
    activeAccountId: "acc-2",
  });
  assert.equal(switchedAccount.status, "STALE");
  assert.equal(switchedAccount.canDisplayPermitted, false);
  assert.equal(switchedAccount.permittedQuantity, null);
});

test("P0: BLOCK and UNVERIFIED verdicts fail closed with 0 permitted quantity; ACCEPT and WARN permit", () => {
  const result = { status: "OK", allowedQuantity: 3 };

  for (const [verdict, expectedStatus] of [["BLOCK", "BLOCKED"], ["UNVERIFIED", "UNVERIFIED"]]) {
    const gated = resolveAuthoritativeCalculatorState({
      result,
      preview: { key: "k1", status: "ready", evaluation: { verdict } },
      previewKey: "k1",
      accountId: "acc-1",
      activeAccountId: "acc-1",
    });
    assert.equal(gated.status, expectedStatus);
    assert.equal(gated.canDisplayPermitted, false);
    assert.equal(gated.permittedQuantity, 0);
  }

  for (const verdict of ["ACCEPT", "WARN"]) {
    const permitted = resolveAuthoritativeCalculatorState({
      result,
      preview: { key: "k1", status: "ready", evaluation: { verdict } },
      previewKey: "k1",
      accountId: "acc-1",
      activeAccountId: "acc-1",
    });
    assert.equal(permitted.status, verdict);
    assert.equal(permitted.canDisplayPermitted, true);
    assert.equal(permitted.permittedQuantity, 3);
  }
});

test("P0: recovery-mode server cap reduces permitted quantity without double-counting", () => {
  const caps = extractGovernanceRiskCaps({
    verdict: "BLOCK",
    triggeredRules: [
      {
        ruleId: "rec-1",
        ruleName: "Recovery mode reduced risk",
        metric: "risk_per_trade",
        threshold: 0.5,
      },
    ],
  });
  assert.equal(caps.length, 1);
  assert.equal(caps[0].percent, 0.5);

  const sized = calculateTrade({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19995, // $100 per contract
    takeProfit: 20015,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
    governanceRiskCaps: caps,
  });
  // Budget capped at 0.5% = $50 -> cannot afford 1 NQ ($100 risk)
  assert.equal(sized.allowedQuantity, 0);
  assert.ok(sized.issues.some((i) => i.code === "NO_TRADABLE_QUANTITY"));
});

// ---------------------------------------------------------------------------
// P0: Spread and slippage adverse execution modelling
// ---------------------------------------------------------------------------

test("P0: spread and slippage materially reduce permitted size for long/short across asset classes without double-counting", () => {
  // Forex EURUSD long: 10 pip stop ($100/lot) vs +2 pip spread + 1 pip slippage ($130/lot)
  const fxNoCost = calculateTrade({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1000,
    stopLoss: 1.0990,
    takeProfit: 1.1030,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
  });
  const fxWithCost = calculateTrade({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1000,
    stopLoss: 1.0990,
    takeProfit: 1.1030,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
    spread: 0.0002,
    slippage: 0.0001,
  });
  assert.equal(fxNoCost.status, "OK");
  assert.equal(fxWithCost.status, "OK");
  assert.ok(fxWithCost.allowedQuantity < fxNoCost.allowedQuantity);
  assert.ok(fxWithCost.actualRisk <= 100);
  // No double counting: netReward = grossReward - estimatedFees
  assert.equal(
    Number((fxWithCost.grossReward - fxWithCost.estimatedFees).toFixed(2)),
    fxWithCost.netReward,
  );
  // Break-even shifts above entry for long
  assert.ok(fxWithCost.breakEven.value > 1.1000);

  // Short stock AAPL with spread + slippage: break-even shifts below entry
  const stockShort = calculateTrade({
    symbol: "AAPL",
    side: "short",
    entryPrice: 200,
    stopLoss: 202,
    takeProfit: 194,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
    spread: 0.2,
    slippage: 0.3,
  });
  assert.equal(stockShort.status, "OK");
  // Per-share risk = $2.00 + $0.20 + $0.30 = $2.50 -> 40 shares ($100 risk) instead of 50 shares
  assert.equal(stockShort.allowedQuantity, 40);
  assert.equal(stockShort.actualRisk, 100);
  assert.ok(stockShort.breakEven.value < 200);

  // Forex account-base USDJPY long: spread/slippage valued at stop price (149.00), not entry (150.00)
  const usdjpy = calculateTrade({
    symbol: "USDJPY",
    side: "long",
    entryPrice: 150.00,
    stopLoss: 149.00,
    takeProfit: 153.00,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
    spread: 0.05,
    slippage: 0.05,
  });
  assert.equal(usdjpy.status, "OK");
  assert.ok(usdjpy.actualRisk <= 100);
  assert.equal(usdjpy.costs.adverseExecution.appliedToStopRisk, true);
});

// ---------------------------------------------------------------------------
// P1: Quantity precision & specification quality states
// ---------------------------------------------------------------------------

test("P1: specification quality distinguishes VERIFIED futures, UNKNOWN 8dp fallback, and UNSUPPORTED", () => {
  const futures = calculateTrade({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19995,
    takeProfit: 20015,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
  });
  assert.equal(futures.specQuality, SPEC_QUALITY.VERIFIED);
  assert.equal(futures.quantityPolicy.brokerCompatible, true);
  assert.equal(futures.values.quantities, "engine");

  const forexFallback = calculateTrade({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.1000,
    stopLoss: 1.0990,
    takeProfit: 1.1030,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
  });
  assert.equal(forexFallback.specQuality, SPEC_QUALITY.UNKNOWN);
  assert.equal(forexFallback.quantityPolicy.brokerCompatible, false);
  assert.equal(forexFallback.values.quantities, "estimated");

  const unsupported = calculateTrade({
    symbol: "NOT_A_REAL_TICKER_123",
    side: "long",
    entryPrice: 100,
    stopLoss: 99,
    takeProfit: 103,
    account: baseAccount,
    rules: baseRules,
    openExposure: zeroExposure,
    riskMode: "percent",
    riskPercent: 1,
  });
  assert.equal(unsupported.status, "UNSUPPORTED_INSTRUMENT");
  assert.equal(unsupported.specQuality, SPEC_QUALITY.UNSUPPORTED);
});

// ---------------------------------------------------------------------------
// P1: Exposure transparency
// ---------------------------------------------------------------------------

test("P1: exposure cap explicitly documents recorded open trades only and excluded sources", () => {
  const res = calculateTrade({
    symbol: "NQ",
    side: "long",
    entryPrice: 20000,
    stopLoss: 19998,
    takeProfit: 20010,
    account: baseAccount,
    rules: baseRules,
    openExposure: { totalRiskAmount: 150, unverifiedCount: 0, tradesCount: 2 },
    riskMode: "percent",
    riskPercent: 1,
  });
  assert.equal(res.status, "OK");
  const openCap = res.riskBudget.caps.find((c) => c.key === "open_exposure");
  assert.ok(openCap);
  assert.match(openCap.label, /recorded open trades only/i);
  assert.deepEqual(res.exposureTransparency.includes, ["recorded_open_trades"]);
  assert.ok(res.exposureTransparency.excludes.includes("pending_orders"));
});
