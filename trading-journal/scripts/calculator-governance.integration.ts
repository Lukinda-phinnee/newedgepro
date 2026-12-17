import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import dns from "node:dns";
import net from "node:net";
import { createRequire } from "node:module";
import { sql } from "../src/lib/db";
import { calculateTrade, extractGovernanceRiskCaps } from "../src/lib/trade-calculator.mjs";
import { resolveAuthoritativeCalculatorState } from "../src/lib/calculator-ui-state.mjs";

dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamily?.(false);

// Allow server-only modules (e.g. src/lib/db/rules.ts) to load in Node test runner.
const require = createRequire(import.meta.url);
const Module = require("node:module") as { _load: (id: string, parent: unknown, isMain: boolean) => unknown };
const origLoad = Module._load;
Module._load = function (id: string, parent: unknown, isMain: boolean) {
  if (id === "server-only") return {};
  return origLoad.call(this, id, parent, isMain);
};

const hasDb = Boolean(process.env.DATABASE_URL);

test(
  "Authoritative RuleService governance integration tests (isolated user & cleanup)",
  { skip: !hasDb },
  async (t) => {
    const { RuleService } = await import("../src/lib/services/rule-service");
    const userId = `test-calc-integ-${crypto.randomUUID()}`;
    const createdAccountIds: string[] = [];

    try {
      // Create primary active account ($10,000, 1% risk per trade)
      const [accA] = await sql`
        INSERT INTO trading_accounts (
          user_id, name, account_type, starting_balance, current_balance,
          currency, status, max_daily_loss_percent, max_drawdown_percent,
          profit_target_percent, risk_per_trade_percent, max_trades_per_day
        ) VALUES (
          ${userId}, 'Integ Account A', 'demo', 10000, 10000,
          'USD', 'active', 5, 10, 10, 1, 5
        )
        RETURNING id, current_balance, starting_balance, currency, status, risk_per_trade_percent, trade_submission_version
      `;
      createdAccountIds.push(accA.id);

      // Create inactive account
      const [accInactive] = await sql`
        INSERT INTO trading_accounts (
          user_id, name, account_type, starting_balance, current_balance,
          currency, status, max_daily_loss_percent, max_drawdown_percent,
          profit_target_percent, risk_per_trade_percent, max_trades_per_day
        ) VALUES (
          ${userId}, 'Integ Inactive', 'demo', 10000, 10000,
          'USD', 'paused', 5, 10, 10, 1, 5
        )
        RETURNING id, status
      `;
      createdAccountIds.push(accInactive.id);

      // Create rule set for accA: risk_per_trade > 1 (BLOCK_TRADE), min_rr < 2 (WARNING), daily_loss >= 3 (BLOCK_TRADE), max_drawdown >= 8 (BLOCK_TRADE), recovery_loss_limit >= 2 (REDUCE_RISK -> 0.5%)
      const [ruleSetA] = await sql`
        INSERT INTO rule_sets (user_id, account_id, name, version, is_active, is_draft, description)
        VALUES (${userId}, ${accA.id}, 'Integ RuleSet A', 1, true, false, 'Integration test rules')
        RETURNING id
      `;

      await sql`
        INSERT INTO rules (
          rule_set_id, rule_name, description, rule_type, rule_category,
          condition, comparison_operator, threshold_value, severity, consequence, is_active, consequence_params
        ) VALUES
        (${ruleSetA.id}, 'Max Risk 1%', 'Max 1% risk per trade', 'RISK', 'Risk', 'risk_per_trade', '>', '1'::jsonb, 'CRITICAL', 'BLOCK_TRADE', true, '{}'::jsonb),
        (${ruleSetA.id}, 'Min RR 2:1', 'Warn below 2R', 'QUALITY', 'Quality', 'min_rr', '<', '2'::jsonb, 'WARNING', 'WARNING', true, '{}'::jsonb),
        (${ruleSetA.id}, 'Daily Loss 3%', 'Max 3% daily loss', 'RISK', 'Risk', 'daily_loss', '>=', '3'::jsonb, 'CRITICAL', 'BLOCK_TRADE', true, '{}'::jsonb),
        (${ruleSetA.id}, 'Max Drawdown 8%', 'Max 8% drawdown', 'RISK', 'Risk', 'drawdown', '>=', '8'::jsonb, 'CRITICAL', 'BLOCK_TRADE', true, '{}'::jsonb),
        (${ruleSetA.id}, 'Recovery Streak 2', 'Reduce risk after 2 losses', 'RECOVERY', 'Recovery', 'consecutive_loss_trigger', '>=', '2'::jsonb, 'HIGH', 'REDUCE_RISK', true, '{"reducedRiskPercent": 0.5}'::jsonb)
      `;

      const rulesForClient = [
        { id: "r1", ruleName: "Max Risk 1%", condition: "risk_per_trade", comparisonOperator: ">", thresholdValue: "1", isActive: true, consequence: "BLOCK_TRADE" },
      ];
      const accountForClient = {
        id: accA.id,
        name: "Integ Account A",
        currency: "USD",
        currentBalance: 10000,
        startingBalance: 10000,
        riskPerTradePercent: 1,
        status: "active",
        metrics: { dailyLossRemaining: 500, drawdownRemaining: 1000 },
      };

      await t.test("1. Normal ACCEPT evaluation matches trade-creation governance", async () => {
        const calc = calculateTrade({
          symbol: "NQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19995, // $100/contract = 1%
          takeProfit: 20015, // 3R >= 2R
          account: accountForClient,
          rules: rulesForClient,
          openExposure: { totalRiskAmount: 0, unverifiedCount: 0, tradesCount: 0 },
          riskMode: "percent",
          riskPercent: 1,
        });
        assert.equal(calc.status, "OK");
        assert.equal(calc.allowedQuantity, 1);

        const intent = {
          symbol: "NQ",
          side: "long" as const,
          entryPrice: 20000,
          stopLoss: 19995,
          takeProfit: 20015,
          quantity: calc.allowedQuantity!,
          lotSize: calc.allowedQuantity!,
          contractSize: calc.instrument!.multiplier,
          accountCurrency: "USD",
          accountBalance: 10000,
          fees: calc.estimatedFees ?? 0,
        };
        const previewEval = await RuleService.evaluateTradeIntent(userId, accA.id, intent);
        const createEval = await RuleService.evaluateTradeIntent(userId, accA.id, intent);
        assert.equal(previewEval.verdict, "ACCEPT");
        assert.equal(createEval.verdict, "ACCEPT");
      });

      await t.test("2. WARN evaluation (below 2R min_rr) permits with warning", async () => {
        const intent = {
          symbol: "NQ",
          side: "long" as const,
          entryPrice: 20000,
          stopLoss: 19995,
          takeProfit: 20005, // 1R < 2R
          quantity: 1,
          lotSize: 1,
          contractSize: 20,
          accountCurrency: "USD",
          accountBalance: 10000,
          fees: 0,
        };
        const evaluation = await RuleService.evaluateTradeIntent(userId, accA.id, intent);
        assert.equal(evaluation.verdict, "WARN");
      });

      await t.test("3. BLOCK evaluation (exceeding 1% risk_per_trade) fails closed", async () => {
        const intent = {
          symbol: "NQ",
          side: "long" as const,
          entryPrice: 20000,
          stopLoss: 19995,
          takeProfit: 20015,
          quantity: 2, // $200 = 2% > 1%
          lotSize: 2,
          contractSize: 20,
          accountCurrency: "USD",
          accountBalance: 10000,
          fees: 0,
        };
        const evaluation = await RuleService.evaluateTradeIntent(userId, accA.id, intent);
        assert.equal(evaluation.verdict, "BLOCK");

        const gated = resolveAuthoritativeCalculatorState({
          result: { status: "OK", allowedQuantity: 2 },
          preview: { key: "k-block", status: "ready", evaluation },
          previewKey: "k-block",
          accountId: accA.id,
          activeAccountId: accA.id,
        });
        assert.equal(gated.canDisplayPermitted, false);
        assert.equal(gated.permittedQuantity, 0);
      });

      await t.test("4. Existing open-trade exposure & unverified open trades", async () => {
        const reduced = calculateTrade({
          symbol: "NQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19995,
          takeProfit: 20015,
          account: accountForClient,
          rules: rulesForClient,
          openExposure: { totalRiskAmount: 950, unverifiedCount: 0, tradesCount: 2 },
          riskMode: "percent",
          riskPercent: 1,
        });
        // Drawdown remaining 1000 - open 950 = 50 < 100 per NQ contract
        assert.equal(reduced.allowedQuantity, 0);
        assert.ok(reduced.issues.some((i) => i.code === "NO_TRADABLE_QUANTITY"));

        const unverified = calculateTrade({
          symbol: "NQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19995,
          takeProfit: 20015,
          account: accountForClient,
          rules: rulesForClient,
          openExposure: { totalRiskAmount: 0, unverifiedCount: 1, tradesCount: 1 },
          riskMode: "percent",
          riskPercent: 1,
        });
        assert.equal(unverified.status, "UNVERIFIED");
        assert.ok(unverified.issues.some((i) => i.code === "OPEN_EXPOSURE_UNVERIFIED"));
      });

      await t.test("5. Inactive account fails closed", async () => {
        const inactive = calculateTrade({
          symbol: "NQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19995,
          takeProfit: 20015,
          account: { ...accountForClient, id: accInactive.id, status: "paused" },
          rules: rulesForClient,
          openExposure: { totalRiskAmount: 0, unverifiedCount: 0, tradesCount: 0 },
          riskMode: "percent",
          riskPercent: 1,
        });
        assert.notEqual(inactive.status, "OK");
        assert.ok(inactive.issues.some((i) => i.code === "ACCOUNT_NOT_ACTIVE"));
      });

      await t.test("6. Recovery-mode risk reduction & daily/overall drawdown limits", async () => {
        // Insert 2 consecutive closed losing trades from yesterday (so recovery triggers without daily_loss yet)
        const yesterday = new Date(Date.now() - 36 * 3600 * 1000).toISOString();
        await sql`
          INSERT INTO trades (user_id, account_id, symbol, side, entry_price, quantity, status, pnl, opened_at, closed_at)
          VALUES
          (${userId}, ${accA.id}, 'NQ', 'long', 20000, 1, 'closed', -50, ${yesterday}, ${yesterday}),
          (${userId}, ${accA.id}, 'NQ', 'long', 20000, 1, 'closed', -50, ${yesterday}, ${yesterday})
        `;

        // 0.75% risk ($75) exceeds 0.5% recovery cap
        const recEval = await RuleService.evaluateTradeIntent(userId, accA.id, {
          symbol: "MNQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19962.5, // 37.5 pts * $2 = $75 (0.75%)
          takeProfit: 20120,
          quantity: 1,
          lotSize: 1,
          contractSize: 2,
          accountCurrency: "USD",
          accountBalance: 10000,
          fees: 0,
        });
        assert.equal(recEval.verdict, "BLOCK");
        const caps = extractGovernanceRiskCaps(recEval);
        assert.ok(caps.some((c) => c.percent === 0.5));

        // Re-size with recovery cap using MNQ ($2/pt, 10pt stop = $20/contract) -> 2 contracts = $40 (0.4% <= 0.5%)
        const resized = calculateTrade({
          symbol: "MNQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19990,
          takeProfit: 20030,
          account: accountForClient,
          rules: rulesForClient,
          openExposure: { totalRiskAmount: 0, unverifiedCount: 0, tradesCount: 0 },
          riskMode: "percent",
          riskPercent: 1,
          governanceRiskCaps: caps,
        });
        assert.equal(resized.status, "OK");
        assert.equal(resized.allowedQuantity, 2);

        const resizedEval = await RuleService.evaluateTradeIntent(userId, accA.id, {
          symbol: "MNQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19990,
          takeProfit: 20030,
          quantity: resized.allowedQuantity!,
          lotSize: resized.allowedQuantity!,
          contractSize: 2,
          accountCurrency: "USD",
          accountBalance: 10000,
          fees: resized.estimatedFees ?? 0,
        });
        assert.equal(resizedEval.verdict, "WARN");

        // Daily drawdown: insert a -$400 closed trade today (4% >= 3% daily_loss rule)
        const nowIso = new Date().toISOString();
        await sql`
          INSERT INTO trades (user_id, account_id, symbol, side, entry_price, quantity, status, pnl, opened_at, closed_at)
          VALUES (${userId}, ${accA.id}, 'NQ', 'long', 20000, 1, 'closed', -400, ${nowIso}, ${nowIso})
        `;
        const dailyEval = await RuleService.evaluateTradeIntent(userId, accA.id, {
          symbol: "MNQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19990,
          takeProfit: 20030,
          quantity: 1,
          lotSize: 1,
          contractSize: 2,
          accountCurrency: "USD",
          accountBalance: 10000,
          fees: 0,
        });
        assert.equal(dailyEval.verdict, "BLOCK");
        assert.ok(dailyEval.triggeredRules.some((r) => r.metric === "daily_loss"));

        // Overall drawdown: drop current_balance to 9000 (10% drawdown >= 8% max_drawdown)
        await sql`UPDATE trading_accounts SET current_balance = 9000 WHERE id = ${accA.id}`;
        const ddEval = await RuleService.evaluateTradeIntent(userId, accA.id, {
          symbol: "MNQ",
          side: "long",
          entryPrice: 20000,
          stopLoss: 19990,
          takeProfit: 20030,
          quantity: 1,
          lotSize: 1,
          contractSize: 2,
          accountCurrency: "USD",
          accountBalance: 9000,
          fees: 0,
        });
        assert.equal(ddEval.verdict, "BLOCK");
        assert.ok(ddEval.triggeredRules.some((r) => r.metric === "drawdown"));
      });

      await t.test("7. Account switching invalidates previous preview", async () => {
        const stale = resolveAuthoritativeCalculatorState({
          result: { status: "OK", allowedQuantity: 1 },
          preview: { key: "kA", status: "ready", evaluation: { verdict: "ACCEPT" } },
          previewKey: "kA",
          accountId: accA.id,
          activeAccountId: accInactive.id,
        });
        assert.equal(stale.status, "STALE");
        assert.equal(stale.canDisplayPermitted, false);
        assert.equal(stale.permittedQuantity, null);
      });
    } finally {
      await sql`DELETE FROM trades WHERE user_id = ${userId}`;
      await sql`DELETE FROM rule_sets WHERE user_id = ${userId}`;
      if (createdAccountIds.length > 0) {
        await sql`DELETE FROM trading_accounts WHERE user_id = ${userId}`;
      }
    }
  },
);
