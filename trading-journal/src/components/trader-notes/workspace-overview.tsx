"use client";

import { FolderPlus, Plus, SearchX } from "lucide-react";
import type { TraderWorkspaceSummary } from "@/components/trader-notes/types";
import { WorkspaceCard } from "@/components/trader-notes/workspace-card";
import { useTraderNotesUi } from "@/components/trader-notes/trader-notes-ui-context";

export function WorkspaceOverview({ workspaces }: { workspaces: TraderWorkspaceSummary[] }) {
  const { openCreateWorkspace, searchQuery, setSearchQuery } = useTraderNotesUi();
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleWorkspaces = normalizedQuery
    ? workspaces.filter((workspace) =>
        `${workspace.title} ${workspace.description ?? ""}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : workspaces;

  return (
    <div className="mx-auto w-full max-w-[1200px] px-5 pb-16 pt-7 sm:px-8 sm:pt-9 lg:px-12 lg:pt-11">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--tn-text-tertiary)]">
            Trader Notes
          </p>
          <h1 className="tn-overview-title mt-1.5 text-[28px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--tn-text)] sm:text-[32px]">
            Workspaces
          </h1>
          <p className="mt-2 max-w-xl text-[14px] leading-6 text-[var(--tn-text-secondary)]">
            Collect your trading plans, session reviews and ideas in one place.
          </p>
        </div>
        <button type="button" onClick={openCreateWorkspace} className="tn-btn-primary mt-0.5">
          <Plus size={15} aria-hidden="true" />
          New workspace
        </button>
      </div>

      <div className="mt-6 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-[var(--tn-text)]">
          Your workspaces
        </h2>
        <div className="flex items-center gap-3">
        <span aria-label={`${visibleWorkspaces.length} workspaces`} className="tn-workspace-count">{visibleWorkspaces.length}</span>
        {normalizedQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="text-[12.5px] font-medium text-[var(--tn-text-secondary)] underline-offset-2 hover:text-[var(--tn-accent)] hover:underline"
          >
            Clear search
          </button>
        )}
        </div>
      </div>

      {workspaces.length === 0 ? (
        <EmptyWorkspaces onCreate={openCreateWorkspace} />
      ) : visibleWorkspaces.length === 0 ? (
        <div className="tn-empty-surface mt-4 flex flex-col items-center px-6 py-16 text-center">
          <span className="flex size-11 items-center justify-center rounded-xl border border-[var(--tn-border)] bg-[var(--tn-surface)] text-[var(--tn-text-tertiary)]">
            <SearchX size={20} aria-hidden="true" />
          </span>
          <h3 className="mt-4 text-[15px] font-semibold text-[var(--tn-text)]">
            No workspaces match “{searchQuery.trim()}”
          </h3>
          <p className="mt-1 max-w-sm text-[13px] leading-5 text-[var(--tn-text-secondary)]">
            Try a different name, or clear the search to see every workspace.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="tn-btn-secondary mt-4"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleWorkspaces.map((workspace) => (
            <WorkspaceCard key={workspace.id} workspace={workspace} />
          ))}
        </div>
      )}
    </div>
  );
}

function EmptyWorkspaces({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="mt-4 flex flex-col items-center px-4 py-14 text-center sm:py-16">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-[var(--tn-accent-soft)] text-[var(--tn-accent)]">
        <FolderPlus size={25} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.01em] text-[var(--tn-text)]">
        Create your first workspace
      </h3>
      <p className="mt-1.5 max-w-sm text-[13.5px] leading-6 text-[var(--tn-text-secondary)]">
        Workspaces keep your plans, reviews and trading notes together in one
        place.
      </p>
      <button type="button" onClick={onCreate} className="tn-btn-primary mt-5">
        <Plus size={15} aria-hidden="true" />
        New workspace
      </button>
    </div>
  );
}
