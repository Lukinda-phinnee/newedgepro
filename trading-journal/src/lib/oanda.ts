import "server-only";

const OANDA_CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"]);
const API_BASE = process.env.OANDA_ENVIRONMENT === "practice"
  ? "https://api-fxpractice.oanda.com"
  : "https://api-fxtrade.oanda.com";

type OandaPrice = { bids?: Array<{ price: string }>; asks?: Array<{ price: string }> };

function apiToken() {
  const token = process.env.OANDA_API_TOKEN;
  if (!token) throw new Error("OANDA_API_TOKEN must be configured on the server.");
  return token;
}

function accountId() {
  const accountId = process.env.OANDA_ACCOUNT_ID;
  if (!accountId) throw new Error("OANDA_ACCOUNT_ID must be configured on the server for live OANDA pricing.");
  return accountId;
}

async function getJson<T>(path: string): Promise<T> {
  const token = apiToken();
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`OANDA request failed (${response.status}). Check API access, account ID, and provider availability.`);
  return response.json() as Promise<T>;
}

function instrument(base: string, quote: string) { return `${base}_${quote}`; }

/** Retrieves an executable-side midpoint for the requested currency conversion. */
export async function getOandaConversionRate(from: string, to: string, at?: string) {
  const source = from.toUpperCase();
  const target = to.toUpperCase();
  if (!OANDA_CURRENCIES.has(source) || !OANDA_CURRENCIES.has(target)) throw new Error("OANDA conversion supports USD, EUR, GBP, JPY, CHF, CAD, AUD, and NZD.");
  if (source === target) return { rate: 1, source: "oanda_v20", timestamp: new Date().toISOString(), instruments: [] as string[] };

  const legs = source === "USD" || target === "USD"
    ? [[source, target]]
    : [[source, "USD"], ["USD", target]];
  let rate = 1;
  let latestTimestamp = "";
  const used: string[] = [];

  for (const [base, quote] of legs) {
    let value: number;
    let timestamp: string;
    let usedInstrument: string;
    if (at) {
      const direct = instrument(base, quote);
      const inverse = instrument(quote, base);
      const tryCandle = async (name: string) => {
        const params = new URLSearchParams({ price: "M", granularity: "S5", count: "1", from: at });
        const data = await getJson<{ candles?: Array<{ time: string; mid?: { c?: string }; complete?: boolean }> }>(`/v3/instruments/${name}/candles?${params}`);
        const candle = data.candles?.find((item) => item.mid?.c && item.complete !== false);
        if (!candle) return null;
        return { value: Number(candle.mid!.c), timestamp: candle.time };
      };
      const directCandle = await tryCandle(direct);
      const found = directCandle ?? (await tryCandle(inverse));
      if (!found) throw new Error(`OANDA has no completed 5-second candle for ${base}/${quote} at ${at}.`);
      value = directCandle ? found.value : 1 / found.value;
      timestamp = found.timestamp;
      usedInstrument = directCandle ? direct : inverse;
    } else {
      const account = accountId();
      const direct = instrument(base, quote);
      const inverse = instrument(quote, base);
      const fetchPrice = async (name: string) => {
        const data = await getJson<{ prices?: Array<OandaPrice & { instrument: string; time: string }> }>(`/v3/accounts/${encodeURIComponent(account)}/pricing?instruments=${name}`);
        return data.prices?.find((item) => item.instrument === name && item.bids?.[0]?.price && item.asks?.[0]?.price);
      };
      let selected: (OandaPrice & { instrument: string; time: string }) | undefined;
      try { selected = await fetchPrice(direct); } catch { selected = undefined; }
      if (!selected) selected = await fetchPrice(inverse);
      if (!selected) throw new Error(`OANDA returned no live price for ${base}/${quote}.`);
      const midpoint = (Number(selected.bids![0].price) + Number(selected.asks![0].price)) / 2;
      value = selected.instrument === direct ? midpoint : 1 / midpoint;
      timestamp = selected.time;
      usedInstrument = selected.instrument;
    }
    if (!Number.isFinite(value) || value <= 0) throw new Error(`OANDA returned an invalid ${base}/${quote} rate.`);
    rate *= value;
    latestTimestamp = !latestTimestamp || timestamp > latestTimestamp ? timestamp : latestTimestamp;
    used.push(usedInstrument);
  }
  return { rate, source: "oanda_v20", timestamp: latestTimestamp || new Date().toISOString(), instruments: used };
}

export async function getOandaPairPrice(pair: string) {
  const normalized = pair.toUpperCase().replace(/[^A-Z]/g, "");
  const base = normalized.slice(0, 3);
  const quote = normalized.slice(3, 6);
  if (normalized.length !== 6 || !OANDA_CURRENCIES.has(base) || !OANDA_CURRENCIES.has(quote) || base === quote) throw new Error("Provide a supported six-letter Forex pair, such as EURUSD.");
  const account = accountId();
  const instrumentName = instrument(base, quote);
  const data = await getJson<{ prices?: Array<OandaPrice & { instrument: string; time: string }> }>(`/v3/accounts/${encodeURIComponent(account)}/pricing?instruments=${instrumentName}`);
  const quoteData = data.prices?.find((item) => item.instrument === instrumentName);
  const bid = Number(quoteData?.bids?.[0]?.price);
  const ask = Number(quoteData?.asks?.[0]?.price);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || !quoteData?.time) throw new Error(`OANDA returned no live price for ${normalized}.`);
  return { provider: "OANDA", instrument: normalized, bid, ask, midpoint: (bid + ask) / 2, timestamp: quoteData.time };
}
