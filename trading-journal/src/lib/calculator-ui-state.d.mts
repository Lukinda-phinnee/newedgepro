export const GOVERNANCE_VERDICTS: ReadonlyArray<"ACCEPT" | "WARN" | "BLOCK" | "UNVERIFIED">;
export function shouldOpenFromTriggerKey(key: string): boolean;
export function shouldCloseFromKey(key: string): boolean;
export function nextActiveIndex(input: { key: string; activeIndex: number; count: number }): number;
export function trapTabIndex(input: { key: string; shiftKey: boolean; activeIndex: number; count: number }): number | null;
export function isOutsideClick(containerContainsTarget: boolean): boolean;
export function isGovernanceVerdict(value: string): boolean;
