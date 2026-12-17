"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  ChevronDown,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  X,
} from "lucide-react";
import { useActiveAccount } from "@/components/active-account-context";
import { CalculatorInstrumentSelect, type CalculatorCategoryFilter } from "@/components/calculator/calculator-instrument-select";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  calculateTrade,
  extractGovernanceRiskCaps,
  getConversionRequirement,
  type CalculatorAccount,
  type CalculatorCategory,
  type CalculatorIssue,
  type CalculatorRule,
  type CalculatorTradeResult,
} from "@/lib/trade-calculator.mjs";
import type { CalculatorRiskCap } from "@/lib/trade-calculator.mjs";

interface ContextResponse {
  accountId: string;
  account: CalculatorAccount & { name?: string };
  ruleStatus: {
    activeRuleSet?: { id?: string; name?: string; rules?: CalculatorRule[] } | null;
    totalActiveRules?: number;
    isLocked?: boolean;
    isCooldown?: boolean;
    lockRemainingMinutes?: number;
    cooldownRemainingMinutes?: number;
  } | null;
  openExposure: { tradesCount?: number; totalRiskAmount: number; unverifiedCount: number; source?: string };
  serverTime: string;
  error?: { code?: string; message?: string } | string;
}

interface TriggeredRuleView {
  ruleId?: string;
  ruleName?: string;
  message?: string;
  consequence?: string;
  classification?: string;
  metric?: string;
  actualValue?: unknown;
  threshold?: unknown;
  operator?: string;
}

interface EvaluationView {
  verdict: "ACCEPT" | "WARN" | "BLOCK" | "UNVERIFIED";
  triggeredRules?: TriggeredRuleView[];
  passedRules?: Array<{ ruleName?: string }>;
  messages?: string[];
  ruleSetName?: string;
  ruleSetId?: string;
  isGlobalScope?: boolean;
  accountLocked?: boolean;
  accountCooldown?: boolean;
  financialStatus?: string;
  unverified?: boolean;
}

interface PreviewResponse {
  evaluation: EvaluationView | null;
  conversion?: {
    required: boolean;
    status: string;
    rate: number | null;
    source: string | null;
    timestamp: string | null;
    reason: string | null;
  } | null;
  error?: { code?: string; message?: string } | string;
}

type ContextState =
  | { status: "loading" }
  | { status: "ready"; data: ContextResponse }
  | { status: "error"; message: string };

type ConversionState = {
  key: string;
  status: string;
  rate: number | null;
  source: string | null;
  timestamp: string | null;
  reason: string | null;
  loading: boolean;
};

type PreviewState =
  | { key: string; status: "loading" }
  | { key: string; status: "ready"; evaluation: EvaluationView }
  | { key: string; status: "error"; message: string };

const EMPTY_GOVERNANCE_CAPS: Array<{ ruleId: string | null; label: string; percent: number }> = [];

const CATEGORY_LABELS: Record<CalculatorCategory, string> = {
  forex: "Forex",
  stocks: "Stocks",
  futures: "Futures",
  crypto: "Crypto",
};

const UNIT_LABELS: Record<CalculatorCategory, string> = {
  forex: "lots",
  stocks: "shares",
  futures: "contracts",
  crypto: "units",
};

const QUALITY_META: Record<string, { label: string; className: string }> = {
  engine: {
    label: "Verified by engine",
    className: "text-emerald-700 dark:text-emerald-300",
  },
  calculated: {
    label: "Calculated",
    className: "text-muted-foreground",
  },
  estimated: {
    label: "Estimated",
    className: "text-amber-700 dark:text-amber-300",
  },
  unavailable: {
    label: "Unavailable",
    className: "text-muted-foreground/70",
  },
};

const VERDICT_META: Record<
  string,
  { label: string; textClassName: string; surfaceClassName: string; icon: typeof ShieldCheck }
> = {
  ACCEPT: {
    label: "ACCEPT",
    textClassName: "text-success",
    surfaceClassName: "bg-success/10",
    icon: ShieldCheck,
  },
  WARN: {
    label: "WARN",
    textClassName: "text-warning",
    surfaceClassName: "bg-warning/10",
    icon: ShieldQuestion,
  },
  BLOCK: {
    label: "BLOCK",
    textClassName: "text-destructive",
    surfaceClassName: "bg-destructive/10",
    icon: ShieldAlert,
  },
  UNVERIFIED: {
    label: "UNVERIFIED",
    textClassName: "text-muted-foreground",
    surfaceClassName: "bg-muted",
    icon: ShieldQuestion,
  },
};

function extractErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object") {
    const error = (data as { error?: unknown }).error;
    if (typeof error === "string" && error) return error;
    if (error && typeof error === "object") {
      const message = (error as { message?: unknown }).message;
      if (typeof message === "string" && message) return message;
    }
  }
  return fallback;
}

function formatMoney(value: number | null | undefined, currency: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency || "USD"} ${value.toFixed(2)}`;
  }
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 4 })}%`;
}

function formatNumber(value: number | null | undefined, maxDecimals = 8): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits: maxDecimals });
}

function formatQuantity(value: number | null | undefined, decimals: number | null | undefined): string {
  return formatNumber(value, decimals ?? 8);
}

function formatPrice(value: number | null | undefined, decimals: number | null | undefined): string {
  return formatNumber(value, Math.min(8, Math.max(2, decimals ?? 2)));
}

function formatRr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `1 : ${value.toLocaleString("en-US", { maximumFractionDigits: 3 })}`;
}

function QualityTag({ quality }: { quality: string }) {
  const meta = QUALITY_META[quality] ?? QUALITY_META.unavailable;
  return (
    <span className={cn("shrink-0 text-[12px] font-medium leading-none", meta.className)}>
      {meta.label}
    </span>
  );
}

function Stat({
  label,
  value,
  quality = "unavailable",
  hint,
  size = "detail",
}: {
  label: string;
  value: string;
  quality?: string;
  hint?: string | null;
  size?: "primary" | "detail";
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium leading-tight text-muted-foreground">{label}</span>
        <QualityTag quality={quality} />
      </div>
      <div
        className={cn(
          "mt-1.5 font-semibold tracking-tight tabular-nums text-foreground",
          size === "primary" ? "text-[20px] leading-tight" : "text-[15px] leading-snug",
        )}
      >
        {value}
      </div>
      {hint && <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  );
}

function IssuesList({ issues }: { issues: CalculatorIssue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label="Validation messages">
      {issues.map((item, index) => {
        const tones = item.severity === "error"
          ? "bg-destructive/[0.07] text-destructive"
          : item.severity === "warning"
            ? "bg-amber-500/[0.08] text-amber-700 dark:text-amber-300"
            : "bg-muted/50 text-muted-foreground";
        const Icon = item.severity === "error"
          ? AlertTriangle
          : item.severity === "warning"
            ? AlertTriangle
            : Info;
        return (
          <li
            key={`${item.code}-${item.field}-${index}`}
            className={cn("flex gap-2.5 rounded-lg px-3 py-2.5 text-[13px] leading-relaxed", tones)}
          >
            <Icon size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{item.message}</span>
          </li>
        );
      })}
    </ul>
  );
}

function MovementSection({ result, currency }: { result: CalculatorTradeResult; currency: string }) {
  const stats = getMovementStats(result, currency);
  if (stats.length === 0) return null;
  return (
    <section aria-label="Price movement" className="space-y-3">
      <h4 className="text-[14px] font-semibold tracking-tight text-foreground">Price movement</h4>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4">
        {stats.map((item) => (
          <Stat key={item.label} {...item} quality={item.quality ?? "calculated"} />
        ))}
      </div>
    </section>
  );
}

function getDirectionalDistances(
  result: CalculatorTradeResult,
): { stop: string; target: string } | null {
  if (!result.distances) return null;
  if (result.category === "forex" && result.forex) {
    return {
      stop: `${formatNumber(result.forex.stopPips, 4)} pips`,
      target: `${formatNumber(result.forex.targetPips, 4)} pips`,
    };
  }
  if (result.category === "stocks" && result.stocks) {
    return {
      stop: `${formatNumber(result.stocks.stopPoints, 8)} points`,
      target: `${formatNumber(result.stocks.targetPoints, 8)} points`,
    };
  }
  if (result.category === "futures" && result.futures) {
    return {
      stop: `${formatNumber(result.futures.stopTicks, 4)} ticks`,
      target: `${formatNumber(result.futures.targetTicks, 4)} ticks`,
    };
  }
  if (result.category === "crypto" && result.crypto) {
    return {
      stop: formatNumber(result.crypto.stopPriceMove, 8),
      target: formatNumber(result.crypto.targetPriceMove, 8),
    };
  }
  return null;
}

function getMovementStats(
  result: CalculatorTradeResult,
  currency: string,
): Array<{ label: string; value: string; quality?: string; hint?: string | null }> {
  const stats: Array<{ label: string; value: string; quality?: string; hint?: string | null }> = [];
  if (result.category === "forex" && result.forex) {
    stats.push(
      {
        label: "Pip value (1 lot)",
        value: result.forex.pipValue === null ? "—" : formatMoney(result.forex.pipValue, currency),
        quality: result.forex.pipValue === null ? "unavailable" : "calculated",
        hint: result.forex.pipValueReason,
      },
      { label: "Pip size", value: formatNumber(result.forex.pipSize, 6) },
    );
  } else if (result.category === "stocks" && result.stocks) {
    stats.push(
      { label: "Stop movement", value: formatPercent(result.stocks.stopPercent) },
      { label: "Target movement", value: formatPercent(result.stocks.targetPercent) },
    );
  } else if (result.category === "futures" && result.futures) {
    stats.push(
      {
        label: "Tick value",
        value: result.futures.tickValue === null ? "—" : formatMoney(result.futures.tickValue, currency),
        quality: result.futures.tickValue === null ? "unavailable" : "calculated",
        hint: result.futures.tickValueReason,
      },
      { label: "Tick size", value: formatNumber(result.futures.tickSize, 8) },
      {
        label: "Stop / target points",
        value: `${formatNumber(result.futures.stopPoints, 6)} / ${formatNumber(result.futures.targetPoints, 6)}`,
      },
    );
  } else if (result.category === "crypto" && result.crypto) {
    stats.push(
      { label: "Stop movement", value: formatPercent(result.crypto.stopPercent) },
      { label: "Target movement", value: formatPercent(result.crypto.targetPercent) },
    );
  }
  return stats;
}

function RiskBudgetSection({ result, currency }: { result: CalculatorTradeResult; currency: string }) {
  const budget = result.riskBudget;
  if (!budget) return null;
  const requestedPercentText = budget.requested.percent === null ? null : formatPercent(budget.requested.percent);
  const requestedText = budget.requested.mode === "percent"
    ? requestedPercentText ?? "—"
    : formatMoney(budget.requested.amount, currency);
  const activeCapKey = budget.limitingKey;
  const capLabel = (cap: CalculatorRiskCap) => {
    const isActive = cap.key === activeCapKey;
    return (
      <li key={cap.key} className={cn("flex items-baseline justify-between gap-3 rounded-lg px-2.5 py-2", isActive && "bg-primary/5")}>
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate">{cap.label}</span>
          {isActive && <span className="shrink-0 text-[12px] font-medium text-primary">active limit</span>}
        </span>
        <span className="shrink-0 tabular-nums">
          {formatMoney(cap.amount, currency)} · {formatPercent(cap.percent)}
        </span>
      </li>
    );
  };
  return (
    <section aria-label="Risk budget" className="space-y-3">
      <h4 className="text-[14px] font-semibold tracking-tight text-foreground">Risk budget</h4>
      <div className="space-y-2.5 text-[13px]">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-muted-foreground">Effective allowance</span>
          <span className="font-semibold tabular-nums text-foreground">
            {formatMoney(budget.effectiveAmount, currency)} · {formatPercent(budget.effectivePercent)}
          </span>
        </div>
        <p className="text-muted-foreground">
          Limiting rule: <span className="font-medium text-foreground">{budget.limitingLabel}</span>
        </p>
        <p className={cn("rounded-lg px-3 py-2.5 leading-relaxed", budget.requested.permitted
          ? "bg-muted/50 text-muted-foreground"
          : "bg-amber-500/[0.08] text-amber-700 dark:text-amber-300")}>
          {budget.requested.permitted
            ? `Requested risk ${requestedText} is permitted by the account rules; the effective limit is ${formatMoney(budget.permittedAmount, currency)} (${formatPercent(budget.permittedPercent)}).`
            : `Requested risk ${requestedText} is NOT permitted by the account rules. The permitted limit is ${formatMoney(budget.permittedAmount, currency)} (${formatPercent(budget.permittedPercent)}), set by ${budget.requested.limitLabel}. Position sizing uses the permitted risk.`}
        </p>
        <details className="pt-0.5">
          <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground hover:text-foreground">
            Applied limits ({budget.caps.length})
          </summary>
          <ul className="mt-2 space-y-1">{budget.caps.map(capLabel)}</ul>
        </details>
      </div>
    </section>
  );
}

function GovernanceSection({
  previewKey,
  preview,
  onRetry,
}: {
  previewKey: string;
  preview: PreviewState | null;
  onRetry: () => void;
}) {
  if (!previewKey) {
    return (
      <section aria-label="Governance" className="space-y-3">
        <h3 className="text-[14px] font-semibold tracking-tight text-foreground">Governance</h3>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          No governance verdict yet. Complete the trade setup to preview the account rules.
        </p>
      </section>
    );
  }
  if (!preview || preview.status === "loading") {
    return (
      <section aria-label="Governance" className="space-y-3">
        <h3 className="text-[14px] font-semibold tracking-tight text-foreground">Governance</h3>
        <div className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
          <Loader2 size={15} aria-hidden="true" className="animate-spin" />
          Checking account rules…
        </div>
      </section>
    );
  }
  if (preview.status === "error") {
    const meta = VERDICT_META.UNVERIFIED;
    const Icon = meta.icon;
    return (
      <section aria-label="Governance" className="space-y-3">
        <h3 className="text-[14px] font-semibold tracking-tight text-foreground">Governance</h3>
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-full",
              meta.surfaceClassName,
              meta.textClassName,
            )}
          >
            <Icon size={17} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={cn("text-[15px] font-semibold tracking-tight", meta.textClassName)}>
                {meta.label}
              </span>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw size={13} aria-hidden="true" /> Retry
            </button>
          </div>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
              Governance could not be verified: {preview.message} This is not authorisation to trade.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const evaluation = preview.evaluation;
  const meta = VERDICT_META[evaluation.verdict] ?? VERDICT_META.UNVERIFIED;
  const Icon = meta.icon;
  const triggered = evaluation.triggeredRules ?? [];
  const passed = evaluation.passedRules ?? [];
  const reason = triggered[0]?.message
    ?? evaluation.messages?.[0]
    ?? (evaluation.verdict === "ACCEPT"
      ? "The trade passes the active account rules."
      : "The account rules returned this verdict.");
  return (
    <section aria-label="Governance" className="space-y-3">
      <h3 className="text-[14px] font-semibold tracking-tight text-foreground">Governance</h3>
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-full",
            meta.surfaceClassName,
            meta.textClassName,
          )}
        >
          <Icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className={cn("text-[15px] font-semibold tracking-tight", meta.textClassName)}>
              {meta.label}
            </span>
            <span className="text-[13px] text-muted-foreground">
              {evaluation.ruleSetName ?? "Rule set"}{evaluation.isGlobalScope ? " · global" : ""}
            </span>
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{reason}</p>
          {evaluation.accountLocked && (
            <p className="mt-2 text-[13px] font-medium text-destructive">Account trading lock is active.</p>
          )}
          {evaluation.accountCooldown && (
            <p className="mt-2 text-[13px] font-medium text-amber-700 dark:text-amber-300">
              Account cooling-off period is active.
            </p>
          )}
        </div>
      </div>
      <details className="group rounded-xl bg-muted/30 px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-medium text-foreground/80 [&::-webkit-details-marker]:hidden">
          Why this verdict
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="mt-3 space-y-3">
          {triggered.length > 0 ? (
            <ul className="divide-y divide-border/50" aria-label="Triggered rules">
              {triggered.map((rule, index) => (
                <li key={`${rule.ruleId ?? "rule"}-${index}`} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="text-[14px] font-medium text-foreground">
                    {rule.ruleName ?? rule.ruleId ?? "Rule"}
                  </p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                    {rule.message ?? "Rule triggered."}
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground/80">
                    {[rule.metric, rule.operator, rule.threshold !== undefined ? String(rule.threshold) : null].filter(Boolean).join(" · ")}
                    {rule.consequence ? ` · consequence: ${rule.consequence}` : ""}
                    {rule.classification ? ` · ${rule.classification}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-foreground">No rule was triggered.</p>
          )}
          {evaluation.messages && evaluation.messages.length > 0 && (
            <ul className="space-y-1" aria-label="Governance messages">
              {evaluation.messages.map((message, index) => (
                <li key={index} className="text-[13px] leading-relaxed text-muted-foreground">
                  {message}
                </li>
              ))}
            </ul>
          )}
          {passed.length > 0 && (
            <details className="pt-1">
              <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground hover:text-foreground">
                Passed rules ({passed.length})
              </summary>
              <ul className="mt-2 space-y-1">
                {passed.map((rule, index) => (
                  <li key={`${rule.ruleName ?? "passed"}-${index}`} className="text-[13px] text-muted-foreground">
                    {rule.ruleName ?? "Passed"}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </details>
    </section>
  );
}

export function TradeCalculatorPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { accounts, activeAccount } = useActiveAccount();
  const [accountId, setAccountId] = useState(() => activeAccount?.id ?? accounts[0]?.id ?? "");
  const [context, setContext] = useState<ContextState>({ status: "loading" });
  const [contextReload, setContextReload] = useState(0);

  const [symbol, setSymbol] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CalculatorCategoryFilter>("all");
  const [side, setSide] = useState<"long" | "short">("long");
  const [entryPrice, setEntryPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [riskMode, setRiskMode] = useState<"percent" | "amount">("percent");
  const [riskPercent, setRiskPercent] = useState(() => {
    const risk = activeAccount?.riskPerTradePercent;
    return risk === undefined || risk === null ? "" : String(risk);
  });
  const [riskAmount, setRiskAmount] = useState("");
  const [commission, setCommission] = useState("");
  const [spread, setSpread] = useState("");
  const [slippage, setSlippage] = useState("");
  const [touched, setTouched] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  const [conversion, setConversion] = useState<ConversionState>({
    key: "",
    status: "NOT_REQUIRED",
    rate: null,
    source: null,
    timestamp: null,
    reason: null,
    loading: false,
  });
  const [conversionRefresh, setConversionRefresh] = useState(0);

  const [governanceCapState, setGovernanceCapState] = useState<{
    key: string;
    caps: Array<{ ruleId: string | null; label: string; percent: number }>;
  }>({ key: "", caps: [] });
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [previewRetry, setPreviewRetry] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!accountId) {
      const timer = window.setTimeout(() => {
        setContext({ status: "error", message: "Select a trading account to use the calculator." });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setContext({ status: "loading" });
      fetch(`/api/calculator/context?accountId=${encodeURIComponent(accountId)}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(extractErrorMessage(data, "Account rules and exposure could not be loaded."));
          return data as ContextResponse;
        })
        .then((data) => {
          if (!data || typeof data !== "object" || !data.account || !data.openExposure) {
            throw new Error("The calculator context response was incomplete.");
          }
          setContext({ status: "ready", data });
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setContext({ status: "error", message: error instanceof Error ? error.message : "Account rules and exposure could not be loaded." });
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [accountId, contextReload]);

  const selectedListAccount = accounts.find((account) => account.id === accountId) ?? null;
  const contextAccount = context.status === "ready" && context.data.accountId === accountId ? context.data.account : null;
  const effectiveAccount = contextAccount ?? selectedListAccount;
  const accountCurrency = effectiveAccount?.currency ?? "USD";

  const conversionRequirement = useMemo(
    () => getConversionRequirement({ symbol, accountCurrency }),
    [symbol, accountCurrency],
  );
  const conversionKey = conversionRequirement.required && conversionRequirement.from && conversionRequirement.to
    ? `${conversionRequirement.from}|${conversionRequirement.to}`
    : "";

  useEffect(() => {
    if (!conversionKey) return;
    const [from, to] = conversionKey.split("|");
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setConversion({ key: conversionKey, status: "LOADING", rate: null, source: null, timestamp: null, reason: null, loading: true });
      fetch(`/api/fx/rate?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(extractErrorMessage(data, "The FX conversion request failed."));
          return data as { status?: string; rate?: number | null; source?: string | null; timestamp?: string | null; reason?: string | null };
        })
        .then((data) => {
          setConversion({
            key: conversionKey,
            status: data.status ?? "MISSING_RATE",
            rate: typeof data.rate === "number" ? data.rate : null,
            source: data.source ?? null,
            timestamp: data.timestamp ?? null,
            reason: data.reason ?? null,
            loading: false,
          });
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setConversion({
            key: conversionKey,
            status: "PROVIDER_UNAVAILABLE",
            rate: null,
            source: null,
            timestamp: null,
            reason: error instanceof Error ? error.message : "The FX conversion request failed.",
            loading: false,
          });
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [conversionKey, conversionRefresh]);

  const handleAccountChange = (nextAccountId: string) => {
    setAccountId(nextAccountId);
    const next = accounts.find((account) => account.id === nextAccountId);
    setRiskMode("percent");
    setRiskPercent(next && next.riskPerTradePercent !== undefined && next.riskPerTradePercent !== null ? String(next.riskPerTradePercent) : "");
    setRiskAmount("");
    setPreview(null);
    setGovernanceCapState({ key: "", caps: [] });
  };

  const baseKey = useMemo(
    () => JSON.stringify([
      accountId,
      context.status === "ready" ? context.data.serverTime : "",
      symbol,
      side,
      entryPrice,
      stopLoss,
      takeProfit,
      riskMode,
      riskPercent,
      riskAmount,
      commission,
      spread,
      slippage,
    ]),
    [accountId, context, symbol, side, entryPrice, stopLoss, takeProfit, riskMode, riskPercent, riskAmount, commission, spread, slippage],
  );

  const governanceCaps = governanceCapState.key === baseKey ? governanceCapState.caps : EMPTY_GOVERNANCE_CAPS;
  const contextReady = context.status === "ready" && context.data.accountId === accountId;

  const result = useMemo<CalculatorTradeResult | null>(() => {
    if (!contextReady) return null;
    const data = (context as { status: "ready"; data: ContextResponse }).data;
    const conversionInput = !conversionKey
      ? null
      : conversion.key === conversionKey
        ? {
            status: conversion.status,
            rate: conversion.rate,
            source: conversion.source,
            timestamp: conversion.timestamp,
            reason: conversion.reason,
          }
        : { status: "LOADING" };
    return calculateTrade({
      symbol,
      side,
      entryPrice: entryPrice.trim() === "" ? null : entryPrice,
      stopLoss: stopLoss.trim() === "" ? null : stopLoss,
      takeProfit: takeProfit.trim() === "" ? null : takeProfit,
      account: data.account,
      rules: data.ruleStatus?.activeRuleSet?.rules ?? [],
      openExposure: data.openExposure,
      riskMode,
      riskPercent: riskPercent.trim() === "" ? null : riskPercent,
      riskAmount: riskAmount.trim() === "" ? null : riskAmount,
      commission: commission.trim() === "" ? 0 : commission,
      spread: spread.trim() === "" ? 0 : spread,
      slippage: slippage.trim() === "" ? 0 : slippage,
      conversion: conversionInput,
      now: new Date(clock),
      governanceRiskCaps: governanceCaps,
    });
  }, [
    contextReady,
    context,
    symbol,
    side,
    entryPrice,
    stopLoss,
    takeProfit,
    riskMode,
    riskPercent,
    riskAmount,
    commission,
    spread,
    slippage,
    conversionKey,
    conversion,
    clock,
    governanceCaps,
  ]);

  const previewQuantity = result && result.status === "OK" && result.allowedQuantity !== null && result.allowedQuantity > 0
    ? result.allowedQuantity
    : null;
  const previewable = previewQuantity !== null && result?.estimatedFees !== null && result?.estimatedFees !== undefined;
  const previewKey = previewable && result
    ? JSON.stringify([
        baseKey,
        previewQuantity,
        result.estimatedFees,
        result.instrument?.multiplier ?? null,
        result.instrument?.assetClass ?? null,
        governanceCaps,
      ])
    : "";

  useEffect(() => {
    if (!previewKey || previewQuantity === null || !result) return;
    const instrument = result.instrument;
    const fees = result.estimatedFees ?? 0;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setPreview({ key: previewKey, status: "loading" });
      fetch("/api/calculator/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          accountId,
          tradeIntent: {
            symbol: symbol.trim().toUpperCase(),
            side,
            entryPrice: Number(entryPrice),
            stopLoss: stopLoss.trim() === "" ? null : Number(stopLoss),
            takeProfit: takeProfit.trim() === "" ? null : Number(takeProfit),
            quantity: previewQuantity,
            lotSize: previewQuantity,
            contractSize: instrument?.multiplier,
            fees,
            timestamp: new Date().toISOString(),
          },
        }),
      })
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(extractErrorMessage(data, "Governance preview failed."));
          return data as PreviewResponse;
        })
        .then((data) => {
          if (!data.evaluation) {
            setPreview({
              key: previewKey,
              status: "error",
              message: extractErrorMessage(data, "The server returned no governance verdict."),
            });
            return;
          }
          setPreview({ key: previewKey, status: "ready", evaluation: data.evaluation });
          const additionalCaps = extractGovernanceRiskCaps(data.evaluation);
          if (additionalCaps.length > 0) {
            setGovernanceCapState((previous) => {
              const baseCaps = previous.key === baseKey ? previous.caps : [];
              if (baseCaps.length >= 3) return previous;
              const existing = new Set(baseCaps.map((cap) => `${cap.ruleId ?? ""}:${cap.percent}`));
              const additions = additionalCaps.filter((cap) => !existing.has(`${cap.ruleId ?? ""}:${cap.percent}`));
              if (additions.length === 0) return previous.key === baseKey ? previous : { key: baseKey, caps: [] };
              return { key: baseKey, caps: [...baseCaps, ...additions].slice(0, 3) };
            });
          }
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setPreview({
            key: previewKey,
            status: "error",
            message: error instanceof Error ? error.message : "Governance preview failed.",
          });
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // previewQuantity is represented in previewKey; result identity changes only
    // when the inputs it was derived from change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, previewRetry]);

  const currentPreview = preview && preview.key === previewKey ? preview : null;
  const visibleIssues = result
    ? (touched || result.status === "UNVERIFIED" || result.status === "UNSUPPORTED_INSTRUMENT"
      ? result.issues
      : result.issues.filter((item) => item.field === "account" && item.severity === "error"))
    : [];
  const fieldHasError = (field: string) => Boolean(
    result && (touched || result.status !== "INVALID_INPUT")
    && result.issues.some((item) => item.field === field && item.severity === "error"),
  );
  const account = contextAccount ?? selectedListAccount;
  const ruleStatus = context.status === "ready" && context.data.accountId === accountId ? context.data.ruleStatus : null;
  const currency = accountCurrency;
  const unitLabel = result?.category ? UNIT_LABELS[result.category] : "units";

  useEffect(() => {
    if (context.status === "ready" && panelRef.current) {
      const target = panelRef.current.querySelector<HTMLElement>("[data-calculator-initial-focus]")
        ?? panelRef.current.querySelector<HTMLElement>("input, select, button");
      target?.focus();
    }
  }, [context.status]);

  return (
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-modal="false"
      aria-label="Trade calculator"
      className="absolute right-0 top-[calc(100%+7px)] z-50 flex max-h-[min(82vh,760px)] w-[min(calc(100vw-1rem),430px)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/70 px-3.5 py-3">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold leading-tight text-foreground">Trade Calculator</h2>
          <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
            Decision support · sizes against account rules · trade creation still re-validates on the server
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close calculator"
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3.5" data-calculator-panel>
        {context.status === "loading" && (
          <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-background/40 p-3 text-[12px] text-muted-foreground">
            <Loader2 size={14} aria-hidden="true" className="animate-spin" />
            Loading account currency, rules and remaining capacity…
          </div>
        )}
        {context.status === "error" && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-[12px] text-destructive">
            <div className="flex items-start gap-2">
              <AlertTriangle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">Account context unavailable</p>
                <p className="mt-0.5 text-[11px] leading-snug">{context.message}</p>
                <button
                  type="button"
                  onClick={() => setContextReload((value) => value + 1)}
                  className="mt-2 inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[10px] text-foreground hover:bg-accent"
                >
                  <RefreshCw size={10} aria-hidden="true" /> Retry
                </button>
              </div>
            </div>
          </div>
        )}

        {context.status === "ready" && context.data.accountId === accountId && (
          <>
            <div>
              <label htmlFor="calculator-account" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Trading account
              </label>
              <select
                id="calculator-account"
                data-calculator-initial-focus
                value={accountId}
                onChange={(event) => handleAccountChange(event.target.value)}
                className="flex h-9 w-full rounded-lg border border-border/80 bg-background/50 px-2.5 text-[13px] text-foreground shadow-xs focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              >
                {accounts.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} · {entry.currency}
                  </option>
                ))}
              </select>
              {account && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                  <span className="rounded border border-border/60 px-1 py-px">{account.currency}</span>
                  <span>Balance {formatMoney(account.currentBalance, currency)}</span>
                  <span>·</span>
                  <span>Per-trade cap {formatPercent(account.riskPerTradePercent)}</span>
                  {ruleStatus?.isLocked && <span className="rounded border border-destructive/40 px-1 py-px text-destructive">Trading lock active</span>}
                  {ruleStatus?.isCooldown && <span className="rounded border border-amber-500/40 px-1 py-px text-amber-700 dark:text-amber-300">Cooling-off active</span>}
                </div>
              )}
            </div>

            <div>
              <CalculatorInstrumentSelect
                id="calculator-instrument"
                value={symbol}
                onChange={(nextSymbol) => {
                  setSymbol(nextSymbol);
                  setTouched(true);
                }}
                category={categoryFilter}
                onCategoryChange={setCategoryFilter}
              />
              {result?.instrument && (
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                  <span className="rounded border border-border/60 bg-background/40 px-1 py-px font-medium text-foreground">
                    {CATEGORY_LABELS[result.category as CalculatorCategory] ?? result.category}
                  </span>
                  <span className="font-mono">{result.instrument.symbol}</span>
                  <span>quote {result.instrument.quoteCurrency}</span>
                  <span>·</span>
                  <span>multiplier {formatNumber(result.instrument.multiplier, 8)}</span>
                  <span>·</span>
                  <span>tick {formatNumber(result.instrument.tickSize, 8)}</span>
                </div>
              )}
              {result?.issues.some((item) => item.code === "UNSUPPORTED_INSTRUMENT") && (
                <p className="mt-1.5 text-[10px] leading-snug text-destructive">
                  This symbol has no supported specification in the existing engine; the calculator will not invent contract details.
                </p>
              )}
              {conversionRequirement.required && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-muted-foreground">
                  <span>
                    FX conversion {conversionRequirement.from}→{conversionRequirement.to}:{" "}
                    {conversion.loading
                      ? "fetching verified rate…"
                      : conversion.key === conversionKey && conversion.status === "VALID"
                        ? `1 = ${formatNumber(conversion.rate, 6)} via ${conversion.source ?? "unknown source"}${conversion.timestamp ? ` (${new Date(conversion.timestamp).toLocaleTimeString()})` : ""}`
                        : conversion.key === conversionKey
                          ? conversion.reason ?? conversion.status
                          : "waiting for verified rate…"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setConversionRefresh((value) => value + 1)}
                    disabled={conversion.loading}
                    className="inline-flex items-center gap-1 rounded border border-border/60 px-1.5 py-0.5 text-[9px] hover:bg-accent disabled:opacity-50"
                  >
                    <RefreshCw size={9} aria-hidden="true" /> Refresh rate
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={side === "long"}
                onClick={() => {
                  setSide("long");
                  setTouched(true);
                }}
                className={cn(
                  "h-9 rounded-lg border text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  side === "long"
                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-border/60 bg-background/40 text-muted-foreground hover:bg-accent",
                )}
              >
                Buy / Long
              </button>
              <button
                type="button"
                aria-pressed={side === "short"}
                onClick={() => {
                  setSide("short");
                  setTouched(true);
                }}
                className={cn(
                  "h-9 rounded-lg border text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  side === "short"
                    ? "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                    : "border-border/60 bg-background/40 text-muted-foreground hover:bg-accent",
                )}
              >
                Sell / Short
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="calculator-entry" className="mb-1 block text-[11px] font-medium text-muted-foreground">Entry</label>
                <Input
                  id="calculator-entry"
                  inputMode="decimal"
                  value={entryPrice}
                  aria-invalid={fieldHasError("entryPrice")}
                  onChange={(event) => {
                    setEntryPrice(event.target.value);
                    setTouched(true);
                  }}
                  placeholder="0.00"
                  className="h-9 px-2 font-mono text-[12px] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="calculator-stop" className="mb-1 block text-[11px] font-medium text-muted-foreground">Stop loss</label>
                <Input
                  id="calculator-stop"
                  inputMode="decimal"
                  value={stopLoss}
                  aria-invalid={fieldHasError("stopLoss")}
                  onChange={(event) => {
                    setStopLoss(event.target.value);
                    setTouched(true);
                  }}
                  placeholder="0.00"
                  className="h-9 px-2 font-mono text-[12px] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="calculator-target" className="mb-1 block text-[11px] font-medium text-muted-foreground">Take profit</label>
                <Input
                  id="calculator-target"
                  inputMode="decimal"
                  value={takeProfit}
                  aria-invalid={fieldHasError("takeProfit")}
                  onChange={(event) => {
                    setTakeProfit(event.target.value);
                    setTouched(true);
                  }}
                  placeholder="0.00"
                  className="h-9 px-2 font-mono text-[12px] tabular-nums"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">Risk budget</span>
                <div className="flex items-center gap-1" role="group" aria-label="Risk input mode">
                  <button
                    type="button"
                    aria-pressed={riskMode === "percent"}
                    onClick={() => {
                      setRiskMode("percent");
                      setTouched(true);
                    }}
                    className={cn(
                      "rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                      riskMode === "percent" ? "border-primary/50 bg-primary/10 text-foreground" : "border-border/60 text-muted-foreground hover:bg-accent",
                    )}
                  >
                    % of balance
                  </button>
                  <button
                    type="button"
                    aria-pressed={riskMode === "amount"}
                    onClick={() => {
                      setRiskMode("amount");
                      setTouched(true);
                    }}
                    className={cn(
                      "rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                      riskMode === "amount" ? "border-primary/50 bg-primary/10 text-foreground" : "border-border/60 text-muted-foreground hover:bg-accent",
                    )}
                  >
                    Account currency
                  </button>
                </div>
              </div>
              {riskMode === "percent" ? (
                <div className="relative">
                  <Input
                    id="calculator-risk"
                    inputMode="decimal"
                    aria-label="Risk percentage"
                    value={riskPercent}
                    aria-invalid={fieldHasError("risk")}
                    onChange={(event) => {
                      setRiskPercent(event.target.value);
                      setTouched(true);
                    }}
                    placeholder="1"
                    className="h-9 px-2 pr-7 font-mono text-[12px] tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">%</span>
                </div>
              ) : (
                <Input
                  id="calculator-risk"
                  inputMode="decimal"
                  aria-label={`Risk amount in ${currency}`}
                  value={riskAmount}
                  aria-invalid={fieldHasError("risk")}
                  onChange={(event) => {
                    setRiskAmount(event.target.value);
                    setTouched(true);
                  }}
                  placeholder="100.00"
                  className="h-9 px-2 font-mono text-[12px] tabular-nums"
                />
              )}
              <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                {riskMode === "percent"
                  ? `Account per-trade limit: ${formatPercent(account?.riskPerTradePercent ?? null)}. A higher manual risk percentage is shown as not permitted and is capped by account governance.`
                  : "A manual risk amount is still capped by account rules, remaining daily loss, remaining drawdown and open exposure."}
              </p>
            </div>

            <details className="rounded-lg border border-border/60 bg-background/30 px-2.5 py-2" open>
              <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground">
                Cost assumptions (optional)
              </summary>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="calculator-commission" className="mb-1 block text-[10px] text-muted-foreground">Fixed fees ({currency})</label>
                  <Input
                    id="calculator-commission"
                    inputMode="decimal"
                    value={commission}
                    aria-invalid={fieldHasError("commission")}
                    onChange={(event) => {
                      setCommission(event.target.value);
                      setTouched(true);
                    }}
                    placeholder="0"
                    className="h-8 px-2 font-mono text-[11px] tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="calculator-spread" className="mb-1 block text-[10px] text-muted-foreground">Spread (price)</label>
                  <Input
                    id="calculator-spread"
                    inputMode="decimal"
                    value={spread}
                    aria-invalid={fieldHasError("spread")}
                    onChange={(event) => {
                      setSpread(event.target.value);
                      setTouched(true);
                    }}
                    placeholder="0"
                    className="h-8 px-2 font-mono text-[11px] tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="calculator-slippage" className="mb-1 block text-[10px] text-muted-foreground">Slippage (price)</label>
                  <Input
                    id="calculator-slippage"
                    inputMode="decimal"
                    value={slippage}
                    aria-invalid={fieldHasError("slippage")}
                    onChange={(event) => {
                      setSlippage(event.target.value);
                      setTouched(true);
                    }}
                    placeholder="0"
                    className="h-8 px-2 font-mono text-[11px] tabular-nums"
                  />
                </div>
              </div>
              <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground">
                Entered costs are treated as assumptions, converted into account currency by the shared engine and labelled Estimated.
              </p>
            </details>

            {result && visibleIssues.length > 0 && (
              <div>
                <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Validation</h3>
                <IssuesList issues={visibleIssues} />
              </div>
            )}

            {result && result.status !== "OK" && result.rawQuantity !== null && result.rawQuantity > 0 && (
              <p className="rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2 text-[11px] leading-snug text-muted-foreground">
                Raw risk-budget quantity before permission, increment and governance checks:{" "}
                <span className="font-mono font-medium text-foreground">{formatQuantity(result.rawQuantity, 8)}</span> {result.category ? UNIT_LABELS[result.category] : "units"}.
              </p>
            )}

            {result && result.status === "OK" && (
              <>
                <section aria-label="Position sizing results" className="space-y-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Position sizing</h3>
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Allowed position size</span>
                      <QualityTag quality="engine" />
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                        {formatQuantity(result.allowedQuantity, result.quantityDecimals)}
                      </span>
                      <span className="text-[11px] text-muted-foreground">{unitLabel}</span>
                    </div>
                    <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                      Raw calculated: <span className="font-mono">{formatQuantity(result.rawQuantity, 8)}</span> {unitLabel}
                      {" "}· rounded DOWN to increment <span className="font-mono">{formatNumber(result.quantityStep, 8)}</span>
                      {result.quantityPolicy?.incrementSource === "unspecified_floor" ? " (no configured increment — floored at 8 decimal places)" : ""}
                    </p>
                    {result.quantityPolicy?.minimum !== null && result.quantityPolicy?.minimum !== undefined && (
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        Minimum {formatQuantity(result.quantityPolicy.minimum, result.quantityPolicy.stepDecimals)}
                        {result.quantityPolicy.maximum !== null ? ` · maximum ${formatQuantity(result.quantityPolicy.maximum, result.quantityPolicy.stepDecimals)}` : ""}
                      </p>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Stat label="Actual risk" value={formatMoney(result.actualRisk, currency)} quality={String(result.values.actualRisk)} />
                    <Stat label="Actual risk %" value={formatPercent(result.actualRiskPercent)} quality={String(result.values.actualRiskPercent)} />
                    <Stat label="Potential gross reward" value={formatMoney(result.grossReward, currency)} quality={String(result.values.grossReward)} />
                    <Stat label="Estimated fees" value={formatMoney(result.estimatedFees, currency)} quality={String(result.values.estimatedFees)} hint="From entered commission, spread and slippage assumptions" />
                    <Stat label="Net reward after costs" value={formatMoney(result.netReward, currency)} quality={String(result.values.netReward)} hint="Gross reward minus estimated fees" />
                    <Stat label="Risk-to-reward (gross)" value={formatRr(result.grossRr)} quality={String(result.values.grossRr)} />
                    <Stat label="Risk-to-reward (net)" value={formatRr(result.netRr)} quality={String(result.values.netRr)} />
                    <Stat
                      label="Estimated margin"
                      value={result.margin.status === "estimated" ? formatMoney(result.margin.value, currency) : "—"}
                      quality={result.margin.status}
                      hint={result.margin.reason}
                    />
                    <Stat
                      label="Break-even price"
                      value={result.breakEven.value === null ? "—" : formatPrice(result.breakEven.value, result.instrument?.priceDecimals)}
                      quality={result.breakEven.status}
                      hint={result.breakEven.reason}
                    />
                  </div>
                </section>
                <MovementSection result={result} currency={currency} />
                <RiskBudgetSection result={result} currency={currency} />
              </>
            )}

            {result && result.status !== "OK" && result.distances && (
              <MovementSection result={result} currency={currency} />
            )}

            <GovernanceSection
              previewKey={result && result.status === "OK" ? previewKey : ""}
              preview={currentPreview}
              onRetry={() => {
                setPreview({ key: previewKey, status: "loading" });
                setPreviewRetry((value) => value + 1);
              }}
            />

            <div className="rounded-lg border border-border/60 bg-muted/20 p-2.5 text-[10px] leading-snug text-muted-foreground">
              <span className="font-medium text-foreground">Decision support only.</span>{" "}
              A calculator preview is not authorization to create a trade. Trade creation re-validates financials and governance independently on the server.
              FX rates come from the server provider with timestamps and freshness checks; prices, fees and slippage remain user assumptions.
            </div>

            {result && result.status === "OK" && (
              <div className="flex items-center gap-1.5 text-[10px] text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={11} aria-hidden="true" /> Sized within the permitted risk budget; actual risk is checked after rounding.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
