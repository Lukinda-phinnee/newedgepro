"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Calendar,
  CheckCircle2,
  Clock,
  GitBranch,
  GitCommit,
  History,
  Layers,
  LineChart,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RefinementLogItem, Strategy } from "@/types/strategy";
import { cn } from "@/lib/utils";

interface StrategyRefinementTabProps {
  strategy: Strategy;
  onUpdateStrategy: (updated: Partial<Strategy>) => void;
}

export function StrategyRefinementTab({
  strategy,
  onUpdateStrategy,
}: StrategyRefinementTabProps) {
  const [showAddIteration, setShowAddIteration] = useState(false);
  const [versionInput, setVersionInput] = useState("");
  const [summaryInput, setSummaryInput] = useState("");
  const [hypothesisInput, setHypothesisInput] = useState("");
  const [sampleInput, setSampleInput] = useState<number>(20);

  const refinements = strategy.refinements || [];

  const handleAddIteration = () => {
    if (!summaryInput.trim() || !hypothesisInput.trim()) return;

    const newRefinement: RefinementLogItem = {
      id: "ref_" + Date.now(),
      version: versionInput.trim() || `v${(parseFloat(strategy.version.replace("v", "")) + 0.1).toFixed(1)}`,
      date: new Date().toISOString().split("T")[0],
      changeSummary: summaryInput.trim(),
      hypothesis: hypothesisInput.trim(),
      tradesSampled: sampleInput || 20,
      status: "TESTING",
    };

    onUpdateStrategy({
      version: newRefinement.version,
      refinements: [newRefinement, ...refinements],
    });

    setVersionInput("");
    setSummaryInput("");
    setHypothesisInput("");
    setShowAddIteration(false);
  };

  return (
    <div className="space-y-6">
      {/* ─── 1. Edge Drift Diagnostic & Health Calibration ─── */}
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <LineChart size={15} />
            </span>
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-foreground">
                Edge Drift & Calibration Monitor
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Detect statistical degradation before drawdown damages account capital.
              </p>
            </div>
          </div>

          <span className="text-xs font-mono font-medium px-2.5 py-1 rounded-full bg-success/10 text-success border border-success/20">
            Stable Expectancy (+0.18R vs baseline)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-4">
          <div className="p-3.5 rounded-xl bg-muted/20 border border-border/40 space-y-1">
            <span className="text-xs text-muted-foreground uppercase font-mono">
              Theoretical vs Realized Win Rate
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-foreground">
                {strategy.winRateTarget}%
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                / 62.5% real
              </span>
            </div>
            <p className="text-xs text-success">
              Within expected variance (&plusmn;3.5%)
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-muted/20 border border-border/40 space-y-1">
            <span className="text-xs text-muted-foreground uppercase font-mono">
              Expectancy Drift
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-success">
                +{strategy.expectancyR}R
              </span>
              <span className="text-xs text-muted-foreground font-mono">
                vs +0.70R baseline
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Sample of {strategy.sampleSize} trades
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-muted/20 border border-border/40 space-y-1">
            <span className="text-xs text-muted-foreground uppercase font-mono">
              Execution Slippage Decay
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold font-mono text-warning">
                -0.08R
              </span>
              <span className="text-xs text-muted-foreground">average</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Mostly on market fills during news
            </p>
          </div>
        </div>
      </div>

      {/* ─── 2. Continuous Strategy Iteration Log (Changelog & Hypotheses) ─── */}
      <div className="rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <GitBranch size={15} />
            </span>
            <div>
              <h3 className="text-sm font-semibold tracking-tight text-foreground">
                Strategy Refinement Journal & Version History
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Audit trail of rules adjusted, hypotheses tested, and observed performance impact.
              </p>
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => setShowAddIteration(true)}
            className="h-8 px-2.5 text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 press-scale"
          >
            <Plus size={13} className="mr-1" />
            Log Refinement
          </Button>
        </div>

        {/* Add Refinement Modal / Inline Form */}
        {showAddIteration && (
          <div className="mt-4 p-4 rounded-xl border border-primary/40 bg-primary/[0.04] space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-primary/20">
              <span className="text-xs font-semibold text-primary">
                New Strategy Refinement Iteration
              </span>
              <button
                type="button"
                onClick={() => setShowAddIteration(false)}
                className="text-muted-foreground hover:text-foreground text-xs"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-muted-foreground block mb-1">
                  New Version Tag
                </label>
                <Input
                  value={versionInput}
                  onChange={(e) => setVersionInput(e.target.value)}
                  placeholder="e.g. v1.3"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs text-muted-foreground block mb-1">
                  Change Summary
                </label>
                <Input
                  value={summaryInput}
                  onChange={(e) => setSummaryInput(e.target.value)}
                  placeholder="e.g. Tightened Asian range filter to maximum 35 pips"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1">
                Quantitative Hypothesis (Why will this improve expectancy?)
              </label>
              <textarea
                value={hypothesisInput}
                onChange={(e) => setHypothesisInput(e.target.value)}
                placeholder="Document your hypothesis before running sample trades..."
                className="w-full text-xs p-2 rounded-lg bg-card border border-border text-foreground resize-none h-16 focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">Test Sample:</span>
                <input
                  type="number"
                  value={sampleInput}
                  onChange={(e) => setSampleInput(Number(e.target.value))}
                  className="h-7 w-16 text-xs bg-card border border-border rounded px-2 font-mono"
                />
                <span className="text-xs text-muted-foreground">trades</span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAddIteration(false)}
                  className="h-7 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddIteration}
                  className="h-7 text-xs bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  Commit Iteration
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Refinement Timeline */}
        <div className="mt-5 space-y-4 relative before:absolute before:left-3 before:top-2 before:bottom-2 before:w-0.5 before:bg-border/60">
          {refinements.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              No strategy refinements logged yet. Document changes as you test hypotheses.
            </p>
          ) : (
            refinements.map((ref) => {
              const statusBadges = {
                IMPLEMENTED: "bg-success/10 text-success border-success/20",
                TESTING: "bg-warning/10 text-warning border-warning/20",
                REVERTED: "bg-destructive/10 text-destructive border-destructive/20",
              };

              return (
                <div key={ref.id} className="relative flex items-start gap-4 pl-8 group">
                  {/* Timeline Node */}
                  <span className="absolute left-1.5 top-1 size-3 rounded-full bg-primary border-2 border-background" />

                  <div className="flex-1 p-3.5 rounded-xl border border-border bg-muted/20 hover:bg-muted/30 transition-colors space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold font-mono text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                          {ref.version}
                        </span>
                        <span className="text-xs font-semibold text-foreground">
                          {ref.changeSummary}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-muted-foreground flex items-center gap-1">
                          <Calendar size={11} />
                          {ref.date}
                        </span>
                        <span
                          className={cn(
                            "text-xs font-mono uppercase px-2 py-0.5 rounded-full border",
                            statusBadges[ref.status]
                          )}
                        >
                          {ref.status}
                        </span>
                      </div>
                    </div>

                    <div className="text-xs space-y-1">
                      <p className="text-muted-foreground leading-relaxed">
                        <strong className="text-foreground/90">Hypothesis:</strong>{" "}
                        {ref.hypothesis}
                      </p>
                      {ref.impactObserved && (
                        <p className="text-success/90 leading-relaxed">
                          <strong className="text-success">Observed Impact:</strong>{" "}
                          {ref.impactObserved}
                        </p>
                      )}
                    </div>

                    {ref.tradesSampled && (
                      <div className="text-xs text-muted-foreground pt-1 border-t border-border/30">
                        Evaluated across <strong>{ref.tradesSampled}</strong> logged executions
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ─── 3. Cognitive Traps & Psychology Traps for this Strategy ─── */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
        <div className="flex items-center gap-2 pb-2.5 border-b border-border">
          <span className="flex size-7 items-center justify-center rounded-lg bg-warning/10 text-warning">
            <Brain size={15} />
          </span>
          <div>
            <h4 className="text-xs font-semibold tracking-tight text-foreground uppercase">
              Psychological Guardrails & Setup-Specific Traps
            </h4>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-muted/20 border border-border/40 space-y-1">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1">
              <AlertTriangle size={13} className="text-warning" />
              Front-Running the Trigger
            </span>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Traders often buy before the displacement candle body actually closes. Always wait for candle close confirmation.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-muted/20 border border-border/40 space-y-1">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1">
              <AlertTriangle size={13} className="text-warning" />
              Revenge Re-Entry on Stop
            </span>
            <p className="text-muted-foreground text-xs leading-relaxed">
              If stopped out once, do not re-enter immediately at market. Require a brand new structural trigger or honor the 2-stop kill switch.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
