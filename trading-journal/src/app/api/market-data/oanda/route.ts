import { connection, NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/server";
import { getOandaPairPrice } from "@/lib/oanda";

export async function GET(request: NextRequest) {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const pair = request.nextUrl.searchParams.get("pair") ?? "";
    return NextResponse.json(await getOandaPairPrice(pair), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "OANDA quote unavailable." }, { status: 422 });
  }
}
