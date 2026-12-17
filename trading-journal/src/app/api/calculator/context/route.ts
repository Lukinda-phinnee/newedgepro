import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { sql } from "@/lib/db";
import { getTradingAccountById } from "@/lib/db/accounts";
import { getRuleEngineStatus } from "@/lib/db/rules";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

/**
 * Read-only context for the header trade calculator: the selected account's
 * fresh balance/metrics, its effective active rules and the verified risk
 * currently committed by open trades. Nothing here creates a trade or mutates
 * governance state.
 */
export const GET = withApiRequestContext("/api/calculator/context", async (request: Request) => {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "calculator_context", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Please sign in to use the trade calculator." }, { status: 401 });
    }

    const url = new URL(request.url);
    const accountId = url.searchParams.get("accountId")?.trim() ?? "";
    if (!accountId) {
      return NextResponse.json({ error: { code: "ACCOUNT_REQUIRED", message: "An accountId query parameter is required." } }, { status: 400 });
    }

    const account = await getTradingAccountById(session.user.id, accountId);
    if (!account) {
      return NextResponse.json({ error: { code: "ACCOUNT_NOT_FOUND", message: "Trading account not found." } }, { status: 404 });
    }

    const [ruleStatus, exposureRows] = await Promise.all([
      getRuleEngineStatus(session.user.id, accountId),
      sql`
        SELECT
          COUNT(*)::int AS trades_count,
          COALESCE(SUM(CASE WHEN risk_amount IS NOT NULL THEN risk_amount ELSE 0 END), 0)::text AS total_risk_amount,
          COUNT(*) FILTER (WHERE risk_amount IS NULL)::int AS unverified_count
        FROM trades
        WHERE user_id = ${session.user.id}
          AND account_id = ${accountId}
          AND status = 'open'
      `,
    ]);

    const exposureRow = exposureRows[0] ?? {};
    const totalRiskAmount = Number(exposureRow.total_risk_amount ?? 0);
    const unverifiedCount = Number(exposureRow.unverified_count ?? 0);
    const tradesCount = Number(exposureRow.trades_count ?? 0);
    if (!Number.isFinite(totalRiskAmount) || totalRiskAmount < 0 || !Number.isFinite(unverifiedCount) || !Number.isFinite(tradesCount)) {
      logApiEvent({ level: "error", operation: "calculator_context", outcome: "invalid_exposure", status: 500, accountId });
      return NextResponse.json(
        { error: { code: "EXPOSURE_UNAVAILABLE", message: "Open exposure could not be read reliably." } },
        { status: 500 },
      );
    }

    logApiEvent({ level: "info", operation: "calculator_context", outcome: "success", status: 200, accountId });
    return NextResponse.json({
      accountId,
      account,
      ruleStatus,
      openExposure: {
        tradesCount,
        totalRiskAmount,
        unverifiedCount,
        source: "open_trades.risk_amount",
      },
      serverTime: new Date().toISOString(),
    });
  } catch (error) {
    logApiEvent({ level: "error", operation: "calculator_context", outcome: "error", status: 500, error });
    return NextResponse.json(
      { error: { code: "CALCULATOR_CONTEXT_FAILED", message: "We couldn’t load the account rules and exposure for the calculator." } },
      { status: 500 },
    );
  }
});
