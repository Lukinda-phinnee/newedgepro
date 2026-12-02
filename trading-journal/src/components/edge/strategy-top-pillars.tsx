"use client";

import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Gauge,
  HelpCircle,
  Percent,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Target,
  TrendingUp,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Strategy, StrategyStatus } from "@/types/strategy";
import { cn } from "@/lib/utils";

interface StrategyTopPillarsProps {
  strategy: Strategy;
  onStatusChange?: (newStatus: StrategyStatus) => void;
}

export function StrategyTopPillars({
  strategy,
  onStatusChange,
}: StrategyTopPillarsProps) {
  const getStatusColor = (status: StrategyStatus) => {
    switch (status) {
      case "ACTIVE":
        return {
          badge: "bg-success/15 text-success dark:text-success border-success/30",
          dot: "bg-success shadow-success/50",
          label: "Active Edge",
        };
      case "CALIBRATING":
        return {
          badge: "bg-warning/15 text-warning dark:text-warning border-warning/30",
          dot: "bg-warning shadow-warning/50",
          label: "In Calibration",
        };
      case "PROBATION":
        return {
          badge: "bg-destructive/15 text-destructive dark:text-destructive border-destructive/30",
          dot: "bg-destructive shadow-destructive/50",
          label: "On Probation",
        };
      case "ARCHIVED":
        return {
          badge: "bg-muted text-muted-foreground border-border",
          dot: "bg-muted-foreground/50",
          label: "Archived",
        };
    }
  };

  const statusStyle = getStatusColor(strategy.status);

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 w-full">
      {/* ─── Pillar 1: Edge State ─── */}
      <motion.div
        layout
        className="group relative overflow-hidden rounded-xl border border-border bg-card p-4 sm:p-5 shadow-sm transition-colors hover:border-primary/30"
      >
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Activity size={15} />
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Edge State
            </span>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border",
              statusStyle.badge
            )}
          >
            <span
              className={cn(
              "size-1.5 rounded-full shadow-sm",
                statusStyle.dot
              )}
            />
            {statusStyle.label}
          </span>
        </div>

        <div className="mt-3.5 space-y-3">
          {/* Main Stat & Health Score */}
          <div className="flex items-baseline justify-between">
            <div>
              <span className="text-xs text-muted-foreground block">
                Expectancy (EV)
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-2xl font-bold tracking-tight text-foreground font-mono">
                  {strategy.expectancyR >= 0 ? `+${strategy.expectancyR}` : strategy.expectancyR}
                  <span className="text-primary dark:text-primary text-lg">R</span>
                </span>
                <span className="text-xs text-muted-foreground">/ trade</span>
              </div>
            </div>

            <div className="text-right">
              <span className="text-xs text-muted-foreground block">
                Health Score
              </span>
              <div className="inline-flex items-center gap-1.5 mt-0.5">
                <div className="flex items-center justify-center size-7 rounded-full bg-success/10 text-success dark:text-success font-mono text-xs font-bold border border-success/20">
                  {strategy.edgeScore}
                </div>
                <span className="text-xs text-muted-foreground">/100</span>
              </div>
            </div>
          </div>

          {/* Secondary Stats Grid */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/40 text-center">
            <div className="rounded-xl bg-muted/20 p-2">
              <span className="text-xs text-muted-foreground block">Win Target</span>
              <span className="text-xs font-semibold text-foreground font-mono">
                {strategy.winRateTarget}%
              </span>
            </div>
            <div className="rounded-xl bg-muted/20 p-2">
              <span className="text-xs text-muted-foreground block">Profit Factor</span>
              <span className="text-xs font-semibold text-foreground font-mono">
                {strategy.profitFactor.toFixed(2)}
              </span>
            </div>
            <div className="rounded-xl bg-muted/20 p-2">
              <span className="text-xs text-muted-foreground block">Sample Size</span>
              <span className="text-xs font-semibold text-foreground font-mono">
                {strategy.sampleSize} <span className="text-xs text-muted-foreground font-normal">trades</span>
              </span>
            </div>
          </div>

          {strategy.edgeStateNotes && (
            <p className="text-xs text-muted-foreground/90 line-clamp-2 leading-relaxed italic bg-muted/20 p-2 rounded-lg border border-border/30">
              &ldquo;{strategy.edgeStateNotes}&rdquo;
            </p>
          )}
        </div>
      </motion.div>

      {/* ─── Pillar 2: Risk Control ─── */}
      <motion.div
        layout
        className="group relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-primary/30 sm:p-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
              <ShieldAlert size={15} />
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Risk Control
            </span>
          </div>

          <span className="text-xs font-mono font-medium text-muted-foreground bg-muted/30 px-2 py-0.5 rounded border border-border/40">
            Hard Guardrails
          </span>
        </div>

        <div className="mt-3.5 space-y-3">
          {/* Key Risk Parameters */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-muted/20 p-2.5 border border-border/30">
              <span className="text-xs text-muted-foreground block">Max Risk / Trade</span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-lg font-bold font-mono text-destructive dark:text-destructive">
                  {strategy.maxRiskPercent}%
                </span>
                <span className="text-xs text-muted-foreground">equity</span>
              </div>
            </div>

            <div className="rounded-xl bg-muted/20 p-2.5 border border-border/30">
              <span className="text-xs text-muted-foreground block">Min Target R:R</span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-lg font-bold font-mono text-success dark:text-success">
                  1:{strategy.minRrRatio.toFixed(1)}
                </span>
                <span className="text-xs text-muted-foreground">min</span>
              </div>
            </div>
          </div>

          {/* Invalidation Rule */}
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
              <Target size={11} className="text-warning" />
              Structural Invalidation
            </span>
            <p className="text-xs text-foreground/90 leading-snug line-clamp-2 bg-muted/20 p-2 rounded-lg border border-border/30">
              {strategy.invalidationRule || "Hard invalidation on 5m candle close beyond the signal extreme."}
            </p>
          </div>

          {/* Kill Switch Rule */}
          <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
            <Zap size={13} className="text-destructive shrink-0" />
            <span className="truncate">
              {strategy.killSwitchRule || "2 consecutive stops pauses setup"}
            </span>
          </div>
        </div>
      </motion.div>

      {/* ─── Pillar 3: Trading Window ─── */}
      <motion.div
        layout
        className="group relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-primary/30 sm:p-5"
      >
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Clock size={15} />
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Trading Window
            </span>
          </div>

          <span className="text-xs font-mono text-primary dark:text-primary bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
            {strategy.timeZone || "EST"}
          </span>
        </div>

        <div className="mt-3.5 space-y-3">
          {/* Active Sessions */}
          <div>
            <span className="text-xs text-muted-foreground block mb-1">
              Active Execution Sessions
            </span>
            <div className="flex flex-wrap gap-1.5">
              {strategy.tradingSessions.map((session) => (
                <Badge
                  key={session}
                  variant="secondary"
                  className="bg-primary/10 text-primary dark:text-primary border-primary/20 text-xs font-medium px-2 py-0.5"
                >
                  {session}
                </Badge>
              ))}
            </div>
          </div>

          {/* Kill Zone Hours */}
          <div className="rounded-xl bg-muted/20 p-2.5 border border-border/30 flex items-center justify-between">
            <div>
              <span className="text-xs text-muted-foreground block">
                Peak Kill Zone
              </span>
              <span className="text-sm font-semibold text-foreground font-mono">
                {strategy.killZoneStart} &ndash; {strategy.killZoneEnd}
              </span>
            </div>
            <div className="text-right">
              <span className="text-xs text-muted-foreground block">Prime Days</span>
              <span className="text-xs font-medium text-foreground">
                {strategy.daysOfWeek.slice(0, 3).map(d => d.slice(0, 3)).join(", ")}
              </span>
            </div>
          </div>

          {strategy.newsBlackoutRule && (
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                <AlertTriangle size={11} className="text-warning dark:text-warning" />
                News Blackout Policy
              </span>
              <p className="text-xs text-muted-foreground leading-snug line-clamp-1">
                {strategy.newsBlackoutRule}
              </p>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
