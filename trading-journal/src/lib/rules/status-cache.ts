import type { Rule } from "@/types/rules";

/**
 * Client-side cache for the active rule set shown in the header dropdown.
 *
 * The dropdown used to re-request `/api/rules/status/:scope` on every open,
 * which is wasteful because a rule set only changes when the trader edits it in
 * the Rule Engine. Snapshots are kept per account scope and refreshed in the
 * background once they are older than the TTL; the Rule Engine dispatches
 * `RULES_CHANGED_EVENT` after a successful mutation so the cache is dropped
 * immediately in that case.
 */

export const RULES_CHANGED_EVENT = "edgepro:rules-changed";

/** How long a snapshot is reused before the next open refreshes it. */
export const RULES_CACHE_TTL_MS = 5 * 60_000;

export type CachedRuleStatus = {
  rules: Rule[];
  ruleSetName: string;
  fetchedAt: number;
};

const cache = new Map<string, CachedRuleStatus>();

export function readRulesCache(scope: string): CachedRuleStatus | null {
  return cache.get(scope) ?? null;
}

export function isRulesCacheFresh(entry: CachedRuleStatus): boolean {
  return Date.now() - entry.fetchedAt < RULES_CACHE_TTL_MS;
}

export function writeRulesCache(
  scope: string,
  value: { rules: Rule[]; ruleSetName: string },
): void {
  cache.set(scope, { ...value, fetchedAt: Date.now() });
}

export function clearRulesCache(): void {
  cache.clear();
}

/** Notify the header (and any other listener) that the rule engine data changed. */
export function notifyRulesChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(RULES_CHANGED_EVENT));
  }
}
