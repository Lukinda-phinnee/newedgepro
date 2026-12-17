import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import {
  getTradingAccountById,
  updateTradingAccount,
  deleteTradingAccount,
} from "@/lib/db/accounts";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const updateAccountSchema = z.object({
  name: z.string().trim().max(100).optional(),
  brokerName: z.string().trim().max(100).nullable().optional(),
  accountNumber: z.string().trim().max(50).nullable().optional(),
  currentBalance: z.number().finite().nonnegative().optional(),
  status: z.enum(["active", "paused", "passed", "breached", "archived"]).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  maxDailyLossPercent: z.number().finite().min(0.01).max(100).optional(),
  maxDrawdownPercent: z.number().finite().min(0.01).max(100).optional(),
  profitTargetPercent: z.number().finite().min(0.01).max(1000).optional(),
  maxTradesPerDay: z.number().int().positive().max(1000).optional(),
  riskPerTradePercent: z.number().finite().min(0.01).max(100).optional(),
});

export const GET = withApiRequestContext("/api/accounts/[id]", async (
  _request: Request,
  _requestContext,
  routeContext,
) => {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "get_account", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    const account = await getTradingAccountById(session.user.id, id);
    if (!account) {
      logApiEvent({ level: "warn", operation: "get_account", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", accountId: id });
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    return NextResponse.json({ account });
  } catch (error) {
    logApiEvent({ level: "error", operation: "get_account", outcome: "error", status: 500, error });
    return NextResponse.json({ error: "Failed to get account details." }, { status: 500 });
  }
});

export const PATCH = withApiRequestContext("/api/accounts/[id]", async (
  request: Request,
  _requestContext,
  routeContext,
) => {
  let accountIdForLog: string | null = null;
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "update_account", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    accountIdForLog = id;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      logApiEvent({ level: "warn", operation: "update_account", outcome: "invalid_json", status: 400, errorCategory: "VALIDATION_ERROR", accountId: id });
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateAccountSchema.safeParse(body);
    if (!parsed.success) {
      logApiEvent({ level: "warn", operation: "update_account", outcome: "invalid_input", status: 400, errorCategory: "VALIDATION_ERROR", accountId: id });
      return NextResponse.json(
        { error: "Invalid account parameters." },
        { status: 400 },
      );
    }

    const updated = await updateTradingAccount(session.user.id, id, parsed.data);
    if (!updated) {
      logApiEvent({ level: "warn", operation: "update_account", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", accountId: id });
      return NextResponse.json({ error: "Account not found or update failed." }, { status: 404 });
    }

    const balanceChanged = parsed.data.currentBalance !== undefined;
    logApiEvent({
      level: "info",
      operation: balanceChanged ? "adjust_account_balance" : "update_account",
      outcome: balanceChanged ? "balance_updated" : "updated",
      status: 200,
      accountId: id,
    });
    return NextResponse.json({ account: updated });
  } catch (error) {
    logApiEvent({ level: "error", operation: "update_account", outcome: "error", status: 500, error, accountId: accountIdForLog });
    return NextResponse.json({ error: "Failed to update account." }, { status: 500 });
  }
});

export const DELETE = withApiRequestContext("/api/accounts/[id]", async (
  _request: Request,
  _requestContext,
  routeContext,
) => {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "delete_account", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }

    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    const deleted = await deleteTradingAccount(session.user.id, id);
    if (!deleted) {
      logApiEvent({ level: "warn", operation: "delete_account", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", accountId: id });
      return NextResponse.json({ error: "Account not found or already deleted." }, { status: 404 });
    }

    logApiEvent({ level: "info", operation: "delete_account", outcome: "deleted", status: 200, accountId: id });
    return NextResponse.json({ success: true });
  } catch (error) {
    logApiEvent({ level: "error", operation: "delete_account", outcome: "error", status: 500, error });
    return NextResponse.json({ error: "Failed to delete account." }, { status: 500 });
  }
});
