export const GOVERNANCE_VERDICTS: ReadonlyArray<"ACCEPT" | "WARN" | "BLOCK" | "UNVERIFIED">;
export function shouldOpenFromTriggerKey(key: string): boolean;
export function shouldCloseFromKey(key: string): boolean;
export function nextActiveIndex(input: { key: string; activeIndex: number; count: number }): number;
export function trapTabIndex(input: { key: string; shiftKey: boolean; activeIndex: number; count: number }): number | null;
export function isOutsideClick(containerContainsTarget: boolean): boolean;
export function isGovernanceVerdict(value: string): boolean;

export type AuthoritativeCalculatorStatus =
  | "PENDING"
  | "ERROR"
  | "STALE"
  | "BLOCKED"
  | "UNVERIFIED"
  | "ACCEPT"
  | "WARN"
  | "INVALID_INPUT"
  | "UNSUPPORTED_INSTRUMENT"
  | "UNAVAILABLE";

export function resolveAuthoritativeCalculatorState(input: {
  result: { status: string; allowedQuantity: number | null } | null;
  preview:
    | { key: string; status: "loading" }
    | { key: string; status: "ready"; evaluation?: { verdict?: string } | null }
    | { key: string; status: "error"; message?: string }
    | null;
  previewKey: string;
  accountId: string;
  activeAccountId?: string;
}): {
  status: AuthoritativeCalculatorStatus;
  permittedQuantity: number | null;
  canDisplayPermitted: boolean;
  reason: string | null;
};
