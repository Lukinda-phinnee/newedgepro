import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { RULE_CLASSIFICATIONS, classifyUnavailableFinancial, deriveVerdict, getSubmissionDisposition } from "../src/lib/governance-policy.mjs";
import { FINANCIAL_STATUS, evaluateTradeFinancials } from "../src/lib/trade-financials.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

// Load the real TypeScript provider/oanda adapter in Node without changing the
// production modules: resolve the `@/` alias and stub Next's `server-only`
// marker (it has no runtime behaviour).
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { url: "data:text/javascript,export%20%7B%7D", shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const base = path.join(ROOT, "src", specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.mjs`, `${base}.tsx`, `${base}/index.ts`]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

process.env.OANDA_ENVIRONMENT = "practice";
const { resolveServerConversionRate } = await import("../src/lib/fx/oanda-provider.ts");
const { getOandaPairPrice } = await import("../src/lib/oanda.ts");

const NOW = "2026-12-14T12:00:00.000Z";
const FRESH = "2026-12-14T11:59:30.000Z";
const HISTORICAL_AT = "2026-06-15T14:30:05.000Z";
const HISTORICAL_CANDLE = "2026-06-15T14:30:00.000Z";
const BASE_URL = "https://api-fxpractice.oanda.com";
const originalFetch = globalThis.fetch;

function jsonResponse(body, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function priceBody(instrument, bid, ask, time = FRESH) {
  return { prices: [{ instrument, time, bids: [{ price: String(bid) }], asks: [{ price: String(ask) }] }] };
}

function candleBody(time, close = "1.085", complete = true) {
  return { candles: [{ time, complete, mid: { c: close } }] };
}

function installFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init, calls.length);
  };
  return calls;
}

function resetEnv() {
  process.env.OANDA_API_TOKEN = "test-oanda-token";
  process.env.OANDA_ACCOUNT_ID = "test-account-123";
  globalThis.fetch = originalFetch;
}

test.beforeEach(resetEnv);
test.after(() => { globalThis.fetch = originalFetch; });

test("live direct conversion uses the real adapter with midpoint and provenance", async () => {
  const calls = installFetch((url) => {
    assert.ok(url.startsWith(`${BASE_URL}/v3/accounts/test-account-123/pricing?instruments=EUR_USD`));
    return jsonResponse(priceBody("EUR_USD", "1.0990", "1.1010"));
  });
  const result = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(result.status, "VALID");
  assert.equal(result.rate, 1.1);
  assert.equal(result.source, "oanda_v20:EUR_USD:midpoint");
  assert.equal(result.timestamp, FRESH);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-oanda-token");
  assert.equal(calls[0].init.headers.Accept, "application/json");
  assert.equal(calls[0].init.cache, "no-store");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
});

test("live inverse conversion requests direct then inverse pricing", async () => {
  const calls = installFetch((url) => {
    if (url.includes("instruments=USD_EUR")) return jsonResponse({ prices: [] });
    assert.ok(url.includes("instruments=EUR_USD"));
    return jsonResponse(priceBody("EUR_USD", "1.0990", "1.1010"));
  });
  const result = await resolveServerConversionRate({ fromCurrency: "USD", toCurrency: "EUR", now: new Date(NOW) });
  assert.equal(result.status, "VALID");
  assert.ok(Math.abs(result.rate - 1 / 1.1) < 1e-12);
  assert.equal(result.source, "oanda_v20:EUR_USD:midpoint");
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.includes("instruments=USD_EUR"));
  assert.ok(calls[1].url.includes("instruments=EUR_USD"));
});

test("live cross conversion composes both legs and keeps both instruments", async () => {
  const calls = installFetch((url) => {
    if (url.includes("instruments=EUR_USD")) return jsonResponse(priceBody("EUR_USD", "1.09", "1.11"));
    if (url.includes("instruments=USD_GBP")) return jsonResponse({ prices: [] });
    if (url.includes("instruments=GBP_USD")) return jsonResponse(priceBody("GBP_USD", "1.24", "1.26"));
    throw new Error(`Unexpected URL ${url}`);
  });
  const result = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "GBP", now: new Date(NOW) });
  assert.equal(result.status, "VALID");
  assert.ok(Math.abs(result.rate - 1.1 * (1 / 1.25)) < 1e-12);
  assert.equal(result.source, "oanda_v20:EUR_USD,GBP_USD:midpoint");
  assert.equal(calls.length, 3);
});

test("historical candle conversion works with token only (account ID not required)", async () => {
  delete process.env.OANDA_ACCOUNT_ID;
  const calls = installFetch((url) => {
    assert.ok(url.startsWith(`${BASE_URL}/v3/instruments/EUR_USD/candles?`));
    assert.ok(!url.includes("/accounts/"));
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get("price"), "M");
    assert.equal(parsed.searchParams.get("granularity"), "S5");
    assert.equal(parsed.searchParams.get("count"), "1");
    assert.equal(parsed.searchParams.get("from"), HISTORICAL_AT);
    return jsonResponse(candleBody(HISTORICAL_CANDLE, "1.085"));
  });
  const result = await resolveServerConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at: new Date(HISTORICAL_AT),
    now: new Date(NOW),
  });
  assert.equal(result.status, "VALID");
  assert.equal(result.rate, 1.085);
  assert.equal(result.timestamp, HISTORICAL_CANDLE);
  assert.equal(result.source, "oanda_v20:EUR_USD:midpoint");
  assert.equal(calls.length, 1);
});

test("historical candle conversion supports the inverse instrument", async () => {
  delete process.env.OANDA_ACCOUNT_ID;
  installFetch((url) => {
    if (url.includes("/v3/instruments/USD_EUR/candles?")) return jsonResponse({ candles: [] });
    assert.ok(url.includes("/v3/instruments/EUR_USD/candles?"));
    return jsonResponse(candleBody(HISTORICAL_CANDLE, "1.085"));
  });
  const result = await resolveServerConversionRate({
    fromCurrency: "USD",
    toCurrency: "EUR",
    at: new Date(HISTORICAL_AT),
    now: new Date(NOW),
  });
  assert.equal(result.status, "VALID");
  assert.ok(Math.abs(result.rate - 1 / 1.085) < 1e-12);
  assert.equal(result.source, "oanda_v20:EUR_USD:midpoint");
});

test("live stale and future timestamps are rejected fail-closed", async () => {
  installFetch(() => jsonResponse(priceBody("EUR_USD", "1.09", "1.11", "2026-12-14T11:40:00.000Z")));
  const stale = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(stale.status, "STALE_RATE");
  assert.equal(stale.rate, null);
  assert.match(stale.reason, /stale/i);

  installFetch(() => jsonResponse(priceBody("EUR_USD", "1.09", "1.11", "2026-12-14T12:05:00.000Z")));
  const future = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(future.status, "STALE_RATE");
  assert.equal(future.rate, null);
  assert.match(future.reason, /future/i);
});

test("historical stale and future candle timestamps are rejected", async () => {
  delete process.env.OANDA_ACCOUNT_ID;
  installFetch(() => jsonResponse(candleBody("2026-06-15T14:00:00.000Z", "1.085")));
  const stale = await resolveServerConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at: new Date(HISTORICAL_AT),
    now: new Date(NOW),
  });
  assert.equal(stale.status, "STALE_RATE");
  assert.equal(stale.rate, null);
  assert.match(stale.reason, /stale/i);

  installFetch(() => jsonResponse(candleBody("2026-06-15T14:30:30.000Z", "1.085")));
  const future = await resolveServerConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at: new Date(HISTORICAL_AT),
    now: new Date(NOW),
  });
  assert.equal(future.status, "STALE_RATE");
  assert.equal(future.rate, null);
  assert.match(future.reason, /newer than the requested historical time/i);
});

test("provider auth failure and rate limiting surface as PROVIDER_UNAVAILABLE", async () => {
  installFetch(() => jsonResponse({ error: "unauthorized" }, 401));
  const unauthorized = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(unauthorized.status, "PROVIDER_UNAVAILABLE");
  assert.equal(unauthorized.rate, null);
  assert.match(unauthorized.reason, /401/);
  assert.match(unauthorized.reason, /Unable to obtain a EUR-to-USD conversion rate/);

  installFetch(() => jsonResponse({ error: "rate limited" }, 429));
  const limited = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(limited.status, "PROVIDER_UNAVAILABLE");
  assert.equal(limited.rate, null);
  assert.match(limited.reason, /429/);
});

test("provider outage and timeout fail closed as PROVIDER_UNAVAILABLE", async () => {
  installFetch(() => { throw new TypeError("fetch failed"); });
  const outage = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(outage.status, "PROVIDER_UNAVAILABLE");
  assert.equal(outage.rate, null);
  assert.match(outage.reason, /fetch failed/);

  installFetch((_url, init) => {
    assert.ok(init.signal instanceof AbortSignal);
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  });
  const timeout = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(timeout.status, "PROVIDER_UNAVAILABLE");
  assert.equal(timeout.rate, null);
  assert.match(timeout.reason, /timeout/i);
});

test("malformed response and missing price data fail closed", async () => {
  installFetch(() => jsonResponse("not-json"));
  const malformed = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(malformed.status, "PROVIDER_UNAVAILABLE");
  assert.equal(malformed.rate, null);

  installFetch(() => jsonResponse({ prices: [] }));
  const missing = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(missing.status, "PROVIDER_UNAVAILABLE");
  assert.equal(missing.rate, null);
  assert.match(missing.reason, /no live price/i);

  installFetch(() => jsonResponse(priceBody("EUR_USD", "not-a-number", "still-not-a-number")));
  const invalid = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(invalid.status, "PROVIDER_UNAVAILABLE");
  assert.equal(invalid.rate, null);
  assert.match(invalid.reason, /invalid EUR\/USD rate/i);
});

test("missing completed candle fails closed", async () => {
  delete process.env.OANDA_ACCOUNT_ID;
  installFetch(() => jsonResponse({ candles: [{ time: HISTORICAL_CANDLE, complete: false, mid: { c: "1.085" } }] }));
  const result = await resolveServerConversionRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
    at: new Date(HISTORICAL_AT),
    now: new Date(NOW),
  });
  assert.equal(result.status, "PROVIDER_UNAVAILABLE");
  assert.equal(result.rate, null);
  assert.match(result.reason, /no completed 5-second candle/i);
});

test("configuration requirements are explicit: token for all calls, account ID only for live pricing", async () => {
  delete process.env.OANDA_API_TOKEN;
  let calls = installFetch(() => { throw new Error("fetch must not be called"); });
  const noToken = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(noToken.status, "PROVIDER_UNAVAILABLE");
  assert.match(noToken.reason, /OANDA_API_TOKEN must be configured/);
  assert.equal(calls.length, 0);

  process.env.OANDA_API_TOKEN = "test-oanda-token";
  delete process.env.OANDA_ACCOUNT_ID;
  calls = installFetch(() => { throw new Error("fetch must not be called"); });
  const noAccount = await resolveServerConversionRate({ fromCurrency: "EUR", toCurrency: "USD", now: new Date(NOW) });
  assert.equal(noAccount.status, "PROVIDER_UNAVAILABLE");
  assert.match(noAccount.reason, /OANDA_ACCOUNT_ID must be configured/);
  assert.equal(calls.length, 0);

  await assert.rejects(() => getOandaPairPrice("EURUSD"), /OANDA_ACCOUNT_ID must be configured/);
});

test("conversion provenance is carried into the financial calculation snapshot", async () => {
  installFetch((url) => {
    assert.ok(url.includes("instruments=USD_EUR"));
    return jsonResponse(priceBody("USD_EUR", "0.89", "0.91"));
  });
  const conversion = await resolveServerConversionRate({ fromCurrency: "USD", toCurrency: "EUR", now: new Date(NOW) });
  assert.equal(conversion.status, "VALID");
  assert.equal(conversion.rate, 0.9);

  const result = evaluateTradeFinancials({
    symbol: "AAPL",
    side: "long",
    entryPrice: 100,
    stopLoss: 95,
    takeProfit: 110,
    exitPrice: 105,
    quantity: 10,
    accountCurrency: "EUR",
    accountBalance: 10000,
    quoteToAccountRate: conversion.rate,
    conversionSource: conversion.source,
    conversionTimestamp: conversion.timestamp,
    fees: 2,
  });
  assert.equal(result.status, FINANCIAL_STATUS.VALID);
  assert.equal(result.riskAmount.value, 47); // 5 * 10 shares * 0.9 + 2 fees
  assert.equal(result.rewardAmount.value, 90);
  assert.equal(result.pnl.value, 43);
  assert.equal(result.riskVerifiable, true);
  const snapshot = result.snapshot;
  assert.equal(snapshot.quoteToAccountRate, 0.9);
  assert.equal(snapshot.conversionSource, "oanda_v20:USD_EUR:midpoint");
  assert.equal(snapshot.conversionTimestamp, FRESH);
});

test("conversion failure cannot produce verified risk or an ACCEPT verdict", async () => {
  installFetch(() => jsonResponse({ error: "unauthorized" }, 401));
  const conversion = await resolveServerConversionRate({ fromCurrency: "USD", toCurrency: "EUR", now: new Date(NOW) });
  assert.equal(conversion.status, "PROVIDER_UNAVAILABLE");
  assert.equal(conversion.rate, null);

  const result = evaluateTradeFinancials({
    symbol: "AAPL",
    side: "long",
    entryPrice: 100,
    stopLoss: 95,
    takeProfit: 110,
    quantity: 10,
    accountCurrency: "EUR",
    accountBalance: 10000,
    quoteToAccountRate: null,
    conversionSource: null,
    conversionTimestamp: null,
    fees: 2,
  });
  assert.equal(result.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(result.riskVerifiable, false);
  assert.equal(result.riskAmount.value, null);
  assert.equal(result.riskAmount.status, FINANCIAL_STATUS.MISSING_CONVERSION_RATE);

  const classification = classifyUnavailableFinancial(FINANCIAL_STATUS.MISSING_CONVERSION_RATE);
  assert.equal(classification, RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL);
  const triggered = [{
    metric: "risk_per_trade",
    consequence: "BLOCK_TRADE",
    classification,
  }];
  const verdict = deriveVerdict(triggered);
  assert.equal(verdict, "UNVERIFIED");
  assert.equal(getSubmissionDisposition(verdict), "blocked");
});
