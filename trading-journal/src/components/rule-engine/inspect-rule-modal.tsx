"use client";

import { AlertTriangle, Edit2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Rule } from "@/types/rules";
import { cn } from "@/lib/utils";

interface InspectRuleModalProps {
  rule: Rule | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (rule: Rule) => void;
  onToggleActive?: (ruleId: string, nextActive: boolean) => void;
}

export function InspectRuleModal({
  rule,
  open,
  onOpenChange,
  onEdit,
  onToggleActive,
}: InspectRuleModalProps) {
  if (!rule) return null;

  const thresholdDisplay = Array.isArray(rule.thresholdValue)
    ? rule.thresholdValue.join(", ")
    : String(rule.thresholdValue);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-h-[90vh] w-full max-w-lg overflow-y-auto p-0 sm:max-w-lg">
        {/* Header - Clean, professional, no badge */}
        <div className="relative border-b border-border/80 bg-card p-5 sm:p-6">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
            className="absolute top-5 right-5 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={18} />
          </button>

          <div className="flex items-center gap-2.5 flex-wrap pr-8">
            <DialogTitle className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
              {rule.ruleName}
            </DialogTitle>
            {onToggleActive ? (
              <div className="flex items-center gap-2 rounded-full border border-border/70 bg-background/60 px-2.5 py-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={rule.isActive}
                  aria-label={rule.isActive ? "Deactivate rule" : "Activate rule"}
                  onClick={() => onToggleActive(rule.id, !rule.isActive)}
                  title={rule.isActive ? "Click to deactivate rule" : "Click to activate rule"}
                  className={cn(
                    "relative inline-flex h-7 w-12 min-h-7 shrink-0 items-center justify-start cursor-pointer rounded-full p-0.5 transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring press-scale-sm",
                    rule.isActive ? "bg-primary" : "bg-secondary border border-border",
                  )}
                >
                  <span
                    className={cn(
                      "pointer-events-none inline-block size-5 rounded-full bg-card shadow-sm transition-transform duration-200",
                      rule.isActive ? "translate-x-6" : "translate-x-0",
                    )}
                  />
                </button>
                <span
                  className={cn(
                    "text-[12px] font-semibold ",
                    rule.isActive ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
                  )}
                >
                  {rule.isActive ? "Active" : "Deactivated"}
                </span>
              </div>
            ) : (
              <span
                className={cn(
                  "inline-flex items-center px-2 py-0.5 rounded text-[12px] font-semibold ",
                  rule.isActive
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25"
                    : "bg-secondary text-muted-foreground border border-border",
                )}
              >
                {rule.isActive ? "Active" : "Disabled"}
              </span>
            )}
          </div>

          {rule.description ? (
            <DialogDescription className="mt-1.5 text-[13px] text-muted-foreground leading-relaxed">
              {rule.description}
            </DialogDescription>
          ) : (
            <DialogDescription className="mt-1 text-[13px] text-muted-foreground">
              {rule.ruleCategory} guardrail configuration and enforcement details.
            </DialogDescription>
          )}
        </div>

        {/* Content - Structured Spec Sheet */}
        <div className="space-y-4 p-5 sm:p-6">
          {/* Logic Expression Bar */}
          <div className="rounded-lg border border-border/70 bg-background/50 px-3.5 py-2.5">
            <span className="text-[12px] font-semibold  text-muted-foreground block mb-1">
              Trigger Logic
            </span>
            <div className="flex items-center gap-2 font-mono text-[13px] flex-wrap">
              <span className="font-semibold text-foreground">{rule.condition}</span>
              <span className="text-primary font-semibold">{rule.comparisonOperator}</span>
              <span className="font-semibold text-foreground bg-secondary px-1.5 py-0.5 rounded">
                {thresholdDisplay}
              </span>
              <span className="text-muted-foreground">→</span>
              <span className="text-rose-700 dark:text-rose-400 font-semibold">{rule.consequence}</span>
            </div>
          </div>

          {/* Properties Table */}
          <div className="rounded-xl border border-border/70 overflow-hidden divide-y divide-border/60">
            <div className="flex items-center justify-between px-4 py-2.5 bg-card/40 text-[13px]">
              <span className="text-muted-foreground">Guardrail Status</span>
              <span className={cn(
                "font-semibold  text-[12px]",
                rule.isActive ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"
              )}>
                {rule.isActive ? "Active (Enforced)" : "Deactivated (Ignored)"}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 bg-card/20 text-[13px]">
              <span className="text-muted-foreground">Category</span>
              <span className="font-medium text-foreground">{rule.ruleCategory}</span>
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 bg-card/20 text-[13px]">
              <span className="text-muted-foreground">Evaluation Scope</span>
              <span className="font-mono text-foreground capitalize">
                {rule.evaluationScope.toLowerCase()}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 bg-card/40 text-[13px]">
              <span className="text-muted-foreground">Severity Level</span>
              <span
                className={cn(
                  "font-semibold text-[12px] px-2 py-0.5 rounded",
                  rule.severity === "CRITICAL"
                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                    : rule.severity === "HIGH"
                      ? "bg-orange-500/15 text-orange-700 dark:text-orange-400"
                      : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
                )}
              >
                {rule.severity}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 bg-card/20 text-[13px]">
              <span className="text-muted-foreground">Enforcement Action</span>
              <span className="font-medium text-foreground">
                {rule.consequence}
                {rule.consequenceDuration ? ` (${rule.consequenceDuration} mins)` : ""}
              </span>
            </div>

            <div className="flex items-center justify-between px-4 py-2.5 bg-card/40 text-[13px]">
              <span className="text-muted-foreground">Rule ID</span>
              <span className="font-mono text-[12px] text-muted-foreground/70">
                {rule.id}
              </span>
            </div>
          </div>

          {/* Trader Notice if defined */}
          {rule.userMessage && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3.5 text-[13px]">
              <div className="text-[12px] font-semibold text-amber-700 dark:text-amber-300/90 mb-1 flex items-center gap-1.5">
                <AlertTriangle size={13} className="text-amber-700 dark:text-amber-400 shrink-0" />
                Alert Notice Displayed on Breach
              </div>
              <p className="text-muted-foreground italic leading-relaxed pl-3 border-l border-amber-500/30">
                "{rule.userMessage}"
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-border/80 bg-muted/20 px-5 py-4 sm:px-6">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="text-[13px] text-muted-foreground hover:text-foreground press-scale-sm"
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onEdit(rule);
            }}
            className="h-9 rounded-md bg-primary px-3.5 text-[13px] font-medium text-primary-foreground shadow-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Edit2 size={13} className="mr-1.5" />
            Edit Rule
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
