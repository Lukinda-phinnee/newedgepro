import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { resetTradingAccountBalance } from "@/lib/db/accounts";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const resetSchema = z.object({
  newBalance: z.number().finite().positive().optional(),
});

export const POST = withApiRequestContext("/api/accounts/[id]/reset", async (
  request: Request,
  _requestContext,
  routeContext,
) => {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "reset_account_balance", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    let newBalance: number | undefined;

    try {
      const text = await request.text();
      if (text) {
        const body = JSON.parse(text);
        const parsed = resetSchema.safeParse(body);
        if (parsed.success) {
          newBalance = parsed.data.newBalance;
        }
      }
    } catch {
      // If no body provided, defaults to starting balance
    }

    const updated = await resetTradingAccountBalance(session.user.id, id, newBalance);
    if (!updated) {
      logApiEvent({ level: "warn", operation: "reset_account_balance", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", accountId: id });
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    logApiEvent({ level: "info", operation: "reset_account_balance", outcome: "balance_reset", status: 200, accountId: id });
    return NextResponse.json({ account: updated });
  } catch (error) {
    logApiEvent({ level: "error", operation: "reset_account_balance", outcome: "error", status: 500, error });
    return NextResponse.json({ error: "Failed to reset balance." }, { status: 500 });
  }
});
