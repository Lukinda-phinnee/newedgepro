"use client";

import { useId, useState } from "react";
import {
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Layers,
  Moon,
  Newspaper,
  ShieldAlert,
  Sun,
  Trash2,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SlidingTabIndicator } from "@/components/ui/sliding-tab-indicator";
import type { PropfirmRecord } from "@/types/propfirm-tracker";

interface PropfirmCardProps {
  firm: PropfirmRecord;
  onOpen: (firmId: string) => void;
  onDelete: (firmId: string) => void;
  isDeleting?: boolean;
}

export function PropfirmCard({
  firm,
  onOpen,
  onDelete,
  isDeleting = false,
}: PropfirmCardProps) {
  const [selectedPhaseIndex, setSelectedPhaseIndex] = useState(0);
  const [showAllRules, setShowAllRules] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cardId = useId();

  const phases = firm.phases || [];
  const currentPhase = phases[selectedPhaseIndex] || phases[0];

  // Derive firm monogram for placeholder logo
  const monogram = firm.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

  // Gather secondary conditions for active phase
  const secondaryRules: { label: string; value: string; icon?: React.ReactNode; tone?: "default" | "positive" | "warning" | "neutral" }[] = [];

  if (currentPhase) {
    if (currentPhase.drawdownType && currentPhase.drawdownType !== "not-set") {
      const typeLabel =
        currentPhase.drawdownType === "end-of-day"
          ? "End of Day"
          : currentPhase.drawdownType.charAt(0).toUpperCase() + currentPhase.drawdownType.slice(1);
      secondaryRules.push({
        label: "Drawdown type",
        value: `${typeLabel} trailing`,
        icon: <TrendingUp size={11} />,
        tone: "neutral",
      });
    }

    if (currentPhase.newsTrading && currentPhase.newsTrading !== "not-set") {
      const isAllowed = currentPhase.newsTrading === "allowed";
      const isRestricted = currentPhase.newsTrading === "restricted";
      secondaryRules.push({
        label: "News trading",
        value: isAllowed ? "Allowed" : isRestricted ? "Restricted" : "Prohibited",
        icon: <Newspaper size={11} />,
        tone: isAllowed ? "positive" : isRestricted ? "warning" : "default",
      });
    }

    if (currentPhase.overnightHolding) {
      secondaryRules.push({
        label: "Overnight",
        value: "Allowed",
        icon: <Moon size={11} />,
        tone: "positive",
      });
    }

    if (currentPhase.weekendHolding) {
      secondaryRules.push({
        label: "Weekend",
        value: "Allowed",
        icon: <Sun size={11} />,
        tone: "positive",
      });
    }

    if (currentPhase.minTradingDays) {
      secondaryRules.push({
        label: "Min trading days",
        value: `${currentPhase.minTradingDays} days`,
        icon: <Calendar size={11} />,
        tone: "neutral",
      });
    }

    if (currentPhase.riskPerTrade) {
      secondaryRules.push({
        label: "Risk / trade",
        value: `${currentPhase.riskPerTrade}%`,
        tone: "neutral",
      });
    }

    if (currentPhase.maxOpenRisk) {
      secondaryRules.push({
        label: "Max open risk",
        value: `${currentPhase.maxOpenRisk}%`,
        tone: "neutral",
      });
    }

    if (currentPhase.maxTradesPerDay) {
      secondaryRules.push({
        label: "Trades / day",
        value: currentPhase.maxTradesPerDay,
        icon: <Clock size={11} />,
        tone: "neutral",
      });
    }

    if (currentPhase.consistencyLimit) {
      secondaryRules.push({
        label: "Consistency limit",
        value: `${currentPhase.consistencyLimit}%`,
        tone: "neutral",
      });
    }
  }

  const visibleRules = showAllRules ? secondaryRules : secondaryRules.slice(0, 4);
  const hasMoreRules = secondaryRules.length > 4;

  const tradeCount = firm.trackerData?.trades?.filter((t) => !t.generated).length ?? 0;

  return (
    <article
      aria-labelledby={`firm-title-${cardId}`}
      className="apple-ui group relative flex flex-col justify-between rounded-xl border border-border bg-card p-4 shadow-xs transition-[border-color,box-shadow] duration-200 ease-out hover:border-primary/30 hover:shadow-sm sm:p-5"
    >
      <div className="space-y-4">
        {/* Header: Firm Identity & Actions */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40">
              {firm.logo ? (
                <img
                  src={firm.logo}
                  alt={`${firm.name} logo`}
                  className="size-full object-contain p-1"
                />
              ) : (
                <div className="flex size-full items-center justify-center bg-primary/10 text-xs font-semibold text-primary">
                  {monogram || <Building2 size={18} />}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <h2
                id={`firm-title-${cardId}`}
                className="truncate text-base font-semibold tracking-tight text-foreground"
              >
                {firm.name}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded-full border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                  {firm.evaluation}
                </span>

                {tradeCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-success">
                    <span className="size-1.5 rounded-full bg-success" />
                    {tradeCount} {tradeCount === 1 ? "trade" : "trades"} logged
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Destructive Action with Safe Forgiveness */}
          <div className="relative shrink-0">
            {confirmDelete ? (
              <div className="flex items-center gap-1 rounded-lg border border-destructive/25 bg-destructive/5 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => onDelete(firm.id)}
                  disabled={isDeleting}
                  className="min-h-8 rounded-md px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10"
                >
                  {isDeleting ? "Deleting…" : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-8 rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-label={`Remove ${firm.name}`}
                onClick={() => setConfirmDelete(true)}
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Phase Selector Segmented Control (Apple HIG style) */}
        {phases.length > 1 ? (
          <div
            role="tablist"
            aria-label="Evaluation phases"
            className="relative flex w-full items-center gap-1 rounded-lg border border-border bg-muted p-1"
          >
            {phases.map((phase, index) => {
              const isSelected = index === selectedPhaseIndex;
              return (
                <button
                  key={`${phase.name}-${index}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSelectedPhaseIndex(index)}
                  className={`relative flex min-h-8 flex-1 items-center justify-center rounded-md px-2.5 text-center text-xs transition-colors cursor-pointer ${isSelected
                      ? "text-primary-foreground shadow-xs font-semibold"
                      : "font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground"
                    }`}
                >
                  {isSelected && <SlidingTabIndicator layoutId="propfirm-phase-tabs" />}
                  <span className="relative">{phase.name}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
              <Layers size={13} />
              <span>{currentPhase?.name || "Challenge limits"}</span>
            </span>
          </div>
        )}

        {/* Primary Constraints: 3 Hero Metrics */}
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-muted/30 p-3">
          <div className="min-w-0">
            <span className="block text-xs font-medium text-muted-foreground">
              Target
            </span>
            <p className="mt-0.5 truncate font-semibold text-foreground text-sm tracking-tight sm:text-base tabular-nums">
              {currentPhase?.profitTarget ? `${currentPhase.profitTarget}%` : "—"}
            </p>
          </div>

          <div className="min-w-0 border-x border-border px-2">
            <span className="block text-xs font-medium text-muted-foreground">
              Max DD
            </span>
            <p className="mt-0.5 truncate font-semibold text-foreground text-sm tracking-tight sm:text-base tabular-nums">
              {currentPhase?.maxDrawdown ? `${currentPhase.maxDrawdown}%` : "—"}
            </p>
          </div>

          <div className="min-w-0">
            <span className="block text-xs font-medium text-muted-foreground">
              Daily Limit
            </span>
            <p className="mt-0.5 truncate font-semibold text-foreground text-sm tracking-tight sm:text-base tabular-nums">
              {currentPhase?.dailyLossLimit ? `${currentPhase.dailyLossLimit}%` : "—"}
            </p>
          </div>
        </div>

        {/* Glanceable Rule Badges */}
        {secondaryRules.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {visibleRules.map((rule, idx) => (
                <div
                  key={`${rule.label}-${idx}`}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${rule.tone === "positive"
                      ? "border-success/25 bg-success/10 text-success"
                      : rule.tone === "warning"
                        ? "border-warning/25 bg-warning/10 text-warning"
                        : "border-border bg-muted/40 text-muted-foreground"
                    }`}
                >
                  {rule.icon}
                  <span className="text-muted-foreground">{rule.label}:</span>
                  <span className="font-medium text-foreground">{rule.value}</span>
                </div>
              ))}
            </div>

            {hasMoreRules && (
              <button
                type="button"
                onClick={() => setShowAllRules(!showAllRules)}
                className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary transition-colors hover:text-primary/80 cursor-pointer"
              >
                <span>{showAllRules ? "Show less" : `+${secondaryRules.length - 4} more rules`}</span>
                <ChevronDown
                  size={12}
                  className={`transition-transform duration-200 ${showAllRules ? "rotate-180" : ""}`}
                />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Action Footer */}
      <div className="mt-4 border-t border-border pt-3">
        <Button
          type="button"
          onClick={() => onOpen(firm.id)}
          className="group/btn h-9 w-full justify-between rounded-lg px-3.5 text-sm font-medium shadow-none transition-colors"
        >
          <span>Open tracker</span>
          <ArrowRight
            size={14}
            className="transition-transform duration-200 group-hover/btn:translate-x-0.5 motion-reduce:group-hover/btn:transform-none"
          />
        </Button>
      </div>
    </article>
  );
}

