import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/lib/auth/server";
import { getUserTradingAccounts } from "@/lib/db/accounts";
import { getUserTradesForView } from "@/lib/db/trades";
import { TradeLogView } from "@/components/trade-log/trade-log-view";

export const metadata: Metadata = {
  title: "Trade Log — EdgePro",
  description:
    "Review daily performance, track your executions on a visual calendar with weekly metrics, and manage your trades.",
};


export default async function TradeLogPage() {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/sign-in");

  const accounts = await getUserTradingAccounts(session.user.id);
  if (accounts.length === 0) redirect("/onboarding");

  const defaultAccount = accounts.find((a) => a.isDefault) || accounts[0];
  const trades = await getUserTradesForView(session.user.id, defaultAccount.id);

  return <TradeLogView initialTrades={trades} />;
}
