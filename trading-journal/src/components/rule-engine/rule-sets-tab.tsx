"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Edit2,
  Eye,
  FileCode,
  Layers,
  MoreVertical,
  Plus,
  Power,
  RotateCcw,
  Shield,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Rule, RuleCategory, RuleSet } from "@/types/rules";
import type { TradingAccount } from "@/types/account";
import { cn } from "@/lib/utils";
import { notifyRulesChanged } from "@/lib/rules/status-cache";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import {
  getTraderReadableConsequence,
  getTraderReadableRuleCopy,
  getTraderReadableScope,
} from "@/lib/rules/trader-readable";

interface RuleSetsTabProps {
  ruleSet: RuleSet | null;
  ruleSets: RuleSet[];
  accounts: TradingAccount[];
  selectedCategoryFilter?: RuleCategory | "All";
  onSelectRuleSet: (ruleSetId: string) => void;
  onOpenCreateRule: () => void;
  onOpenEditRule: (rule: Rule) => void;
  onOpenInspectRule: (rule: Rule) => void;
  onOpenCopyModal: () => void;
  onRuleToggled: (ruleId: string, isActive: boolean) => void;
  onRuleDeleted: (ruleId: string) => void;
}

// Apple §4: Spring config for toggle animation
const springToggle = { type: "spring" as const, damping: 22, stiffness: 400 };

const CATEGORIES: Array<RuleCategory | "All"> = [
  "All",
  "Risk",
  "Frequency",
  "Eligibility",
  "Recovery",
  "Discipline",
  "Checklist",
];

export function RuleSetsTab({
  ruleSet,
  ruleSets,
  accounts,
  selectedCategoryFilter = "All",
  onSelectRuleSet,
  onOpenCreateRule,
  onOpenEditRule,
  onOpenInspectRule,
  onOpenCopyModal,
  onRuleToggled,
  onRuleDeleted,
}: RuleSetsTabProps) {
  const [activeCategory, setActiveCategory] = useState<RuleCategory | "All">(
    selectedCategoryFilter,
  );
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const { showFeedback, showProcessing, confirmAction } = useOperationFeedback();

  const rules = ruleSet?.rules || [];

  // Active / inactive rule counts
  const activeCount = useMemo(() => rules.filter((r) => r.isActive).length, [rules]);
  const inactiveCount = rules.length - activeCount;

  // Filter rules by selected category and active/inactive status
  const filteredRules = useMemo(() => {
    return rules.filter((r) => {
      const matchCat = activeCategory === "All" || r.ruleCategory === activeCategory;
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && r.isActive) ||
        (statusFilter === "INACTIVE" && !r.isActive);
      return matchCat && matchStatus;
    });
  }, [rules, activeCategory, statusFilter]);

  // Counts per category
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { All: rules.length };
    for (const r of rules) {
      counts[r.ruleCategory] = (counts[r.ruleCategory] || 0) + 1;
    }
    return counts;
  }, [rules]);

  // Grouped by category for display
  const groupedRules = useMemo(() => {
    const groups: Partial<Record<RuleCategory, Rule[]>> = {};
    for (const r of filteredRules) {
      if (!groups[r.ruleCategory]) groups[r.ruleCategory] = [];
      groups[r.ruleCategory]!.push(r);
    }
    return groups;
  }, [filteredRules]);

  const handleDelete = async (rule: Rule) => {
    const confirmed = await confirmAction({
      title: "Delete this rule?",
      description: `“${rule.ruleName}” will be permanently removed from this rule set.`,
      confirmLabel: "Delete rule",
    });
    if (!confirmed) return;
    setDeletingId(rule.id);
    try {
      const response = await fetch(`/api/rules/sets/${ruleSet?.id}/rules/${rule.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("The server couldn’t delete this rule.");
      onRuleDeleted(rule.id);
      showFeedback({ kind: "success", title: "Rule deleted", description: `“${rule.ruleName}” was removed.` });
    } catch (error) {
      showFeedback({ kind: "failure", title: "Rule wasn’t deleted", description: error instanceof Error ? error.message : "Please try again." });
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggle = async (rule: Rule) => {
    const nextState = !rule.isActive;
    showProcessing("Updating rule status…");
    onRuleToggled(rule.id, nextState);
    try {
      const res = await fetch(`/api/rules/sets/${ruleSet?.id}/rules/${rule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextState }),
      });
      if (!res.ok) {
        throw new Error(`Failed to toggle rule: ${res.statusText}`);
      }
    } catch (err) {
      console.error("Failed to toggle rule:", err);
      // Revert if error
      onRuleToggled(rule.id, rule.isActive);
      showFeedback({ kind: "failure", title: "Rule status wasn’t changed", description: "The server couldn’t update this rule. Please try again." });
      return;
    }
    notifyRulesChanged();
    showFeedback({ kind: "success", title: "Rule status updated", description: `“${rule.ruleName}” is now ${nextState ? "active" : "inactive"}.` });
  };

  const accountScopeName = useMemo(() => {
    if (!ruleSet?.accountId) return "Global System Guardrails (Applies to All Accounts)";
    const acc = accounts.find((a) => a.id === ruleSet.accountId);
    return acc ? `Dedicated to: ${acc.name} (${acc.currency})` : "Account-Specific Rules";
  }, [ruleSet, accounts]);

  return (
    <div className="space-y-6">
      {/* Rule Set Header & Selector Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-border bg-card">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold text-foreground">
              {ruleSet?.name || "System Global Guardrails"}
            </h2>
            <span
              className={cn(
                "px-2 py-0.5 rounded-full text-[12px] font-semibold ",
                ruleSet?.isActive
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30"
                  : "bg-secondary text-muted-foreground border border-border",
              )}
            >
              v{ruleSet?.version || 1} • {ruleSet?.isActive ? "Active" : "Draft"}
            </span>
            {!ruleSet?.accountId && (
              <span className="px-2 py-0.5 rounded-full text-[12px] font-semibold bg-primary/15 text-primary border border-primary/30">
                System Default
              </span>
            )}
          </div>
          <p className="text-[13px] text-muted-foreground flex items-center gap-1.5">
            <span className="inline-block size-1.5 rounded-full bg-primary" />
            {accountScopeName}
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {ruleSets.length > 1 && (
            <select
              value={ruleSet?.id || ""}
              onChange={(e) => onSelectRuleSet(e.target.value)}
              className="h-9 rounded-md border border-border bg-background px-3 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {ruleSets.map((rs) => (
                <option key={rs.id} value={rs.id} className="bg-popover text-popover-foreground">
                  {rs.name} {!rs.accountId ? "(Global)" : "(Account)"}
                </option>
              ))}
            </select>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenCopyModal}
            className="h-9 rounded-md border-border bg-background text-[13px] text-foreground hover:bg-accent"
          >
            <Copy size={13} className="mr-1.5 text-muted-foreground" />
            Connect to Account
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={onOpenCreateRule}
            className="h-9 rounded-md bg-primary px-3.5 text-[13px] font-medium text-primary-foreground shadow-none hover:bg-primary/90"
          >
            <Plus size={14} className="mr-1.5" />
            New Rule
          </Button>
        </div>
      </div>

      {/* Category & Status Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Category Pills */}
        <div role="group" aria-label="Filter rules by category" className="flex max-w-full items-center gap-1 overflow-x-auto pb-1">
          {CATEGORIES.map((cat) => {
            const isSel = activeCategory === cat;
            const count = categoryCounts[cat] ?? 0;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={isSel}
                onClick={() => setActiveCategory(cat)}
                className={cn(
                  "h-9 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex items-center gap-1.5",
                  isSel
                    ? "bg-primary/10 text-primary font-semibold"
                    : "bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-border/60",
                )}
              >
                <span>{cat}</span>
                <span
                  className={cn(
                    "px-1.5 py-0.2 rounded-full text-[12px] font-mono",
                    isSel ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active / Inactive Status Filter */}
        <div role="group" aria-label="Filter rules by activation status" className="flex shrink-0 self-start items-center gap-0.5 rounded-lg border border-border bg-secondary/50 p-0.5 text-[13px] md:self-auto">
          {(["ALL", "ACTIVE", "INACTIVE"] as const).map((status) => {
            const isSelected = statusFilter === status;
            const count =
              status === "ALL"
                ? rules.length
                : status === "ACTIVE"
                  ? activeCount
                  : inactiveCount;
            const labels = { ALL: "All", ACTIVE: "Active", INACTIVE: "Deactivated" };

            return (
              <button
                key={status}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setStatusFilter(status)}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{labels[status]}</span>
                <span
                  className={cn(
                    "text-[12px] font-mono px-1.5 py-0.2 rounded-full",
                    isSelected ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Rules list */}
      <div className="space-y-6">
        {Object.keys(groupedRules).length === 0 ? (
          <div className="rounded-xl border border-border/70 bg-card p-12 text-center">
            <Shield size={32} className="mx-auto text-muted-foreground/40 mb-3" />
            <h3 className="text-sm font-semibold text-foreground">
              {statusFilter === "INACTIVE"
                ? "No deactivated rules found"
                : statusFilter === "ACTIVE"
                  ? "No active rules found"
                  : "No rules found in this category"}
            </h3>
            <p className="text-[13px] text-muted-foreground mt-1 max-w-sm mx-auto">
              {statusFilter === "INACTIVE"
                ? "All guardrails in this view are currently active and enforcing discipline."
                : "Add your first rule to define constraints for this category and protect your process."}
            </p>
            {statusFilter === "INACTIVE" ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setStatusFilter("ALL")}
                className="mt-4 text-[13px] border-border/70"
              >
                View All Rules
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={onOpenCreateRule}
                className="mt-4 text-[13px] bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <Plus size={13} className="mr-1.5" /> Create Rule
              </Button>
            )}
          </div>
        ) : (
          (Object.keys(groupedRules) as RuleCategory[]).map((cat) => {
            const catRules = groupedRules[cat] || [];
            return (
              <div key={cat} className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold  text-muted-foreground">
                      {cat} Guardrails
                    </span>
                    <span className="text-[12px] font-mono text-muted-foreground/70">
                      ({catRules.length})
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  {catRules.map((rule) => {
                    return (
                      <div
                        key={rule.id}
                        className={cn(
                          "group relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border transition-colors",
                          rule.isActive
                            ? "border-border bg-card hover:border-ring/50"
                            : "border-border/40 bg-card/60 opacity-75 hover:opacity-100",
                        )}
                      >
                        {/* Rule Main Information + Toggle Switch */}
                        <div className="flex items-start gap-4 min-w-0 flex-1">
                          {/* Apple-style Interactive Toggle Switch */}
                          <div className="flex sm:flex-col items-center justify-center gap-1 shrink-0 self-start sm:self-center">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={rule.isActive}
                              aria-label={rule.isActive ? `Deactivate rule: ${rule.ruleName}` : `Activate rule: ${rule.ruleName}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggle(rule);
                              }}
                              title={rule.isActive ? "Click to deactivate rule" : "Click to activate rule"}
                              className={cn(
                                "relative inline-flex h-7 w-12 min-h-7 shrink-0 items-center justify-start cursor-pointer rounded-full p-0.5 transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring press-scale-sm",
                                rule.isActive
                                  ? "bg-primary"
                                  : "bg-secondary border border-border",
                              )}
                            >
                              <motion.span
                                layout
                                transition={springToggle}
                                className={cn(
                                  "pointer-events-none inline-block size-5 rounded-full bg-card shadow-sm ring-0",
                                  rule.isActive ? "translate-x-6" : "translate-x-0",
                                )}
                              />
                            </button>
                            <span
                              className={cn(
                                "text-[12px] font-medium select-none transition-colors",
                                rule.isActive ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground/60",
                              )}
                            >
                              {rule.isActive ? "Active" : "Off"}
                            </span>
                          </div>

                          <div className="min-w-0 space-y-1.5 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4
                                className={cn(
                                  "text-[13px] font-semibold truncate transition-colors",
                                  rule.isActive ? "text-foreground" : "text-muted-foreground",
                                )}
                              >
                                {rule.ruleName}
                              </h4>

                              {/* Active Status Badge */}
                              <span
                                className={cn(
                                  "px-2 py-0.2 rounded text-[12px] font-semibold ",
                                  rule.isActive
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25"
                                    : "bg-secondary text-muted-foreground border border-border",
                                )}
                              >
                                {rule.isActive ? "Active" : "Deactivated"}
                              </span>

                              {/* Severity Badge */}
                              <span
                                className={cn(
                                  "px-2 py-0.2 rounded text-[12px] font-semibold ",
                                  rule.severity === "CRITICAL"
                                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30"
                                    : rule.severity === "HIGH"
                                      ? "bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-500/30"
                                      : "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30",
                                )}
                              >
                                {rule.severity.charAt(0) + rule.severity.slice(1).toLowerCase()}
                              </span>

                              {/* Consequence Badge */}
                              <span className="px-2 py-0.2 rounded text-[12px] font-mono font-medium bg-secondary text-foreground">
                                {getTraderReadableConsequence(rule.consequence)}
                              </span>

                              {/* Scope */}
                              <span className="text-[12px] text-muted-foreground/70">
                                {getTraderReadableScope(rule.evaluationScope)}
                              </span>
                            </div>

                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                              {getTraderReadableRuleCopy(rule)}
                            </p>
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onOpenInspectRule(rule)}
                            title="Inspect Rule Details"
                            className="h-8 px-2 text-[13px] text-muted-foreground hover:text-foreground press-scale-sm"
                          >
                            <Eye size={14} className="mr-1" />
                            Inspect
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onOpenEditRule(rule)}
                            title="Edit Rule Parameters"
                            className="h-8 px-2 text-[13px] text-muted-foreground hover:text-foreground press-scale-sm"
                          >
                            <Edit2 size={13} className="mr-1" />
                            Edit
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={deletingId === rule.id}
                            onClick={() => handleDelete(rule)}
                            title="Delete Rule"
                            className="h-8 px-2 text-[13px] text-muted-foreground hover:text-rose-400 press-scale-sm"
                          >
                            <Trash2 size={13} />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

    </div>
  );
}
