import { connection, NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { resolveServerConversionRate } from "@/lib/fx/oanda-provider";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const CURRENCY = /^[A-Z]{3}$/;

/**
 * Server-side FX rate lookup for the trade form preview. The engine remains
 * provider-agnostic; this route exposes the same provider/provenance resolution
 * that POST /api/trades uses so the preview never invents or trusts a rate.
 */
export const GET = withApiRequestContext("/api/fx/rate", async (request: NextRequest) => {
  await connection();
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "fx_rate_lookup", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { searchParams } = new URL(request.url);
    const from = (searchParams.get("from") ?? "").trim().toUpperCase();
    const to = (searchParams.get("to") ?? "").trim().toUpperCase();
    const at = searchParams.get("at");
    if (!CURRENCY.test(from) || !CURRENCY.test(to)) {
      return NextResponse.json(
        { status: "INVALID_INPUT", rate: null, source: null, timestamp: null, reason: "Both currencies must be three-letter codes." },
        { status: 400 },
      );
    }
    let atDate: Date | null = null;
    if (at) {
      const parsed = new Date(at);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json(
          { status: "INVALID_INPUT", rate: null, source: null, timestamp: null, reason: "The requested conversion timestamp is invalid." },
          { status: 400 },
        );
      }
      atDate = parsed;
    }
    const result = await resolveServerConversionRate({ fromCurrency: from, toCurrency: to, at: atDate });
    logApiEvent({
      level: result.status === "VALID" ? "info" : "warn",
      operation: "fx_rate_lookup",
      outcome: result.status.toLowerCase(),
      status: result.status === "VALID" ? 200 : 200,
      errorCategory: result.status === "VALID" ? null : "PROVIDER_ERROR",
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    logApiEvent({ level: "error", operation: "fx_rate_lookup", outcome: "error", status: 500, error });
    return NextResponse.json(
      { status: "PROVIDER_UNAVAILABLE", rate: null, source: null, timestamp: null, reason: "Unable to resolve the conversion rate." },
      { status: 200 },
    );
  }
});
