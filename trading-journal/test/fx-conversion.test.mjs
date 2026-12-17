import test from "node:test";
import assert from "node:assert/strict";
import {
  assessRateFreshness,
  FX_CONVERSION_STATUS,
  resolveConversionRate,
} from "../src/lib/fx-conversion.mjs";

const NOW = new Date("2026-12-14T12:00:00.000Z");
const fresh = (rate = 1.27, timestamp = "2026-12-14T11:59:30.000Z") => ({
  getRate: async () => ({ rate, timestamp, source: "test-feed", instruments: ["EUR_USD"] }),
});

test("identity conversion needs no provider rate", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "USD",
    toCurrency: "USD",
    now: NOW,
    provider: null,
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.VALID);
  assert.equal(result.rate, 1);
  assert.equal(result.source, "quote_currency_identity");
});

test("fresh provider rate is accepted with provenance", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    now: NOW,
    provider: fresh(),
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.VALID);
  assert.equal(result.rate, 1.27);
  assert.equal(result.source, "test-feed");
  assert.equal(result.timestamp, "2026-12-14T11:59:30.000Z");
});

test("stale live rate is rejected", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    now: NOW,
    provider: fresh(1.27, "2026-12-14T11:40:00.000Z"),
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.STALE_RATE);
  assert.equal(result.rate, null);
  assert.match(result.reason, /stale/i);
});

test("future-dated rate is rejected", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    now: NOW,
    provider: fresh(1.27, "2026-12-14T12:05:00.000Z"),
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.STALE_RATE);
  assert.equal(result.rate, null);
});

test("historical conversion requires a rate timestamped near the requested instant", async () => {
  const at = "2026-12-10T09:00:00.000Z";
  const good = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at,
    now: NOW,
    provider: fresh(1.25, "2026-12-10T08:58:00.000Z"),
  });
  assert.equal(good.status, FX_CONVERSION_STATUS.VALID);
  assert.equal(good.rate, 1.25);

  const lagging = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at,
    now: NOW,
    provider: fresh(1.25, "2026-12-10T07:00:00.000Z"),
  });
  assert.equal(lagging.status, FX_CONVERSION_STATUS.STALE_RATE);
  assert.equal(lagging.rate, null);

  const futureRelativeToRequest = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at,
    now: NOW,
    provider: fresh(1.25, "2026-12-10T09:10:00.000Z"),
  });
  assert.equal(futureRelativeToRequest.status, FX_CONVERSION_STATUS.STALE_RATE);
});

test("missing provider reports PROVIDER_UNAVAILABLE", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    now: NOW,
    provider: null,
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.PROVIDER_UNAVAILABLE);
  assert.equal(result.rate, null);
});

test("provider failure reports PROVIDER_UNAVAILABLE and never fabricates a rate", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    now: NOW,
    provider: { getRate: async () => { throw new Error("feed down"); } },
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.PROVIDER_UNAVAILABLE);
  assert.equal(result.rate, null);
});

test("provider returning an unusable rate reports MISSING_RATE", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    now: NOW,
    provider: fresh(0, "2026-12-14T11:59:30.000Z"),
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.MISSING_RATE);
  assert.equal(result.rate, null);
});

test("invalid currency codes are rejected", async () => {
  const result = await resolveConversionRate({
    fromCurrency: "EURO",
    toCurrency: "USD",
    now: NOW,
    provider: fresh(),
  });
  assert.equal(result.status, FX_CONVERSION_STATUS.INVALID_INPUT);
});

test("rate without timestamp is stale/unverifiable", () => {
  const freshness = assessRateFreshness({ timestamp: null, now: NOW });
  assert.equal(freshness.ok, false);
  assert.equal(freshness.status, FX_CONVERSION_STATUS.STALE_RATE);
});

test("historical conversion tolerates a few minutes of lag but not hours", () => {
  const at = new Date("2026-12-10T09:00:00.000Z");
  assert.equal(assessRateFreshness({ timestamp: "2026-12-10T08:55:00.000Z", at, now: NOW }).ok, true);
  assert.equal(assessRateFreshness({ timestamp: "2026-12-10T08:00:00.000Z", at, now: NOW }).ok, false);
});
