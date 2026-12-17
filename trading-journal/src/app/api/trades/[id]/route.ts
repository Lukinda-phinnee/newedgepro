import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { updateTrade, deleteTrade } from "@/lib/db/trades";
import { logApiEvent, withApiRequestContext } from "@/lib/observability-server";

const reviewUpdateSchema = z.object({
  reviewStatus: z.enum(["unreviewed", "reviewed", "flagged"]).optional(),
  reviewedAt: z.string().datetime({ offset: true }).nullable().optional(),
  strategy: z.string().max(100).nullable().optional(),
  executionGrade: z.enum(["A+", "A", "B", "C", "D", "F"]).nullable().optional(),
  reviewRating: z.number().int().min(1).max(5).nullable().optional(),
  followedRules: z.enum(["yes", "partial", "no"]).nullable().optional(),
  mistakeTags: z.array(z.string().max(80)).max(30).nullable().optional(),
  whatWentWell: z.string().max(10000).nullable().optional(),
  whatToImprove: z.string().max(10000).nullable().optional(),
  lessonsLearned: z.string().max(10000).nullable().optional(),
  reviewNotes: z.string().max(10000).nullable().optional(),
  tradeManagement: z.string().max(10000).nullable().optional(),
  screenshots: z.array(z.string().max(2_000_000)).max(10).nullable().optional(),
  screenshotTitles: z.array(z.string().max(200)).max(10).nullable().optional(),
  entryConfluences: z.array(z.string().max(100)).max(30).nullable().optional(),
  entryEmotion: z.string().max(60).nullable().optional(),
  exitEmotion: z.string().max(60).nullable().optional(),
}).strict();

export const PATCH = withApiRequestContext("/api/trades/[id]", async (
  request: NextRequest,
  _context,
  routeContext,
) => {
  let tradeIdForLog: string | null = null;
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "update_trade_review", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    tradeIdForLog = id;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      logApiEvent({ level: "warn", operation: "update_trade_review", outcome: "invalid_json", status: 400, errorCategory: "VALIDATION_ERROR", tradeId: id });
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }
    const parsed = reviewUpdateSchema.safeParse(body);
    if (!parsed.success) {
      logApiEvent({ level: "warn", operation: "update_trade_review", outcome: "invalid_input", status: 400, errorCategory: "VALIDATION_ERROR", tradeId: id });
      return NextResponse.json({ error: { code: "INVALID_REVIEW_UPDATE", message: "Trade execution fields can only be changed through a guarded trade submission; this endpoint accepts review fields only." } }, { status: 400 });
    }

    const updated = await updateTrade(id, session.user.id, parsed.data);
    if (!updated) {
      logApiEvent({ level: "warn", operation: "update_trade_review", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", tradeId: id });
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    logApiEvent({ level: "info", operation: "update_trade_review", outcome: "updated", status: 200, tradeId: id });
    return NextResponse.json({ trade: updated });
  } catch (error) {
    logApiEvent({ level: "error", operation: "update_trade_review", outcome: "error", status: 500, error, tradeId: tradeIdForLog });
    return NextResponse.json(
      { error: "Failed to update trade" },
      { status: 500 },
    );
  }
});

export const DELETE = withApiRequestContext("/api/trades/[id]", async (
  _request: NextRequest,
  _context,
  routeContext,
) => {
  let tradeIdForLog: string | null = null;
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      logApiEvent({ level: "warn", operation: "delete_trade", outcome: "unauthorized", status: 401, errorCategory: "AUTH_ERROR" });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await (routeContext as { params: Promise<{ id: string }> }).params;
    tradeIdForLog = id;
    const deleted = await deleteTrade(id, session.user.id);
    if (!deleted) {
      logApiEvent({ level: "warn", operation: "delete_trade", outcome: "not_found", status: 404, errorCategory: "NOT_FOUND", tradeId: id });
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    logApiEvent({ level: "info", operation: "delete_trade", outcome: "deleted", status: 200, tradeId: id });
    return NextResponse.json({ success: true });
  } catch (error) {
    logApiEvent({ level: "error", operation: "delete_trade", outcome: "error", status: 500, error, tradeId: tradeIdForLog });
    return NextResponse.json(
      { error: "Failed to delete trade" },
      { status: 500 },
    );
  }
});
