/** Pure keyboard/focus helpers for the header calculator dropdown. */

export const GOVERNANCE_VERDICTS = Object.freeze(["ACCEPT", "WARN", "BLOCK", "UNVERIFIED"]);

export function shouldOpenFromTriggerKey(key) {
  return key === "Enter" || key === " " || key === "Space" || key === "ArrowDown";
}

export function shouldCloseFromKey(key) {
  return key === "Escape";
}

export function nextActiveIndex({ key, activeIndex, count }) {
  if (!Number.isInteger(count) || count <= 0) return 0;
  const current = Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < count ? activeIndex : 0;
  if (key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return current;
}

/**
 * Returns the next focus index when Tab/Shift+Tab should wrap inside an open
 * panel, or null when the browser's default Tab order is correct.
 */
export function trapTabIndex({ key, shiftKey, activeIndex, count }) {
  if (key !== "Tab" || !Number.isInteger(count) || count <= 0) return null;
  if (activeIndex < 0 || activeIndex >= count) return null;
  if (!shiftKey && activeIndex === count - 1) return 0;
  if (shiftKey && activeIndex === 0) return count - 1;
  return null;
}

export function isOutsideClick(containerContainsTarget) {
  return !containerContainsTarget;
}

export function isGovernanceVerdict(value) {
  return GOVERNANCE_VERDICTS.includes(value);
}
