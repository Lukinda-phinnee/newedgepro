"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CreateWorkspaceDialog } from "@/components/trader-notes/create-workspace-dialog";
import { TraderNotesHeader } from "@/components/trader-notes/trader-notes-header";
import { TraderNotesSidebar } from "@/components/trader-notes/trader-notes-sidebar";
import {
  TraderNotesUiContext,
  type TraderNotesUiContextValue,
} from "@/components/trader-notes/trader-notes-ui-context";
import type { TraderNotesUser, TraderWorkspaceSummary } from "@/components/trader-notes/types";
import type { PageMenuItem } from "@/components/trader-notes/workspace-item-menu";

export function TraderNotesShell({
  workspaces,
  user,
  activeWorkspaceId,
  activePage,
  searchable = false,
  children,
}: {
  workspaces: TraderWorkspaceSummary[];
  user: TraderNotesUser;
  activeWorkspaceId?: string;
  activePage?: PageMenuItem;
  searchable?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const openCreateWorkspace = useCallback(() => {
    setMobileOpen(false);
    setCreateOpen(true);
  }, []);

  const contextValue = useMemo<TraderNotesUiContextValue>(
    () => ({ openCreateWorkspace, searchQuery, setSearchQuery }),
    [openCreateWorkspace, searchQuery],
  );

  const activeWorkspace = activeWorkspaceId
    ? workspaces.find((workspace) => workspace.id === activeWorkspaceId)
    : undefined;

  return (
    <TraderNotesUiContext.Provider value={contextValue}>
      <div className="apple-ui tn-scope flex h-dvh w-full overflow-hidden bg-[var(--tn-canvas)] text-[var(--tn-text)]">
        {mobileOpen && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="tn-overlay fixed inset-0 z-40 lg:hidden"
          />
        )}

        <TraderNotesSidebar
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          query={searchable ? searchQuery : ""}
          user={user}
          onToggleCollapsed={() => setCollapsed((value) => !value)}
          onCloseMobile={() => setMobileOpen(false)}
          onCreateWorkspace={openCreateWorkspace}
        />

        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <TraderNotesHeader
            user={user}
            activeWorkspace={activeWorkspace}
            activePage={activePage}
            searchable={searchable}
            query={searchQuery}
            onQueryChange={setSearchQuery}
            onOpenMenu={() => setMobileOpen(true)}
          />
          <main id="trader-notes-main" className="min-h-0 flex-1 overflow-y-auto">
            {children}
          </main>
        </div>

        <CreateWorkspaceDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={(workspaceId) => {
            router.push(`/trader-notes/workspace/${workspaceId}`);
          }}
        />
      </div>
    </TraderNotesUiContext.Provider>
  );
}
