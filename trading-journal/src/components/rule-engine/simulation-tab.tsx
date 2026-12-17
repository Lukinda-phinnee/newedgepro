"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  RuleEvaluationResult,
  TradeIntent,
  TriggeredRule,
} from "@/types/rules";
import type { TradingAccount } from "@/types/account";
import { cn } from "@/lib/utils";

interface SimulationTabProps {
  accounts: TradingAccount[];
  selectedAccountId: string | null;
}

interface TestPreset {
  name: string;
  badge: string;
  badgeColor: string;
  intent: TradeIntent;
}

const PRESETS: TestPreset[] = [
  {
    name: "Valid Playbook Trade",
    badge: "Pass Intent",
    badgeColor: "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    intent: {
      symbol: "EURUSD",
      side: "long",
      entryPrice: 1.085,
      stopLoss: 1.0825,
      takeProfit: 1.091,
      quantity: 1.0,
      lotSize: 1.0,
      marketSession: "London",
      accountBalance: 50000,
      dayOfWeek: "Tuesday",
    },
  },
  {
    name: "Excessive Risk (> 2%)",
    badge: "Risk Breach",
    badgeColor: "text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/20",
    intent: {
      symbol: "EURUSD",
      side: "long",
      entryPrice: 1.085,
      stopLoss: 1.07,
      takeProfit: 1.095,
      quantity: 4.5,
      lotSize: 4.5,
      marketSession: "New York",
      accountBalance: 50000,
      dayOfWeek: "Wednesday",
    },
  },
  {
    name: "Prohibited Symbol (DOGE)",
    badge: "Eligibility",
    badgeColor: "text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/20",
    intent: {
      symbol: "DOGEUSD",
      side: "long",
      entryPrice: 0.185,
      stopLoss: 0.175,
      takeProfit: 0.22,
      quantity: 5000,
      lotSize: 1.0,
      marketSession: "New York",
      accountBalance: 50000,
      dayOfWeek: "Wednesday",
    },
  },
  {
    name: "Missing Stop Loss",
    badge: "Checklist Breach",
    badgeColor: "text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/20",
    intent: {
      symbol: "GBPUSD",
      side: "short",
      entryPrice: 1.295,
      stopLoss: null,
      takeProfit: 1.285,
      quantity: 1.0,
      lotSize: 1.0,
      marketSession: "London",
      accountBalance: 50000,
      dayOfWeek: "Thursday",
    },
  },
  {
    name: "Sub-par Risk:Reward (< 1.5)",
    badge: "R:R Rejection",
    badgeColor: "text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/20",
    intent: {
      symbol: "NQ",
      side: "long",
      entryPrice: 20500,
      stopLoss: 20450,
      takeProfit: 20540,
      quantity: 1.0,
      lotSize: 1.0,
      marketSession: "New York",
      accountBalance: 50000,
      dayOfWeek: "Monday",
    },
  },
];

export function SimulationTab({ accounts, selectedAccountId }: SimulationTabProps) {
  const { showFeedback } = useOperationFeedback();
  const [intent, setIntent] = useState<TradeIntent>({
    symbol: "EURUSD",
    side: "long",
    entryPrice: 1.085,
    stopLoss: 1.0825,
    takeProfit: 1.091,
    quantity: 1.0,
    lotSize: 1.0,
    marketSession: "London",
    accountBalance: 50000,
    dayOfWeek: "Tuesday",
  });

  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<RuleEvaluationResult | null>(null);

  // Calculations
  const calculations = useMemo(() => {
    // Direction-aware: a stop on the wrong side of entry has no risk distance and
    // therefore no R:R. Never use Math.abs to hide an invalid stop or target.
    const stop = intent.stopLoss ?? null;
    const target = intent.takeProfit ?? null;
    const slValid =
      intent.entryPrice > 0 &&
      stop !== null &&
      stop > 0 &&
      (intent.side === "long" ? stop < intent.entryPrice : stop > intent.entryPrice);
    const tpValid =
      intent.entryPrice > 0 &&
      target !== null &&
      target > 0 &&
      (intent.side === "long" ? target > intent.entryPrice : target < intent.entryPrice);
    const slDist = slValid && stop !== null ? Math.abs(intent.entryPrice - stop) : 0;
    const tpDist = tpValid && target !== null ? Math.abs(target - intent.entryPrice) : 0;
    const rr = slValid && tpValid ? Number((tpDist / slDist).toFixed(2)) : null;
    return {
      slDist,
      tpDist,
      rr,
    };
  }, [intent]);

  const handleApplyPreset = (preset: TestPreset) => {
    setIntent(preset.intent);
    setResult(null);
  };

  const handleRunSimulation = async () => {
    setIsRunning(true);
    try {
      const res = await fetch("/api/rules/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: selectedAccountId || null,
          tradeIntent: intent,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to evaluate intent");
      }

      const evalResult: RuleEvaluationResult = await res.json();
      setResult(evalResult);
      showFeedback({ kind: "success", title: "Simulation complete", description: "The trade intent was evaluated against the selected rules." });
    } catch (err: unknown) {
      showFeedback({ kind: "failure", title: "Simulation failed", description: err instanceof Error ? err.message : "Simulation failed" });
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Preset Buttons */}
      <div className="space-y-2">
        <span className="text-[13px] font-semibold  text-muted-foreground">
          Quick Test Presets
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              type="button"
              onClick={() => handleApplyPreset(p)}
              className="flex flex-col rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-ring/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className={cn("text-[12px] font-semibold px-1.5 py-0.5 rounded border self-start", p.badgeColor)}>
                {p.badge}
              </span>
              <span className="text-[13px] font-semibold text-foreground mt-2">{p.name}</span>
              <span className="text-[12px] text-muted-foreground font-mono mt-0.5">
                {p.intent.symbol} • {p.intent.side.toUpperCase()}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Grid: Parameters on Left, Live Simulation Verdict on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Trade Parameters (5 cols) */}
        <div className="apple-ui lg:col-span-5 space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between pb-3 border-b border-border/60">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Play size={14} />
              </span>
              <h3 className="text-[13px] font-semibold  text-foreground">
                Hypothetical Order Intent
              </h3>
            </div>
            <span className="text-[12px] font-mono text-muted-foreground">
              Pre-trade Gate
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[13px] font-medium text-foreground">Symbol / Ticker</Label>
              <Input
                value={intent.symbol}
                onChange={(e) => setIntent({ ...intent, symbol: e.target.value.toUpperCase() })}
                placeholder="EURUSD"
                className="mt-1 h-9 text-[13px] bg-background/50 border-border/70 uppercase font-mono"
              />
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Order Direction</Label>
              <div className="mt-1 grid grid-cols-2 gap-1 p-0.5 rounded-lg border border-border/70 bg-background/50">
                <button
                  type="button"
                  aria-pressed={intent.side === "long"}
                  onClick={() => setIntent({ ...intent, side: "long" })}
                  className={cn(
                    "h-8 rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    intent.side === "long" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  LONG
                </button>
                <button
                  type="button"
                  aria-pressed={intent.side === "short"}
                  onClick={() => setIntent({ ...intent, side: "short" })}
                  className={cn(
                    "h-8 rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    intent.side === "short" ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 font-semibold" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  SHORT
                </button>
              </div>
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Entry Price</Label>
              <Input
                type="number"
                step="any"
                value={intent.entryPrice || ""}
                onChange={(e) => setIntent({ ...intent, entryPrice: Number(e.target.value) })}
                className="mt-1 h-9 text-[13px] bg-background/50 border-border/70 font-mono"
              />
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Position Size (Lots)</Label>
              <Input
                type="number"
                step="0.01"
                value={intent.quantity || ""}
                onChange={(e) =>
                  setIntent({
                    ...intent,
                    quantity: Number(e.target.value),
                    lotSize: Number(e.target.value),
                  })
                }
                className="mt-1 h-9 text-[13px] bg-background/50 border-border/70 font-mono"
              />
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Stop Loss</Label>
              <Input
                type="number"
                step="any"
                value={intent.stopLoss ?? ""}
                onChange={(e) =>
                  setIntent({
                    ...intent,
                    stopLoss: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Optional"
                className="mt-1 h-9 text-[13px] bg-background/50 border-border/70 font-mono"
              />
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Take Profit</Label>
              <Input
                type="number"
                step="any"
                value={intent.takeProfit ?? ""}
                onChange={(e) =>
                  setIntent({
                    ...intent,
                    takeProfit: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Optional"
                className="mt-1 h-9 text-[13px] bg-background/50 border-border/70 font-mono"
              />
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Market Session</Label>
              <select
                value={intent.marketSession || "London"}
                onChange={(e) => setIntent({ ...intent, marketSession: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-border/70 bg-background/50 px-2.5 text-[13px] text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="London" className="bg-popover text-popover-foreground">London</option>
                <option value="New York" className="bg-popover text-popover-foreground">New York</option>
                <option value="Asian" className="bg-popover text-popover-foreground">Asian</option>
              </select>
            </div>

            <div>
              <Label className="text-[13px] font-medium text-foreground">Day of Week</Label>
              <select
                value={intent.dayOfWeek || "Tuesday"}
                onChange={(e) => setIntent({ ...intent, dayOfWeek: e.target.value })}
                className="mt-1 w-full h-9 rounded-lg border border-border/70 bg-background/50 px-2.5 text-[13px] text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d) => (
                  <option key={d} value={d} className="bg-popover text-popover-foreground">{d}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Metrics preview */}
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60 text-[13px]">
            <div className="rounded-lg border border-border bg-muted/30 p-2.5">
              <span className="text-[12px] text-muted-foreground block">Projected R:R</span>
              <span className={cn("text-base font-semibold font-mono mt-0.5 block", calculations.rr !== null && calculations.rr >= 1.5 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                {calculations.rr !== null ? `1 : ${calculations.rr}` : "N/A (invalid stop/target)"}
              </span>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-2.5">
              <span className="text-[12px] text-muted-foreground block">Stop Distance</span>
              <span className="text-base font-semibold font-mono text-foreground mt-0.5 block">
                {calculations.slDist > 0 ? calculations.slDist.toFixed(4) : "None"}
              </span>
            </div>
          </div>

          <Button
            type="button"
            onClick={handleRunSimulation}
            disabled={isRunning}
            className="w-full h-10 text-[13px] font-semibold  bg-primary hover:bg-primary/90 text-primary-foreground shadow-none press-scale-sm"
          >
            {isRunning ? "Simulating Constraints..." : "Run Simulation Check"}
          </Button>

        </div>

        {/* Right: Simulation Verdict & Triggered Breakdown (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <AnimatePresence mode="wait">
            {result ? (
              <motion.div
                key={`result-${result.verdict}`}
                initial={{ opacity: 0, scale: 0.98, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.98, y: -8 }}
                transition={{ type: "spring", damping: 25, stiffness: 280 }}
                className="space-y-4"
              >
                {/* Verdict Banner */}
              <div
                className={cn(
                  "relative overflow-hidden rounded-xl border p-5 text-center transition-colors",
                  result.verdict === "ACCEPT"
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : result.verdict === "WARN"
                      ? "border-amber-500/30 bg-amber-500/5"
                      : "border-destructive/30 bg-destructive/5",
                )}
              >
                <div className="flex flex-col items-center justify-center">
                  <span
                    className={cn(
                      "flex size-12 items-center justify-center rounded-xl mb-3",
                      result.verdict === "ACCEPT"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : result.verdict === "WARN"
                          ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                          : "bg-destructive/10 text-destructive",
                    )}
                  >
                    {result.verdict === "ACCEPT" && <ShieldCheck size={32} />}
                    {result.verdict === "WARN" && <AlertTriangle size={32} />}
                    {result.verdict === "BLOCK" && <AlertOctagon size={32} />}
                  </span>

                  <span className="text-[13px] font-medium text-muted-foreground">
                    Pre-trade Evaluation Verdict
                  </span>
                  <h3
                    className={cn(
                      "text-3xl sm:text-4xl font-semibold tracking-tight mt-1",
                      result.verdict === "ACCEPT"
                        ? "text-emerald-700 dark:text-emerald-400"
                        : result.verdict === "WARN"
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-rose-700 dark:text-rose-400",
                    )}
                  >
                    {result.verdict === "ACCEPT" && "Trade accepted"}
                    {result.verdict === "WARN" && "Warning: proceed with caution"}
                    {result.verdict === "BLOCK" && "Trade blocked"}
                  </h3>

                  <p className="mt-2 text-[13px] text-muted-foreground/90 max-w-md">
                    {result.verdict === "ACCEPT" &&
                      "Order parameters satisfy all active discipline rules, risk limits, and eligibility constraints."}
                    {result.verdict === "WARN" &&
                      "Execution is permitted, but trade triggered cautionary guardrails. Review notices below."}
                    {result.verdict === "BLOCK" &&
                      "Execution halted by rule engine. Submitting this order violates your active trading plan."}
                  </p>
                </div>
              </div>

              {/* Triggered Rules List */}
              {result.triggeredRules.length > 0 && (
                <div className="rounded-xl border border-rose-500/25 bg-card/60 p-5 space-y-3 shadow-sm">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 items-center justify-center rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-400">
                      <AlertOctagon size={14} />
                    </span>
                    <h4 className="text-[13px] font-semibold  text-rose-700 dark:text-rose-400">
                      Triggered Rules & Breaches ({result.triggeredRules.length})
                    </h4>
                  </div>

                  <div className="space-y-2.5">
                    {result.triggeredRules.map((trig, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-semibold text-foreground">
                            {trig.ruleName}
                          </span>
                          <span className="text-[12px] font-mono px-2 py-0.5 rounded font-semibold uppercase bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                            {trig.consequence}
                          </span>
                        </div>
                        <p className="text-[13px] text-rose-700 dark:text-rose-300/90">{trig.message}</p>
                        <div className="flex items-center gap-3 text-[12px] font-mono text-muted-foreground pt-1 border-t border-border/40">
                          <span>Metric: <strong className="text-primary">{trig.metric}</strong></span>
                          <span>Actual: <strong className="text-rose-700 dark:text-rose-400">{String(trig.actualValue ?? "N/A")}</strong></span>
                          <span>Threshold: <strong className="text-foreground">{JSON.stringify(trig.threshold)}</strong></span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Passed Rules Checklist */}
              {result.passedRules.length > 0 && (
                <div className="rounded-xl border border-border/80 bg-card/60 p-5 space-y-3 shadow-sm">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 size={14} />
                    </span>
                    <h4 className="text-[13px] font-semibold  text-emerald-700 dark:text-emerald-400">
                      Passed Guardrails ({result.passedRules.length})
                    </h4>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[13px]">
                    {result.passedRules.map((pr) => (
                      <div
                        key={pr.ruleId}
                        className="flex items-center gap-2 p-2 rounded-lg bg-secondary/50 border border-border/50 text-muted-foreground"
                      >
                        <CheckCircle2 size={13} className="text-emerald-700 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{pr.ruleName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            /* Empty state prompt */
            <motion.div
              key="empty-state"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="rounded-xl border border-dashed border-border/80 bg-card/30 p-12 text-center flex flex-col items-center justify-center min-h-[380px]"
            >
              <span className="flex size-14 items-center justify-center rounded-xl bg-primary/10 text-primary mb-4">
                <Shield size={28} />
              </span>
              <h3 className="text-base font-semibold text-foreground">Simulator Ready</h3>
              <p className="text-[13px] text-muted-foreground max-w-sm mt-1 leading-relaxed">
                Configure hypothetical order parameters or click one of the quick test presets above, then click <strong>Run Simulation Check</strong> to test your guardrails.
              </p>
              <div className="mt-5 flex gap-2">
                <Button
                  size="sm"
                  onClick={() => handleApplyPreset(PRESETS[0])}
                  className="text-[13px] bg-primary hover:bg-primary/90 text-primary-foreground press-scale-sm"
                >
                  Load Valid Setup
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleApplyPreset(PRESETS[1])}
                  className="text-[13px] border-border/70 press-scale-sm"
                >
                  Test Risk Breach
                </Button>
              </div>
            </motion.div>
          )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
