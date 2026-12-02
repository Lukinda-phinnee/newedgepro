"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  Sliders,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  RULE_CATEGORY_SCHEMAS,
  type CategorySchema,
  type ComparisonOperator,
  type ConsequenceType,
  type EvaluationScope,
  type MetricDefinition,
  type Rule,
  type RuleCategory,
  type SeverityLevel,
} from "@/types/rules";
import { cn } from "@/lib/utils";

interface RuleEditorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ruleSetId: string;
  initialRule?: Rule | null;
  onSaveSuccess: (savedRule: Rule) => void;
}

interface InstrumentResult {
  symbol: string;
  rawSymbol?: string;
  name: string;
  type: string;
  exchange: string;
}

const CATEGORIES: RuleCategory[] = [
  "Risk",
  "Frequency",
  "Eligibility",
  "Recovery",
  "Discipline",
  "Checklist",
];

const SEVERITIES: SeverityLevel[] = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"];

const POPULAR_PAIRS = [
  "EURUSD",
  "GBPUSD",
  "USDJPY",
  "AUDUSD",
  "NQ",
  "ES",
  "BTCUSD",
  "GC",
  "CL",
];

const SESSIONS = ["London", "New York", "Asian", "London Close", "Tokyo"];

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const CONSEQUENCE_CONFIGS: Record<
  ConsequenceType,
  { label: string; icon: typeof Shield; color: string; desc: string }
> = {
  BLOCK_TRADE: {
    label: "Block Trade",
    icon: ShieldAlert,
    color: "text-destructive bg-destructive/10 border-destructive/20",
    desc: "Hard stop: prevents trade execution",
  },
  BLOCK: {
    label: "Block",
    icon: ShieldAlert,
    color: "text-destructive bg-destructive/10 border-destructive/20",
    desc: "Rejects order submission",
  },
  WARN: {
    label: "Warning",
    icon: AlertTriangle,
    color: "text-warning bg-warning/10 border-warning/20",
    desc: "Permits trade with alert notice",
  },
  REDUCE_RISK: {
    label: "Reduce Risk",
    icon: Sliders,
    color: "text-primary bg-primary/10 border-primary/20",
    desc: "Caps sizing to half nominal risk",
  },
  COOLDOWN: {
    label: "Cooldown",
    icon: Clock,
    color: "text-warning bg-warning/10 border-warning/20",
    desc: "Enforces mandatory pause",
  },
  LOCK_ACCOUNT: {
    label: "Lock Account",
    icon: Lock,
    color: "text-destructive bg-destructive/10 border-destructive/20",
    desc: "Halts all new orders for session",
  },
  REQUIRE_REVIEW: {
    label: "Require Review",
    icon: CheckCircle2,
    color: "text-primary bg-primary/10 border-primary/20",
    desc: "Must log prior trade first",
  },
  LIMIT_TRADES: {
    label: "Limit Trades",
    icon: Clock,
    color: "text-primary bg-primary/10 border-primary/20",
    desc: "Throttles daily order rate",
  },
  SIZE_REDUCTION: {
    label: "Size Reduction",
    icon: Sliders,
    color: "text-primary bg-primary/10 border-primary/20",
    desc: "Cuts lot size to comply with risk limit",
  },
  AUDIT_FAIL: {
    label: "Audit Flag",
    icon: Shield,
    color: "text-warning bg-warning/10 border-warning/20",
    desc: "Marks trade for post-analysis",
  },
};

const springPill = { type: "spring" as const, damping: 28, stiffness: 350 };
const springSwitch = { type: "spring" as const, damping: 25, stiffness: 320 };

export function RuleEditorModal({
  open,
  onOpenChange,
  ruleSetId,
  initialRule,
  onSaveSuccess,
}: RuleEditorModalProps) {
  const { showFeedback, showProcessing } = useOperationFeedback();
  const [category, setCategory] = useState<RuleCategory>(
    initialRule?.ruleCategory || "Risk",
  );
  const currentSchema: CategorySchema = RULE_CATEGORY_SCHEMAS[category];

  const [selectedMetricId, setSelectedMetricId] = useState<string>(
    initialRule?.condition || currentSchema.metrics[0].id,
  );
  const currentMetric: MetricDefinition =
    currentSchema.metrics.find((m) => m.id === selectedMetricId) ||
    currentSchema.metrics[0];

  const [ruleName, setRuleName] = useState(initialRule?.ruleName || "");
  const [description, setDescription] = useState(initialRule?.description || "");
  const [operator, setOperator] = useState<ComparisonOperator>(
    initialRule?.comparisonOperator || currentMetric.defaultOperator,
  );
  const [scope, setScope] = useState<EvaluationScope>(
    initialRule?.evaluationScope || currentMetric.defaultScope,
  );
  const [severity, setSeverity] = useState<SeverityLevel>(
    initialRule?.severity || currentMetric.defaultSeverity,
  );
  const [consequence, setConsequence] = useState<ConsequenceType>(
    initialRule?.consequence || currentMetric.defaultConsequence,
  );
  const [userMessage, setUserMessage] = useState(
    initialRule?.userMessage || currentMetric.defaultMessage,
  );
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialRule?.consequenceDuration || 60,
  );
  const [reducedRiskPercent, setReducedRiskPercent] = useState<number>(() => {
    const p = initialRule?.consequenceParams?.reducedRiskPercent;
    return typeof p === "number" ? p : 1.0;
  });
  const [isActive, setIsActive] = useState(
    initialRule ? initialRule.isActive : true,
  );

  // Threshold state
  const [numericThreshold, setNumericThreshold] = useState<number>(() => {
    if (typeof initialRule?.thresholdValue === "number") {
      return initialRule.thresholdValue;
    }
    return typeof currentMetric.defaultThreshold === "number"
      ? (currentMetric.defaultThreshold as number)
      : 2;
  });

  const [listThreshold, setListThreshold] = useState<string[]>(() => {
    if (Array.isArray(initialRule?.thresholdValue)) {
      return initialRule.thresholdValue.map(String);
    }
    if (Array.isArray(currentMetric.defaultThreshold)) {
      return (currentMetric.defaultThreshold as string[]).map(String);
    }
    return ["EURUSD", "GBPUSD", "NQ", "ES"];
  });

  // Instrument search & select state (for Eligibility -> Allowed Instruments)
  const [instrumentQuery, setInstrumentQuery] = useState("");
  const [instrumentResults, setInstrumentResults] = useState<InstrumentResult[]>([]);
  const [isSearchingInstruments, setIsSearchingInstruments] = useState(false);
  const [isInstrumentDropdownOpen, setIsInstrumentDropdownOpen] = useState(false);
  const instrumentSearchRef = useRef<HTMLDivElement>(null);

  // Generic custom text input
  const [newItemInput, setNewItemInput] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        instrumentSearchRef.current &&
        !instrumentSearchRef.current.contains(e.target as Node)
      ) {
        setIsInstrumentDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Online instrument search with debounce
  useEffect(() => {
    if (!isInstrumentDropdownOpen || category !== "Eligibility" || selectedMetricId !== "instrument") {
      return;
    }

    const trimmed = instrumentQuery.trim();
    setIsSearchingInstruments(true);

    const timer = setTimeout(() => {
      fetch(`/api/instruments/search?q=${encodeURIComponent(trimmed || "EUR")}`)
        .then((res) => res.json())
        .then((data) => {
          setInstrumentResults(data.instruments || []);
        })
        .catch(() => setInstrumentResults([]))
        .finally(() => setIsSearchingInstruments(false));
    }, 180);

    return () => clearTimeout(timer);
  }, [instrumentQuery, isInstrumentDropdownOpen, category, selectedMetricId]);

  // Sync state when editing or reopening
  useEffect(() => {
    if (initialRule) {
      setCategory(initialRule.ruleCategory);
      setSelectedMetricId(initialRule.condition);
      setRuleName(initialRule.ruleName);
      setDescription(initialRule.description || "");
      setOperator(initialRule.comparisonOperator);
      setScope(initialRule.evaluationScope);
      setSeverity(initialRule.severity);
      setConsequence(initialRule.consequence);
      setUserMessage(initialRule.userMessage || "");
      setDurationMinutes(initialRule.consequenceDuration || 60);
      const rp = initialRule.consequenceParams?.reducedRiskPercent;
      setReducedRiskPercent(typeof rp === "number" ? rp : 1.0);
      setIsActive(initialRule.isActive);

      if (typeof initialRule.thresholdValue === "number") {
        setNumericThreshold(initialRule.thresholdValue);
      } else if (Array.isArray(initialRule.thresholdValue)) {
        setListThreshold(initialRule.thresholdValue.map(String));
      }
    } else {
      const metric = currentSchema.metrics[0];
      setSelectedMetricId(metric.id);
      setRuleName(metric.label);
      setDescription(metric.description);
      setOperator(metric.defaultOperator);
      setScope(metric.defaultScope);
      setSeverity(metric.defaultSeverity);
      setConsequence(metric.defaultConsequence);
      setUserMessage(metric.defaultMessage);
      if (typeof metric.defaultThreshold === "number") {
        setNumericThreshold(metric.defaultThreshold);
      } else if (Array.isArray(metric.defaultThreshold)) {
        setListThreshold(metric.defaultThreshold);
      }
      setReducedRiskPercent(1.0);
    }
  }, [initialRule, open]);

  const handleCategoryChange = (newCat: RuleCategory) => {
    setCategory(newCat);
    const newSchema = RULE_CATEGORY_SCHEMAS[newCat];
    const metric = newSchema.metrics[0];
    setSelectedMetricId(metric.id);
    setRuleName(metric.label);
    setDescription(metric.description);
    setOperator(metric.defaultOperator);
    setScope(metric.defaultScope);
    setSeverity(metric.defaultSeverity);
    setConsequence(metric.defaultConsequence);
    setUserMessage(metric.defaultMessage);
    if (typeof metric.defaultThreshold === "number") {
      setNumericThreshold(metric.defaultThreshold);
    } else if (Array.isArray(metric.defaultThreshold)) {
      setListThreshold(metric.defaultThreshold);
    }
    setReducedRiskPercent(1.0);
    setIsInstrumentDropdownOpen(false);
  };

  const handleMetricChange = (metricId: string) => {
    const metric = currentSchema.metrics.find((m) => m.id === metricId);
    if (!metric) return;
    setSelectedMetricId(metricId);
    setRuleName(metric.label);
    setDescription(metric.description);
    setOperator(metric.defaultOperator);
    setScope(metric.defaultScope);
    setSeverity(metric.defaultSeverity);
    setConsequence(metric.defaultConsequence);
    setUserMessage(metric.defaultMessage);
    if (typeof metric.defaultThreshold === "number") {
      setNumericThreshold(metric.defaultThreshold);
    } else if (Array.isArray(metric.defaultThreshold)) {
      setListThreshold(metric.defaultThreshold);
    }
    setReducedRiskPercent(1.0);
    setIsInstrumentDropdownOpen(false);
  };

  const handleAddListItem = (val?: string) => {
    const raw = val || newItemInput;
    if (!raw.trim()) return;
    const clean = raw.trim().toUpperCase();
    if (!listThreshold.includes(clean)) {
      setListThreshold([...listThreshold, clean]);
    }
    setNewItemInput("");
    setInstrumentQuery("");
  };

  const handleRemoveListItem = (item: string) => {
    setListThreshold(listThreshold.filter((i) => i !== item));
  };

  const handleSave = async () => {
    if (!ruleName.trim()) {
      showFeedback({ kind: "failure", title: "Rule needs a name", description: "Enter a title before saving." });
      return;
    }

    setIsSubmitting(true);
    showProcessing(initialRule ? "Saving rule changes…" : "Creating rule…");

    const thresholdVal =
      currentMetric.unit === "list"
        ? listThreshold
        : currentMetric.unit === "boolean"
          ? true
          : Number(numericThreshold);

    const payload = {
      id: initialRule?.id,
      ruleName: ruleName.trim(),
      description: description.trim() || null,
      ruleType: currentSchema.ruleType,
      ruleCategory: category,
      condition: selectedMetricId,
      comparisonOperator: operator,
      thresholdValue: thresholdVal,
      evaluationScope: scope,
      severity,
      consequence,
      consequenceDuration:
        consequence === "COOLDOWN" || consequence === "LOCK_ACCOUNT"
          ? durationMinutes
          : null,
      userMessage: userMessage.trim() || null,
      isActive,
      consequenceParams:
        selectedMetricId === "consecutive_loss_trigger" && consequence === "REDUCE_RISK"
          ? { reducedRiskPercent: Number(reducedRiskPercent) }
          : {},
    };

    try {
      const url = initialRule
        ? `/api/rules/sets/${ruleSetId}/rules/${initialRule.id}`
        : `/api/rules/sets/${ruleSetId}/rules`;
      const method = initialRule ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save rule");
      }

      const { rule } = await res.json();
      onSaveSuccess(rule);
      onOpenChange(false);
      showFeedback({ kind: "success", title: initialRule ? "Rule updated" : "Rule created", description: `“${rule.ruleName}” was saved.` });
    } catch (err: unknown) {
      showFeedback({ kind: "failure", title: "Rule wasn’t saved", description: err instanceof Error ? err.message : "An error occurred while saving." });
    } finally {
      setIsSubmitting(false);
    }
  };

  const thresholdDisplay =
    currentMetric.unit === "list"
      ? `${listThreshold.length} item${listThreshold.length === 1 ? "" : "s"}`
      : currentMetric.unit === "boolean"
        ? "Required"
        : `${numericThreshold}${currentMetric.unit === "%" ? "%" : ""}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-h-[min(90dvh,920px)] w-full max-w-4xl overflow-y-auto rounded-2xl border-border bg-card p-0 shadow-xl sm:max-w-4xl">
        {/* Header - Apple style: Clean, purposeful, zero gimmicks */}
        <div className="relative border-b border-border bg-card px-5 py-5 sm:px-7 sm:py-6">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
            className="absolute right-5 top-5 inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:right-7 sm:top-6"
          >
            <X size={18} />
          </button>

          <DialogTitle className="pr-10 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            {initialRule ? "Edit Guardrail" : "New Guardrail"}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            {initialRule
              ? "Modify the trigger condition or enforcement consequence."
              : "Set a clear condition and response to protect risk and trading discipline."}
          </DialogDescription>
        </div>

        {/* Content Body */}
        <div className="space-y-6 p-5 sm:p-7">
          {/* Apple Shortcuts-style Live Rule Sentence Preview */}
          <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-4 sm:p-5">
            <span className="block text-sm font-semibold text-foreground">
              Rule Statement
            </span>
            <div className="flex flex-wrap items-center gap-2 font-mono text-sm leading-relaxed">
              <span className="text-muted-foreground">IF</span>
              <span className="font-semibold text-foreground">{currentMetric.label}</span>
              <span className="font-semibold text-primary">{operator}</span>
              <span className="rounded-md border border-border bg-card px-2.5 py-1 font-semibold text-foreground">
                {thresholdDisplay}
              </span>
              <ArrowRight size={12} className="text-muted-foreground shrink-0" />
              <span className="font-semibold text-destructive">
                {CONSEQUENCE_CONFIGS[consequence]?.label || consequence}
              </span>
            </div>
          </div>

          {/* Category Segmented Control (Apple iOS Segmented Control) */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium text-foreground">Rule Category</Label>
            <div role="group" aria-label="Rule category" className="relative flex gap-0.5 overflow-x-auto rounded-xl border border-border bg-muted/50 p-1 no-scrollbar">
              {CATEGORIES.map((cat) => {
                const isSelected = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleCategoryChange(cat)}
                    className={cn(
                      "relative z-10 flex min-h-10 min-w-[76px] flex-1 items-center justify-center rounded-lg text-sm font-medium text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "bg-card text-foreground font-semibold shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {isSelected && (
                      <motion.div
                        layoutId="rule-category-pill"
                        className="absolute inset-0 rounded-lg border border-border bg-card shadow-sm"
                        transition={springPill}
                      />
                    )}
                    <span className="relative z-10">{cat}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Group 1: Condition & Threshold */}
          <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4 sm:p-5">
            <span className="block text-sm font-semibold text-foreground">
              Condition & Threshold
            </span>

            {/* Metric Selection */}
            <div>
              <Label htmlFor="rule-target-metric" className="mb-2 block text-sm font-medium text-foreground">Target metric</Label>
              <select
                id="rule-target-metric"
                value={selectedMetricId}
                onChange={(e) => handleMetricChange(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {currentSchema.metrics.map((m) => (
                  <option key={m.id} value={m.id} className="bg-popover text-popover-foreground">
                    {m.label} ({m.unit})
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
                {currentMetric.description}
              </p>
            </div>

            {/* Operator + Value */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label htmlFor="rule-comparator" className="mb-2 block text-sm font-medium text-foreground">Comparator</Label>
                <select
                  id="rule-comparator"
                  value={operator}
                  onChange={(e) => setOperator(e.target.value as ComparisonOperator)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {currentMetric.allowedOperators.map((op) => (
                    <option key={op} value={op} className="bg-popover text-popover-foreground font-mono">
                      {op} ({op === ">" ? "Greater" : op === "<" ? "Less" : op === ">=" ? "At least" : op === "<=" ? "At most" : op === "==" ? "Equals" : op === "IN" ? "Matches in" : "Not in list"})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <Label className="mb-2 block text-sm font-medium text-foreground">
                  Threshold Value ({currentMetric.unit})
                </Label>

                {/* Case A: Eligibility -> Allowed Instruments (Search & Select API) */}
                {category === "Eligibility" && selectedMetricId === "instrument" ? (
                  <div className="space-y-3">
                    {/* Search and Select Dropdown Component */}
                    <div ref={instrumentSearchRef} className="relative">
                      <div className="relative">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                        />
                        <Input
                          value={instrumentQuery}
                          onFocus={() => setIsInstrumentDropdownOpen(true)}
                          onChange={(e) => {
                            setInstrumentQuery(e.target.value);
                            setIsInstrumentDropdownOpen(true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if (instrumentResults[0] && !listThreshold.includes(instrumentResults[0].symbol)) {
                                handleAddListItem(instrumentResults[0].symbol);
                              } else if (instrumentQuery.trim()) {
                                handleAddListItem(instrumentQuery);
                              }
                            }
                          }}
                          placeholder="Search instrument to add (e.g. EURUSD, NQ, BTC, Gold)..."
                          className="h-10 pl-9 text-sm bg-background border-border font-mono"
                        />
                        {isSearchingInstruments && (
                          <Loader2
                            size={14}
                            className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground"
                          />
                        )}
                      </div>

                      {/* Dropdown Menu */}
                      {isInstrumentDropdownOpen && (
                        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 max-h-56 overflow-y-auto rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl p-1 divide-y divide-border/40">
                          {instrumentResults.map((inst) => {
                            const isAdded = listThreshold.includes(inst.symbol);
                            return (
                              <button
                                key={inst.symbol}
                                type="button"
                                onClick={() => handleAddListItem(inst.symbol)}
                                className={cn(
                                  "w-full flex items-center justify-between px-3 py-2 text-left rounded-lg text-sm transition press-scale-sm",
                                  isAdded
                                    ? "opacity-60 bg-muted/40 cursor-default"
                                    : "hover:bg-accent hover:text-accent-foreground cursor-pointer",
                                )}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono font-semibold text-foreground text-sm">
                                    {inst.symbol}
                                  </span>
                                  <span className="text-xs text-muted-foreground truncate">
                                    {inst.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                  <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                                    {inst.type}
                                  </span>
                                  {isAdded ? (
                                    <span className="flex items-center gap-1 text-xs text-success font-medium">
                                      <Check size={12} /> Added
                                    </span>
                                  ) : (
                                    <span className="text-xs text-primary font-semibold">
                                      + Add
                                    </span>
                                  )}
                                </div>
                              </button>
                            );
                          })}

                          {instrumentResults.length === 0 && !isSearchingInstruments && instrumentQuery.trim() && (
                            <div className="p-2 text-center">
                              <p className="text-sm text-muted-foreground mb-1.5">
                                No standard instrument matching "{instrumentQuery}".
                              </p>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleAddListItem(instrumentQuery)}
                                className="h-7 text-sm bg-primary hover:bg-primary/90 text-primary-foreground"
                              >
                                Add "{instrumentQuery.toUpperCase()}" anyway
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Quick Add Popular Chips */}
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-muted-foreground">Quick add:</span>
                      {POPULAR_PAIRS.filter((p) => !listThreshold.includes(p))
                        .slice(0, 6)
                        .map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => handleAddListItem(p)}
                            className="px-2 py-0.5 rounded-md text-xs font-mono font-medium bg-muted text-foreground border border-border hover:border-primary/50 hover:text-primary transition press-scale-sm"
                          >
                            + {p}
                          </button>
                        ))}
                    </div>

                    {/* Selected Threshold List — High Contrast, Clean Spec Chips */}
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          Allowed Whitelist ({listThreshold.length})
                        </span>
                        {listThreshold.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setListThreshold([])}
                            className="text-muted-foreground hover:text-destructive underline transition"
                          >
                            Clear all
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl bg-muted/30 border border-border">
                        {listThreshold.map((item) => (
                          <span
                            key={item}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-mono font-semibold bg-muted text-foreground border border-border shadow-xs hover:border-foreground/30 transition-colors"
                          >
                            <span>{item}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveListItem(item)}
                              className="text-muted-foreground hover:text-destructive p-0.5 rounded transition-colors"
                              title={`Remove ${item}`}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                        {listThreshold.length === 0 && (
                          <span className="text-sm text-muted-foreground italic p-1">
                            No pairs selected. Search and select above to whitelist instruments.
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : category === "Eligibility" && selectedMetricId === "session" ? (
                  /* Case B: Allowed Sessions Quick Toggles */
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {SESSIONS.map((s) => {
                        const isSelected = listThreshold.includes(s);
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              if (isSelected) handleRemoveListItem(s);
                              else handleAddListItem(s);
                            }}
                            className={cn(
                              "px-3 py-1.5 rounded-lg text-sm font-semibold transition press-scale-sm border",
                              isSelected
                                ? "bg-primary/10 text-primary border-primary/25"
                                : "bg-muted text-muted-foreground border-border hover:text-foreground",
                            )}
                          >
                            {s} {isSelected && "✓"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : category === "Eligibility" && selectedMetricId === "day_of_week" ? (
                  /* Case C: Days of Week Quick Toggles */
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {DAYS.map((d) => {
                        const isSelected = listThreshold.includes(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              if (isSelected) handleRemoveListItem(d);
                              else handleAddListItem(d);
                            }}
                            className={cn(
                              "px-2.5 py-1.5 rounded-lg text-sm font-semibold transition press-scale-sm border",
                              isSelected
                                ? "bg-primary/10 text-primary border-primary/25"
                                : "bg-muted text-muted-foreground border-border hover:text-foreground",
                            )}
                          >
                            {d.slice(0, 3)} {isSelected && "✓"}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : currentMetric.unit === "list" ? (
                  /* Case D: Generic List Threshold Input */
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <Input
                        value={newItemInput}
                        onChange={(e) => setNewItemInput(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddListItem())}
                        placeholder="Add item..."
                        className="h-10 text-sm bg-background border-border uppercase font-mono"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleAddListItem()}
                        className="h-10 px-3 text-sm bg-primary hover:bg-primary/90 text-primary-foreground press-scale-sm"
                      >
                        <Plus size={14} className="mr-1" /> Add
                      </Button>
                    </div>

                    {/* High contrast tags */}
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded-xl bg-muted/30 border border-border">
                      {listThreshold.map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-sm font-mono font-semibold bg-muted text-foreground border border-border shadow-xs hover:border-foreground/30 transition-colors"
                        >
                          <span>{item}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveListItem(item)}
                            className="text-muted-foreground hover:text-destructive p-0.5 rounded transition-colors"
                            title={`Remove ${item}`}
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                      {listThreshold.length === 0 && (
                        <span className="text-sm text-muted-foreground italic p-1">
                          No items added. Add at least one item.
                        </span>
                      )}
                    </div>
                  </div>
                ) : currentMetric.unit === "boolean" ? (
                  /* Case E: Boolean Gate */
                  <div className="flex items-center h-10 px-3 rounded-lg border border-border bg-background text-sm text-success">
                    <CheckCircle2 size={14} className="mr-2 shrink-0" /> Required checklist gate
                  </div>
                ) : (
                  /* Case F: Numeric Input */
                  <Input
                    type="number"
                    step="0.1"
                    value={numericThreshold}
                    onChange={(e) => setNumericThreshold(Number(e.target.value))}
                    className="h-10 text-sm bg-background border-border font-mono"
                  />
                )}
              </div>
            </div>

            {/* Scope */}
            <div>
              <Label htmlFor="rule-evaluation-scope" className="mb-2 block text-sm font-medium text-foreground">Evaluation scope</Label>
              <select
                id="rule-evaluation-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as EvaluationScope)}
                className="w-full h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {currentMetric.allowedScopes.map((s) => (
                  <option key={s} value={s} className="bg-popover text-popover-foreground">
                    {s === "TRADE" && "Single Trade Intent (Evaluated pre-entry)"}
                    {s === "DAILY" && "Daily Rolling Window (24h accumulation)"}
                    {s === "SESSION" && "Market Session Window"}
                    {s === "ACCOUNT" && "Account Lifetime / Equity Curve"}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Group 2: Enforcement & Action */}
          <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4 sm:p-5">
            <span className="block text-sm font-semibold text-foreground">
              Enforcement & Actions
            </span>

            {/* Consequence selector */}
            <div>
              <Label htmlFor="rule-action-on-breach" className="mb-2 block text-sm font-medium text-foreground">Action on breach</Label>
              <select
                id="rule-action-on-breach"
                value={consequence}
                onChange={(e) => setConsequence(e.target.value as ConsequenceType)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {currentSchema.allowedConsequences.map((c) => {
                  const cfg = CONSEQUENCE_CONFIGS[c];
                  return (
                    <option key={c} value={c} className="bg-popover text-popover-foreground">
                      {cfg?.label || c} — {cfg?.desc}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Duration if cooldown or lock */}
            {(consequence === "COOLDOWN" || consequence === "LOCK_ACCOUNT") && (
              <div className="flex items-center gap-3">
                <div className="w-36">
                  <Label className="mb-2 block text-sm font-medium text-foreground">
                    Duration (Minutes)
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="h-10 border-input bg-background font-mono text-sm"
                  />
                </div>
                <p className="text-xs text-muted-foreground pt-5">
                  Trading remains halted until the cooldown timer expires.
                </p>
              </div>
            )}

            {/* Reduced Risk input — only for consecutive_loss_trigger + REDUCE_RISK */}
            {selectedMetricId === "consecutive_loss_trigger" && consequence === "REDUCE_RISK" && (
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <div className="w-36">
                    <Label className="mb-2 block text-sm font-medium text-foreground">
                      Reduced Risk Per Trade (%)
                    </Label>
                    <Input
                      type="number"
                      min="0.1"
                      max="100"
                      step="0.1"
                      value={reducedRiskPercent}
                      onChange={(e) => setReducedRiskPercent(Number(e.target.value))}
                      className="h-10 border-input bg-background font-mono text-sm"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground pt-5">
                    Max risk allowed per trade while the loss streak is active.
                  </p>
                </div>
                <div className="flex items-start gap-2.5 rounded-xl border border-warning/20 bg-warning/5 px-3.5 py-3">
                  <Clock size={15} className="mt-0.5 shrink-0 text-warning" />
                  <p className="text-xs leading-5 text-warning">
                    <span className="font-semibold">Exit condition:</span> This reduced risk limit stays enforced on every subsequent trade until the loss streak is broken by a winning trade.
                  </p>
                </div>
              </div>
            )}

            {/* Severity Pill Selector */}
            <div>
              <Label className="mb-2 block text-sm font-medium text-foreground">Severity level</Label>
              <div role="group" aria-label="Severity level" className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-muted/50 p-1.5 sm:grid-cols-5">
                {SEVERITIES.map((sev) => {
                  const isSel = severity === sev;
                  return (
                    <button
                      key={sev}
                      type="button"
                      aria-pressed={isSel}
                      onClick={() => setSeverity(sev)}
                      className={cn(
                        "min-h-9 rounded-lg border border-transparent px-2 py-1.5 text-xs font-semibold text-center transition-colors",
                        isSel
                          ? sev === "CRITICAL"
                            ? "bg-destructive/10 text-destructive border border-destructive/30"
                            : sev === "HIGH"
                              ? "bg-warning/10 text-warning border border-warning/30"
                              : "bg-primary/10 text-primary border border-primary/30"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {sev}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Group 3: Labeling & Toggle */}
          <div className="space-y-4 rounded-xl border border-border bg-muted/20 p-4 sm:p-5">
            <span className="block text-sm font-semibold text-foreground">
              Identity & Messaging
            </span>

            <div>
              <Label className="mb-2 block text-sm font-medium text-foreground">Rule name</Label>
              <Input
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="e.g. Max Risk per Trade (2%)"
                className="h-10 border-input bg-background text-sm"
              />
            </div>

            <div>
              <Label className="mb-2 block text-sm font-medium text-foreground">
                Trader Warning Notice (Optional)
              </Label>
              <Input
                value={userMessage}
                onChange={(e) => setUserMessage(e.target.value)}
                placeholder="Notice displayed to trader on breach"
                className="h-10 border-input bg-background text-sm"
              />
            </div>

            {/* Apple Spring Toggle Switch */}
            <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
              <div>
                <span className="block text-sm font-semibold text-foreground">
                  Enable Guardrail
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                  Active rules are evaluated in real-time on all trade intents.
                </span>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                aria-label="Enable guardrail"
                onClick={() => setIsActive(!isActive)}
                className={cn(
                  "relative inline-flex h-7 w-12 min-h-7 shrink-0 items-center justify-start cursor-pointer rounded-full p-0.5 transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isActive ? "bg-primary" : "bg-secondary",
                )}
              >
                <motion.span
                  layout
                  transition={springSwitch}
                  className={cn(
                    "pointer-events-none inline-block size-5 rounded-full bg-card shadow-sm ring-0",
                    isActive ? "translate-x-6" : "translate-x-0",
                  )}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col items-stretch justify-end gap-2 border-t border-border bg-muted/20 px-5 py-4 sm:flex-row sm:items-center sm:gap-2.5 sm:px-7">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="h-9 text-sm text-muted-foreground hover:text-foreground"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={isSubmitting}
            className="h-9 rounded-lg px-4 text-sm font-medium shadow-none"
          >
            {isSubmitting ? "Saving..." : initialRule ? "Save Changes" : "Create Guardrail"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
