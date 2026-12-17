export type FxConversionStatus =
  | "VALID"
  | "INVALID_INPUT"
  | "PROVIDER_UNAVAILABLE"
  | "MISSING_RATE"
  | "STALE_RATE";

export interface FxRateQuote {
  rate: number;
  timestamp: string;
  source?: string;
  instruments?: string[];
}

export interface FxRateProvider {
  name: string;
  getRate(input: { from: string; to: string; at: Date | null }): Promise<FxRateQuote>;
}

export interface FxConversionResolution {
  status: FxConversionStatus;
  rate: number | null;
  source: string | null;
  timestamp: string | null;
  reason: string | null;
}

export const FX_CONVERSION_STATUS: Readonly<{
  VALID: "VALID";
  INVALID_INPUT: "INVALID_INPUT";
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE";
  MISSING_RATE: "MISSING_RATE";
  STALE_RATE: "STALE_RATE";
}>;

export const DEFAULT_MAX_RATE_AGE_MS: number;
export const DEFAULT_MAX_HISTORICAL_LAG_MS: number;
export const DEFAULT_FUTURE_SKEW_MS: number;

export function assessRateFreshness(input: {
  timestamp: string | Date | null | undefined;
  at?: string | Date | null;
  now?: string | Date;
  maxAgeMs?: number;
  maxLagMs?: number;
  futureSkewMs?: number;
}): { ok: boolean; status: FxConversionStatus; reason: string | null };

export function resolveConversionRate(input: {
  fromCurrency: string;
  toCurrency: string;
  at?: string | Date | null;
  now?: string | Date;
  provider?: FxRateProvider | null;
  maxAgeMs?: number;
  maxLagMs?: number;
}): Promise<FxConversionResolution>;
