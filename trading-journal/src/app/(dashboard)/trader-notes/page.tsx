import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { TraderNotesShell } from "@/components/trader-notes/trader-notes-shell";
import { WorkspaceOverview } from "@/components/trader-notes/workspace-overview";
import { auth } from "@/lib/auth/server";
import { listTraderWorkspaces } from "@/lib/db/notes";
import { mapWorkspaceRow } from "@/lib/trader-notes-server";

export const metadata: Metadata = {
  title: "Trader Notes — EdgePro",
  description: "A Loop-inspired workspace for trading plans, reviews and notes.",
};

export default async function TraderNotesPage() {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/sign-in");

  const rows = await listTraderWorkspaces(session.user.id);
  const workspaces = rows.map(mapWorkspaceRow);

  return (
    <TraderNotesShell
      workspaces={workspaces}
      user={{ name: session.user.name ?? null, email: session.user.email }}
      searchable
    >
      <WorkspaceOverview workspaces={workspaces} />
    </TraderNotesShell>
  );
}
