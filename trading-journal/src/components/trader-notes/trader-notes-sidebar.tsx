"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import type { TraderNotesUser, TraderWorkspaceSummary } from "@/components/trader-notes/types";
import { WorkspaceTile, initialsFor } from "@/components/trader-notes/workspace-tile";
import { cn } from "@/lib/utils";
import { WorkspaceItemMenu } from "@/components/trader-notes/workspace-item-menu";

export function TraderNotesSidebar({
  workspaces,
  activeWorkspaceId,
  collapsed,
  mobileOpen,
  query,
  user,
  onToggleCollapsed,
  onCloseMobile,
  onCreateWorkspace,
}: {
  workspaces: TraderWorkspaceSummary[];
  activeWorkspaceId?: string;
  collapsed: boolean;
  mobileOpen: boolean;
  query: string;
  user: TraderNotesUser;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  onCreateWorkspace: () => void;
}) {
  const pathname = usePathname();
  const routeWorkspaceId = pathname.startsWith("/trader-notes/workspace/") ? pathname.split("/")[3] : undefined;
  const [treeState, setTreeState] = useState<{ pathname: string; workspaceId: string | null | undefined }>({ pathname, workspaceId: undefined });
  const expandedWorkspaceId = treeState.pathname === pathname
    ? treeState.workspaceId === undefined ? routeWorkspaceId : treeState.workspaceId ?? undefined
    : routeWorkspaceId;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleWorkspaces = normalizedQuery
    ? workspaces.filter((workspace) =>
        `${workspace.title} ${workspace.description ?? ""}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : workspaces;
  const overviewActive = pathname === "/trader-notes";

  return (
    <aside
      className={cn(
        "tn-sidebar fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col transition-[width,transform] duration-200 motion-reduce:transition-none lg:static lg:h-full lg:shrink-0 lg:translate-x-0",
        collapsed ? "lg:w-[64px]" : "lg:w-[264px]",
        mobileOpen ? "translate-x-0" : "-translate-x-full",
      )}
      aria-label="Trader Notes navigation"
    >
      <div
        className={cn(
          "relative flex h-[60px] shrink-0 items-center gap-2 px-3",
          collapsed && "lg:justify-center lg:px-0",
        )}
      >
        <Link
          href="/trader-notes"
          onClick={onCloseMobile}
          title={collapsed ? "Trader Notes" : undefined}
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-lg p-1",
            collapsed && "lg:justify-center",
          )}
        >
          <BrandMark className="size-7 shrink-0 object-contain" priority />
          <span className={cn("min-w-0 leading-tight", collapsed && "lg:hidden")}>
            <span className="block truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--tn-text)]">
              Trader Notes
            </span>
            <span className="block text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--tn-text-tertiary)]">
              EdgePro
            </span>
          </span>
        </Link>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="tn-icon-btn ml-auto lg:hidden"
        >
          <X size={17} />
        </button>

        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "tn-icon-btn hidden lg:flex",
            collapsed &&
              "absolute -right-3.5 top-[14px] z-10 size-7 rounded-full border border-[var(--tn-border)] bg-[var(--tn-surface)]",
          )}
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav className="shrink-0 px-3 pt-1" aria-label="Trader Notes sections">
        <Link
          href="/trader-notes"
          onClick={onCloseMobile}
          aria-current={overviewActive ? "page" : undefined}
          title={collapsed ? "All workspaces" : undefined}
          className={cn(
              "flex h-9 max-lg:h-11 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] font-medium transition-colors motion-reduce:transition-none",
            collapsed && "lg:justify-center lg:px-0",
            overviewActive
              ? "bg-[var(--tn-surface-hover)] text-[var(--tn-text)]"
              : "text-[var(--tn-text-secondary)] hover:bg-[var(--tn-surface-hover)] hover:text-[var(--tn-text)]",
          )}
        >
          <LayoutGrid
            size={17}
            className={overviewActive ? "text-[var(--tn-accent)]" : undefined}
            aria-hidden="true"
          />
          <span className={cn("truncate", collapsed && "lg:hidden")}>All workspaces</span>
        </Link>
      </nav>

      <div className="mt-5 flex min-h-0 flex-1 flex-col">
        <div
          className={cn(
            "flex h-8 shrink-0 items-center justify-between px-4",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <span
            className={cn(
              "text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--tn-text-tertiary)]",
              collapsed && "lg:hidden",
            )}
          >
            Workspaces
            {workspaces.length > 0 && (
              <span className="ml-1.5 font-medium tracking-normal text-[var(--tn-text-tertiary)]">
                {workspaces.length}
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={onCreateWorkspace}
            aria-label="New workspace"
            title="New workspace"
            className={cn(
              "flex size-7 max-lg:size-11 items-center justify-center rounded-lg text-[var(--tn-accent)] transition-colors hover:bg-[var(--tn-accent-soft)]",
              collapsed && "lg:size-8",
            )}
          >
            <Plus size={16} strokeWidth={2.2} />
          </button>
        </div>

        <div className="tn-scroll min-h-0 flex-1 overflow-y-auto px-3 py-1">
          {visibleWorkspaces.length > 0 ? (
            <ul className="space-y-0.5">
              {visibleWorkspaces.map((workspace) => {
                const active = workspace.id === activeWorkspaceId;
                const expanded = workspace.id === expandedWorkspaceId;
                return (
                  <li key={workspace.id}>
                    <div className={cn("tn-workspace-row flex h-9 max-lg:h-11 items-center rounded-lg", active && "bg-[var(--tn-surface)]")} data-active={active}>
                      <Link href={`/trader-notes/workspace/${workspace.id}`} onClick={onCloseMobile} aria-current={active ? "page" : undefined} title={collapsed ? workspace.title : undefined} className={cn("flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-[13px] transition-colors hover:bg-[var(--tn-surface-hover)] hover:text-[var(--tn-text)] max-lg:h-11", collapsed && "lg:justify-center lg:px-0", active ? "font-medium text-[var(--tn-text)]" : "text-[var(--tn-text-secondary)]")}>
                        <WorkspaceTile name={workspace.title} icon={workspace.emoji} size={22} />
                        <span className={cn("min-w-0 flex-1 truncate", collapsed && "lg:hidden")}>{workspace.title}</span>
                      </Link>
                      {!collapsed && workspace.sidebarPages.length > 0 && <button type="button" aria-label={`${expanded ? "Collapse" : "Expand"} ${workspace.title} pages`} aria-expanded={expanded} onClick={() => setTreeState({ pathname, workspaceId: expanded ? null : workspace.id })} className="tn-sidebar-expand"><ChevronDown size={14} className={cn("transition-transform", !expanded && "-rotate-90")} /></button>}
                    </div>
                    {expanded && workspace.sidebarPages.length > 0 && !collapsed && <ul className="tn-sidebar-page-tree">{workspace.sidebarPages.map((page) => {
                      const href = `/trader-notes/workspace/${workspace.id}/${page.id}`;
                      const pageActive = pathname === href;
                      return <li key={page.id} className="tn-sidebar-page-item group"><Link href={href} onClick={onCloseMobile} aria-current={pageActive ? "page" : undefined} className={cn("tn-sidebar-page-row", pageActive && "tn-sidebar-page-row-active")}><span aria-hidden="true" className="tn-sidebar-page-icon">{page.emoji || "📝"}</span><span className="truncate">{page.title || "Untitled"}</span></Link><WorkspaceItemMenu variant="inline" page={{ id: page.id, workspaceId: workspace.id, title: page.title }}/></li>;
                    })}</ul>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p
              className={cn(
                "px-2 py-3 text-[12.5px] leading-5 text-[var(--tn-text-tertiary)]",
                collapsed && "lg:hidden",
              )}
            >
              {normalizedQuery
                ? "No workspaces match your search."
                : workspaces.length === 0
                  ? "No workspaces yet. Create one to get started."
                  : "No workspaces match your search."}
            </p>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--tn-sidebar-edge)] p-2.5">
        <Link
          href="/dashboard"
          title={collapsed ? "Back to EdgePro" : undefined}
          className={cn(
            "flex h-10 max-lg:h-11 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[var(--tn-text-secondary)] transition-colors hover:bg-[var(--tn-surface-hover)] hover:text-[var(--tn-text)]",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span className={cn("truncate", collapsed && "lg:hidden")}>Back to EdgePro</span>
        </Link>

        <Link
          href="/profile"
          title={collapsed ? user.name ?? user.email : undefined}
          className={cn(
            "mt-1 flex min-h-10 max-lg:min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--tn-surface-hover)]",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--tn-accent-soft)] text-[11px] font-semibold text-[var(--tn-accent)]">
            {initialsFor(user.name, user.email)}
          </span>
          <span className={cn("min-w-0 leading-tight", collapsed && "lg:hidden")}>
            <span className="block truncate text-[12.5px] font-medium text-[var(--tn-text)]">
              {user.name ?? "Trader"}
            </span>
            <span className="block truncate text-[11px] text-[var(--tn-text-tertiary)]">
              {user.email}
            </span>
          </span>
        </Link>
      </div>
    </aside>
  );
}
