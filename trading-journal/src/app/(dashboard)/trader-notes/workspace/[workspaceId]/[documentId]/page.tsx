import { redirect } from "next/navigation";
import { connection } from "next/server";
import { TraderNotesShell } from "@/components/trader-notes/trader-notes-shell";
import { WorkspaceDocumentView, type WorkspaceDocument } from "@/components/trader-notes/workspace-document-view";
import { auth } from "@/lib/auth/server";
import { getNoteDocument, getTraderWorkspace, listNoteDocuments, listTraderWorkspaces } from "@/lib/db/notes";
import { mapWorkspaceRow } from "@/lib/trader-notes-server";

export const instant = false;

export default async function DocumentPage({ params }: { params: Promise<{ workspaceId: string; documentId: string }> }) {
  await connection();
  const { workspaceId, documentId } = await params;
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/sign-in");
  const [rows, workspace, document, pages] = await Promise.all([
    listTraderWorkspaces(session.user.id),
    getTraderWorkspace(session.user.id, workspaceId),
    getNoteDocument(session.user.id, documentId),
    listNoteDocuments(session.user.id, workspaceId),
  ]);
  const workspaces = rows.map(mapWorkspaceRow);
  const matchingDocument = document?.workspaceId === workspaceId ? document as unknown as WorkspaceDocument : null;
  return <TraderNotesShell workspaces={workspaces} user={{ name: session.user.name ?? null, email: session.user.email }} activeWorkspaceId={workspaceId} activePage={matchingDocument ? { id: matchingDocument.id, workspaceId, title: matchingDocument.title } : undefined}>
    {workspace && matchingDocument ? <WorkspaceDocumentView document={matchingDocument} pages={pages.map((page) => ({ id: page.id, title: page.title }))} /> : <div className="p-10 text-sm text-muted-foreground">Page not found.</div>}
  </TraderNotesShell>;
}
