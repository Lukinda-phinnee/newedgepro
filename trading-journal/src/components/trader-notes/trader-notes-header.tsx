"use client";

import Link from "next/link";
import { ChevronRight, Menu, Search, X } from "lucide-react";
import type { TraderNotesUser, TraderWorkspaceSummary } from "@/components/trader-notes/types";
import { initialsFor } from "@/components/trader-notes/workspace-tile";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceItemMenu, type PageMenuItem } from "@/components/trader-notes/workspace-item-menu";
import { TradeCalculator } from "@/components/calculator/trade-calculator";

export function TraderNotesHeader({
  user,
  activeWorkspace,
  activePage,
  searchable,
  query,
  onQueryChange,
  onOpenMenu,
}: {
  user: TraderNotesUser;
  activeWorkspace?: TraderWorkspaceSummary;
  activePage?: PageMenuItem;
  searchable: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onOpenMenu: () => void;
}) {
  return (
    <header className="tn-header flex h-14 shrink-0 items-center gap-2 px-3 sm:px-5">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open navigation"
        className="tn-icon-btn -ml-1 lg:hidden"
      >
        <Menu size={18} />
      </button>

      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <Link
          href="/trader-notes"
          className="hidden shrink-0 text-[var(--tn-text-secondary)] transition-colors hover:text-[var(--tn-text)] sm:inline"
        >
          Trader Notes
        </Link>
        <ChevronRight
          size={13}
          aria-hidden="true"
          className="hidden shrink-0 text-[var(--tn-text-tertiary)] sm:inline"
        />
        {activeWorkspace ? (
          <>
            <Link
              href="/trader-notes"
              className="hidden shrink-0 text-[var(--tn-text-secondary)] transition-colors hover:text-[var(--tn-text)] md:inline"
            >
              Workspaces
            </Link>
            <ChevronRight
              size={13}
              aria-hidden="true"
              className="hidden shrink-0 text-[var(--tn-text-tertiary)] md:inline"
            />
            {activePage ? (
              <>
                <Link
                  href={`/trader-notes/workspace/${activePage.workspaceId}`}
                  className="hidden max-w-[180px] truncate text-[var(--tn-text-secondary)] transition-colors hover:text-[var(--tn-text)] lg:inline"
                >
                  {activeWorkspace.title}
                </Link>
                <ChevronRight
                  size={13}
                  aria-hidden="true"
                  className="hidden shrink-0 text-[var(--tn-text-tertiary)] lg:inline"
                />
                <span aria-current="page" className="truncate font-medium text-[var(--tn-text)]">
                  {activePage.title || "Untitled"}
                </span>
              </>
            ) : (
              <span aria-current="page" className="truncate font-medium text-[var(--tn-text)]">
                {activeWorkspace.title}
              </span>
            )}
          </>
        ) : (
          <span
            aria-current="page"
            className="truncate text-[13px] font-medium text-[var(--tn-text)]"
          >
            <span className="sm:hidden">Trader Notes</span>
            <span className="hidden sm:inline">Workspaces</span>
          </span>
        )}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <TradeCalculator />
        {searchable && (
          <div className="tn-search hidden sm:flex" role="search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search workspaces"
              aria-label="Search workspaces"
            />
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                aria-label="Clear search"
                className="flex size-6 items-center justify-center rounded-md text-[var(--tn-text-tertiary)] hover:bg-[var(--tn-surface-hover)] hover:text-[var(--tn-text)]"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}

        <ThemeToggle className="tn-theme-toggle" />

        {activeWorkspace && <WorkspaceItemMenu workspace={{ id: activeWorkspace.id, title: activeWorkspace.title, pinned: activeWorkspace.pinned }} page={activePage} variant="header" />}

        <span aria-hidden="true" className="hidden h-5 w-px bg-[var(--tn-divider)] md:block" />

        <Link
          href="/profile"
          aria-label={`Open your EdgePro profile${user.name ? ` (${user.name})` : ""}`}
          title={user.name ?? user.email}
          className="tn-account-button flex size-9 items-center justify-center rounded-full bg-[var(--tn-accent-soft)] text-[12px] font-semibold text-[var(--tn-accent)] transition-colors hover:bg-[var(--tn-surface-hover)]"
        >
          {initialsFor(user.name, user.email)}
        </Link>
      </div>
    </header>
  );
}
