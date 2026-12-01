"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Flame, ListChecks, ShieldAlert } from "lucide-react";
import { useActiveAccount } from "@/components/active-account-context";
import { cn } from "@/lib/utils";
import { getTraderReadableRuleCopy } from "@/lib/rules/trader-readable";
import { notifyRoutineCheckin } from "@/lib/routines";
import {
  RULES_CHANGED_EVENT,
  clearRulesCache,
  isRulesCacheFresh,
  readRulesCache,
  writeRulesCache,
} from "@/lib/rules/status-cache";
import type { Rule, RuleEngineStatus } from "@/types/rules";

/** Single step id used for the daily "reviewed my rules" habit in routine_completions. */
const RULE_REVIEW_STEP_ID = "rules_reviewed";

type RulesState = {
  status: "loading" | "ready" | "error";
  rules: Rule[];
  ruleSetName: string;
};

type CheckinState = {
  status: "loading" | "ready" | "error";
  checked: boolean;
  streak: number;
  monthDays: number;
};

type RoutineCompletionRow = {
  date: string;
  routine_type: string;
  all_completed: boolean;
};

type RoutineCompletionsResponse = {
  completions?: RoutineCompletionRow[];
};

function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Current month and the one before it, so a streak can cross a month boundary. */
function recentMonthKeys(now: Date) {
  return [0, -1].map((offset) =>
    monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))),
  );
}

/** Consecutive rules-review days ending today, or yesterday before today's check-in. */
function countStreak(checkedDays: Set<string>, today: string) {
  const cursor = new Date(`${today}T00:00:00Z`);
  if (!checkedDays.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (checkedDays.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function RulesQuickAccess() {
  const { activeAccount } = useActiveAccount();
  const [open, setOpen] = useState(false);
  const [rulesState, setRulesState] = useState<RulesState>({
    status: "loading",
    rules: [],
    ruleSetName: "Trading rules",
  });
  const [checkin, setCheckin] = useState<CheckinState>({ status: "loading", checked: false, streak: 0, monthDays: 0 });
  const [savingCheckin, setSavingCheckin] = useState(false);
  const [checkinError, setCheckinError] = useState(false);
  const [rulesCacheEpoch, setRulesCacheEpoch] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Drop the cached rule snapshot as soon as the Rule Engine saves a change.
  // Clearing on mount also prevents a previous session's snapshot from being
  // shown after a client-side sign-out/sign-in.
  useEffect(() => {
    clearRulesCache();
    const handleRulesChanged = () => {
      clearRulesCache();
      setRulesCacheEpoch((value) => value + 1);
    };
    window.addEventListener(RULES_CHANGED_EVENT, handleRulesChanged);
    return () => window.removeEventListener(RULES_CHANGED_EVENT, handleRulesChanged);
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const scope = activeAccount?.id ?? "global";
    const now = new Date();
    const today = utcDateKey(now);
    const months = recentMonthKeys(now);

    // Reuse the last snapshot unless it is stale; the Rule Engine clears the
    // cache whenever a rule is saved, toggled, deleted, or copied.
    const cachedRules = readRulesCache(scope);
    const shouldFetchRules = !cachedRules || !isRulesCacheFresh(cachedRules);

    const rulesRequest: Promise<RuleEngineStatus | null> = shouldFetchRules
      ? fetch(`/api/rules/status/${encodeURIComponent(scope)}`, {
          signal: controller.signal,
          cache: "no-store",
        })
          .then((response) => (response.ok ? (response.json() as Promise<RuleEngineStatus>) : null))
          .catch(() => null)
      : Promise.resolve(null);

    const monthRequests = months.map((month) =>
      fetch(`/api/routines/completions?month=${month}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((response) => (response.ok ? (response.json() as Promise<RoutineCompletionsResponse>) : null))
        .catch(() => null),
    );

    Promise.all<RoutineCompletionsResponse | RuleEngineStatus | null>([rulesRequest, ...monthRequests]).then((results) => {
      if (controller.signal.aborted) return;

      const status = results[0] as RuleEngineStatus | null;
      const monthResults = results.slice(1) as Array<RoutineCompletionsResponse | null>;

      if (shouldFetchRules) {
        if (status) {
          const rules = status.activeRuleSet?.rules ?? [];
          const ruleSetName = status.activeRuleSet?.name ?? "Trading rules";
          writeRulesCache(scope, { rules, ruleSetName });
          setRulesState({ status: "ready", rules, ruleSetName });
        } else if (!cachedRules) {
          // A stale snapshot stays on screen if the refresh fails.
          setRulesState({ status: "error", rules: [], ruleSetName: "Trading rules" });
        }
      }

      const loadedMonths = monthResults.filter(
        (result): result is RoutineCompletionsResponse => result !== null,
      );
      if (loadedMonths.length !== months.length) {
        setCheckin({ status: "error", checked: false, streak: 0, monthDays: 0 });
        return;
      }

      const checkedDays = new Set(
        loadedMonths
          .flatMap((result) => result.completions ?? [])
          .filter((entry) => entry.routine_type === "rules" && entry.all_completed)
          .map((entry) => String(entry.date).slice(0, 10)),
      );
      const monthPrefix = `${monthKey(now)}-`;
      setCheckin({
        status: "ready",
        checked: checkedDays.has(today),
        streak: countStreak(checkedDays, today),
        monthDays: [...checkedDays].filter((day) => day.startsWith(monthPrefix)).length,
      });
    });

    return () => controller.abort();
  }, [open, activeAccount?.id, rulesCacheEpoch]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const toggleOpen = () => {
    if (!open) {
      const cached = readRulesCache(activeAccount?.id ?? "global");
      setRulesState(
        cached
          ? { status: "ready", rules: cached.rules, ruleSetName: cached.ruleSetName }
          : { status: "loading", rules: [], ruleSetName: "Trading rules" },
      );
      setCheckin({ status: "loading", checked: false, streak: 0, monthDays: 0 });
      setCheckinError(false);
    }
    setOpen(!open);
  };

  const toggleCheckin = async (next: boolean) => {
    if (checkin.status !== "ready" || savingCheckin) return;
    const previous = checkin;
    const dateKey = utcDateKey();
    setSavingCheckin(true);
    setCheckinError(false);
    setCheckin({
      status: "ready",
      checked: next,
      streak: next ? previous.streak + 1 : Math.max(0, previous.streak - 1),
      monthDays: Math.max(0, previous.monthDays + (next ? 1 : -1)),
    });

    try {
      const response = await fetch("/api/routines/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: dateKey,
          routineType: "rules",
          stepId: RULE_REVIEW_STEP_ID,
          completed: next,
        }),
      });
      if (!response.ok) throw new Error("Unable to save check-in");
      notifyRoutineCheckin({ date: dateKey, checked: next });
    } catch {
      setCheckin(previous);
      setCheckinError(true);
    } finally {
      setSavingCheckin(false);
    }
  };

  const activeRules = rulesState.rules.filter((rule) => rule.isActive);
  const checkinDisabled = checkin.status !== "ready" || savingCheckin;

  let checkinHint: ReactNode = "Check in once a day to build consistency";
  if (checkinError) {
    checkinHint = "Couldn’t save your check-in. Try again.";
  } else if (checkin.status === "loading") {
    checkinHint = "Loading today’s check-in…";
  } else if (checkin.status === "error") {
    checkinHint = "Today’s check-in is unavailable.";
  } else if (checkin.streak > 0) {
    checkinHint = (
      <>
        <Flame size={10} className="text-amber-500" aria-hidden />
        <span>
          {checkin.streak}-day streak · {checkin.monthDays} {checkin.monthDays === 1 ? "day" : "days"} this month
          {checkin.checked ? "" : " · check in today"}
        </span>
      </>
    );
  } else if (checkin.monthDays > 0) {
    checkinHint = `${checkin.monthDays} ${checkin.monthDays === 1 ? "day" : "days"} checked this month`;
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="View trading rules"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggleOpen}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition",
          open
            ? "border-primary/50 bg-primary/10 text-primary"
            : "border-border/70 bg-white/[0.02] text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-foreground",
        )}
        title="View your trading rules"
      >
        <ListChecks size={15} />
        <span className="hidden sm:inline">Rules</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Your trading rules"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-xl border border-border bg-popover shadow-xl shadow-black/30"
        >
          <div className="border-b border-border/70 px-4 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Your rules</p>
            <p className="mt-0.5 truncate text-sm font-semibold text-foreground">{rulesState.ruleSetName}</p>

            <label className="mt-3 flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={checkin.checked}
                disabled={checkinDisabled}
                onChange={(event) => void toggleCheckin(event.target.checked)}
                className="mt-[2px] size-3.5 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="min-w-0">
                <span className="block text-xs font-medium text-foreground">I reviewed my rules today</span>
                <span className="mt-0.5 flex items-center gap-1 text-[10px] leading-snug text-muted-foreground">
                  {checkinHint}
                </span>
              </span>
            </label>
          </div>

          <div className="max-h-[min(420px,60vh)] overflow-y-auto px-4">
            {rulesState.status === "loading" ? (
              <p className="py-6 text-center text-xs text-muted-foreground">Loading your rules…</p>
            ) : rulesState.status === "error" ? (
              <div className="py-6 text-center">
                <p className="text-xs text-muted-foreground">Couldn’t load your rules.</p>
                <button type="button" onClick={() => setOpen(false)} className="mt-2 text-xs font-medium text-primary hover:underline">
                  Close and try again
                </button>
              </div>
            ) : activeRules.length === 0 ? (
              <div className="py-6 text-center">
                <ShieldAlert size={18} className="mx-auto mb-2 text-muted-foreground/60" />
                <p className="text-xs text-muted-foreground">
                  {rulesState.rules.length === 0
                    ? "No rules are set up for this account yet."
                    : "You have no active rules right now."}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {activeRules.map((rule) => (
                  <li key={rule.id} className="py-3">
                    <h3 className="text-xs font-semibold text-foreground">{rule.ruleName}</h3>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {getTraderReadableRuleCopy(rule)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/rule-engine"
            onClick={() => setOpen(false)}
            className="flex items-center justify-between border-t border-border/70 px-4 py-3 text-xs font-medium text-primary transition hover:bg-primary/5"
          >
            Manage rules
            <ChevronRight size={14} />
          </Link>
        </div>
      )}
    </div>
  );
}
