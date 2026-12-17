import "server-only";
import { getOandaConversionRate } from "@/lib/oanda";
import { resolveConversionRate } from "@/lib/fx-conversion.mjs";

/**
 * OANDA-backed FX rate provider. The financial engine never talks to a
 * specific vendor; server routes resolve rates through this provider and pass
 * the verified rate + provenance into the engine.
 */
export const oandaFxProvider = {
  name: "oanda_v20",
  async getRate({ from, to, at }: { from: string; to: string; at: Date | null }) {
    const quote = await getOandaConversionRate(from, to, at ? at.toISOString() : undefined);
    const legs = quote.instruments.join(",");
    return {
      rate: quote.rate,
      timestamp: quote.timestamp,
      source: `oanda_v20${legs ? `:${legs}:midpoint` : ""}`,
      instruments: quote.instruments,
    };
  },
};

export async function resolveServerConversionRate({
  fromCurrency,
  toCurrency,
  at = null,
  now = new Date(),
  maxAgeMs,
  maxLagMs,
}: {
  fromCurrency: string;
  toCurrency: string;
  at?: string | Date | null;
  now?: Date;
  maxAgeMs?: number;
  maxLagMs?: number;
}) {
  return resolveConversionRate({
    fromCurrency,
    toCurrency,
    at,
    now,
    provider: oandaFxProvider,
    maxAgeMs,
    maxLagMs,
  });
}
