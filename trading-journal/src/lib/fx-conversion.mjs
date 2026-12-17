/**
 * Currency conversion resolution and freshness rules.
 *
 * Pure, deterministic module: the actual rate source (OANDA, a cache, a test
 * double) is injected as a `provider` with:
 *   getRate({ from, to, at }) -> { rate, timestamp, source?, instruments? }
 *
 * Rules:
 *  - Same currency is the identity conversion (rate 1, no timestamp needed).
 *  - A rate is only accepted for a live conversion when its timestamp is not
 *    older than `maxAgeMs` and not in the future.
 *  - A historical conversion (at != null) only accepts a rate timestamped
 *    close to the requested instant; a much older rate is rejected as stale.
 *  - Missing providers, provider failures, unusable rates and stale rates are
 *    reported explicitly; a rate is never fabricated.
 */
export const FX_CONVERSION_STATUS = Object.freeze({
  VALID: "VALID",
  INVALID_INPUT: "INVALID_INPUT",
  PROVIDER_UNAVAILABLE: "PROVIDER_UNAVAILABLE",
  MISSING_RATE: "MISSING_RATE",
  STALE_RATE: "STALE_RATE",
});

export const DEFAULT_MAX_RATE_AGE_MS = 5 * 60 * 1000;
export const DEFAULT_MAX_HISTORICAL_LAG_MS = 20 * 60 * 1000;
export const DEFAULT_FUTURE_SKEW_MS = 15 * 1000;

const CURRENCY_PATTERN = /^[A-Z]{3}$/;

function toTime(value) {
  if (value === null || value === undefined || value === "") return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(time) ? time : null;
}

export function assessRateFreshness({
  timestamp,
  at = null,
  now = new Date(),
  maxAgeMs = DEFAULT_MAX_RATE_AGE_MS,
  maxLagMs = DEFAULT_MAX_HISTORICAL_LAG_MS,
  futureSkewMs = DEFAULT_FUTURE_SKEW_MS,
}) {
  const rateTime = toTime(timestamp);
  if (rateTime === null) {
    return { ok: false, status: FX_CONVERSION_STATUS.STALE_RATE, reason: "The conversion rate has no verifiable timestamp." };
  }
  const nowTime = toTime(now);
  if (nowTime === null) {
    return { ok: false, status: FX_CONVERSION_STATUS.INVALID_INPUT, reason: "The current time used for rate freshness is invalid." };
  }
  const atTime = at === null || at === undefined ? null : toTime(at);
  if (at !== null && at !== undefined && atTime === null) {
    return { ok: false, status: FX_CONVERSION_STATUS.INVALID_INPUT, reason: "The requested conversion timestamp is invalid." };
  }
  if (atTime === null) {
    if (rateTime > nowTime + futureSkewMs) {
      return { ok: false, status: FX_CONVERSION_STATUS.STALE_RATE, reason: "The conversion rate timestamp is in the future." };
    }
    if (nowTime - rateTime > maxAgeMs) {
      const minutes = Math.round(maxAgeMs / 60000);
      return {
        ok: false,
        status: FX_CONVERSION_STATUS.STALE_RATE,
        reason: `The conversion rate is stale: it is older than ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      };
    }
    return { ok: true, status: FX_CONVERSION_STATUS.VALID, reason: null };
  }
  if (rateTime > atTime + futureSkewMs) {
    return {
      ok: false,
      status: FX_CONVERSION_STATUS.STALE_RATE,
      reason: `The conversion rate is newer than the requested historical time (${new Date(rateTime).toISOString()} > ${new Date(atTime).toISOString()}).`,
    };
  }
  if (atTime - rateTime > maxLagMs) {
    const minutes = Math.round(maxLagMs / 60000);
    return {
      ok: false,
      status: FX_CONVERSION_STATUS.STALE_RATE,
      reason: `The conversion rate is stale for the requested historical time: it was quoted more than ${minutes} minute${minutes === 1 ? "" : "s"} before it.`,
    };
  }
  return { ok: true, status: FX_CONVERSION_STATUS.VALID, reason: null };
}

export async function resolveConversionRate({
  fromCurrency,
  toCurrency,
  at = null,
  now = new Date(),
  provider = null,
  maxAgeMs = DEFAULT_MAX_RATE_AGE_MS,
  maxLagMs = DEFAULT_MAX_HISTORICAL_LAG_MS,
}) {
  const from = String(fromCurrency ?? "").trim().toUpperCase();
  const to = String(toCurrency ?? "").trim().toUpperCase();
  const fail = (status, reason, extra = {}) => ({
    status,
    rate: null,
    source: null,
    timestamp: null,
    reason,
    ...extra,
  });

  if (!CURRENCY_PATTERN.test(from) || !CURRENCY_PATTERN.test(to)) {
    return fail(FX_CONVERSION_STATUS.INVALID_INPUT, "Both the quote currency and the account currency must be three-letter currency codes.");
  }
  if (from === to) {
    return { status: FX_CONVERSION_STATUS.VALID, rate: 1, source: "quote_currency_identity", timestamp: null, reason: null };
  }
  if (!provider || typeof provider.getRate !== "function") {
    return fail(FX_CONVERSION_STATUS.PROVIDER_UNAVAILABLE, `No FX rate provider is configured to convert ${from} to ${to}.`);
  }

  let quote;
  try {
    quote = await provider.getRate({ from, to, at: at ? new Date(at) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The FX provider failed.";
    return fail(FX_CONVERSION_STATUS.PROVIDER_UNAVAILABLE, `Unable to obtain a ${from}-to-${to} conversion rate: ${message}`);
  }

  const rate = Number(quote?.rate);
  if (!Number.isFinite(rate) || rate <= 0) {
    return fail(FX_CONVERSION_STATUS.MISSING_RATE, `The FX provider returned no usable ${from}-to-${to} conversion rate.`);
  }
  const freshness = assessRateFreshness({
    timestamp: quote?.timestamp,
    at,
    now,
    maxAgeMs,
    maxLagMs,
  });
  if (!freshness.ok) {
    return {
      status: FX_CONVERSION_STATUS.STALE_RATE,
      rate: null,
      source: quote?.source ?? provider.name ?? "provider",
      timestamp: quote?.timestamp ? new Date(toTime(quote.timestamp)).toISOString() : null,
      reason: freshness.reason,
    };
  }
  return {
    status: FX_CONVERSION_STATUS.VALID,
    rate,
    source: quote?.source ?? provider.name ?? "provider",
    timestamp: new Date(toTime(quote.timestamp)).toISOString(),
    reason: null,
  };
}
