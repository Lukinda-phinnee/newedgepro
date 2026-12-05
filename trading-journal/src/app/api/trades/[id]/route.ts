import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { updateTrade, deleteTrade } from "@/lib/db/trades";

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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const parsed = reviewUpdateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: { code: "INVALID_REVIEW_UPDATE", message: "Trade execution fields can only be changed through a guarded trade submission; this endpoint accepts review fields only." } }, { status: 400 });
    }

    const updated = await updateTrade(id, session.user.id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    return NextResponse.json({ trade: updated });
  } catch (error) {
    console.error("PATCH /api/trades/[id] error:", error);
    return NextResponse.json(
      { error: "Failed to update trade" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { data: session } = await auth.getSession();
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const deleted = await deleteTrade(id, session.user.id);
    if (!deleted) {
      return NextResponse.json({ error: "Trade not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/trades/[id] error:", error);
    return NextResponse.json(
      { error: "Failed to delete trade" },
      { status: 500 },
    );
  }
}
