import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { TraderNotesShell } from "@/components/trader-notes/trader-notes-shell";
import { WorkspaceNotFound } from "@/components/trader-notes/workspace-not-found";
import { WorkspaceView } from "@/components/trader-notes/workspace-view";
import { auth } from "@/lib/auth/server";
import {
  getTraderWorkspace,
  listTraderWorkspacePages,
  listTraderWorkspaces,
} from "@/lib/db/notes";
import { mapWorkspacePageRow, mapWorkspaceRow } from "@/lib/trader-notes-server";

export const metadata: Metadata = {
  title: "Workspace — Trader Notes — EdgePro",
  description: "A Trader Notes workspace.",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  await connection();
  const { workspaceId } = await params;
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/sign-in");

  const userId = session.user.id;
  const isRealId = UUID_PATTERN.test(workspaceId);

  const [rows, workspaceRow, pageRows] = await Promise.all([
    listTraderWorkspaces(userId),
    isRealId ? getTraderWorkspace(userId, workspaceId) : Promise.resolve(null),
    isRealId ? listTraderWorkspacePages(userId, workspaceId) : Promise.resolve([]),
  ]);

  const workspaces = rows.map(mapWorkspaceRow);

  return (
    <TraderNotesShell
      workspaces={workspaces}
      user={{ name: session.user.name ?? null, email: session.user.email }}
      activeWorkspaceId={workspaceId}
    >
      {workspaceRow ? (
        <WorkspaceView
          workspace={mapWorkspaceRow(workspaceRow)}
          pages={pageRows.map(mapWorkspacePageRow)}
        />
      ) : (
        <WorkspaceNotFound />
      )}
    </TraderNotesShell>
  );
}
