"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Edit3,
  FileText,
  Loader2,
  MoreVertical,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Strategy, StrategyStatus } from "@/types/strategy";
import { cn } from "@/lib/utils";

interface StrategyListPanelProps {
  strategies: Strategy[];
  selectedStrategyId: string | null;
  loadingStrategyId?: string | null;
  onSelectStrategy: (id: string) => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (strategy: Strategy) => void;
  onOpenPlaybook?: (strategy: Strategy) => void;
  onDuplicateStrategy: (strategy: Strategy) => void;
  onStatusChange: (id: string, status: StrategyStatus) => void;
  onDeleteStrategy: (id: string) => void;
  onCopyPlaybook: (strategy: Strategy) => void;
}

const statusDot: Record<StrategyStatus, string> = {
  ACTIVE: "bg-success",
  CALIBRATING: "bg-warning",
  PROBATION: "bg-destructive",
  ARCHIVED: "bg-muted-foreground/50",
};

interface MenuPosition {
  id: string;
  top: number;
  left: number;
}

export function StrategyListPanel({
  strategies,
  selectedStrategyId,
  loadingStrategyId,
  onSelectStrategy,
  onOpenAddModal,
  onOpenEditModal,
  onOpenPlaybook,
  onDuplicateStrategy,
  onStatusChange,
  onDeleteStrategy,
  onCopyPlaybook,
}: StrategyListPanelProps) {
  const [search, setSearch] = useState("");
  const [archivedCollapsed, setArchivedCollapsed] = useState(true);
  const [activeMenu, setActiveMenu] = useState<MenuPosition | null>(null);
  const [strategyToDelete, setStrategyToDelete] = useState<Strategy | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Close active dropdown on scroll or escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveMenu(null);
      }
    };
    const handleScroll = () => {
      if (activeMenu) {
        setActiveMenu(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [activeMenu]);

  const activeStrategies = useMemo(
    () =>
      strategies
        .filter((s) => s.status !== "ARCHIVED")
        .filter(
          (s) =>
            !search ||
            s.name.toLowerCase().includes(search.toLowerCase()) ||
            s.category.toLowerCase().includes(search.toLowerCase())
        ),
    [strategies, search]
  );

  const archivedStrategies = useMemo(
    () =>
      strategies
        .filter((s) => s.status === "ARCHIVED")
        .filter(
          (s) =>
            !search ||
            s.name.toLowerCase().includes(search.toLowerCase()) ||
            s.category.toLowerCase().includes(search.toLowerCase())
        ),
    [strategies, search]
  );

  useEffect(() => {
    if (search.trim() || archivedStrategies.some((strategy) => strategy.id === selectedStrategyId)) {
      setArchivedCollapsed(false);
    }
  }, [search, archivedStrategies, selectedStrategyId]);

  const handleOpenMenu = (e: React.MouseEvent, strategy: Strategy) => {
    e.stopPropagation();
    if (activeMenu?.id === strategy.id) {
      setActiveMenu(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 220;
    const menuHeight = 280;

    let left = rect.right - menuWidth;
    if (left < 10) left = 10;
    if (left + menuWidth > window.innerWidth - 10) {
      left = window.innerWidth - menuWidth - 10;
    }

    let top = rect.bottom + 4;
    if (top + menuHeight > window.innerHeight - 10) {
      top = Math.max(10, rect.top - menuHeight - 4);
    }

    setActiveMenu({ id: strategy.id, top, left });
  };

  const activeMenuStrategy = useMemo(
    () => strategies.find((s) => s.id === activeMenu?.id) || null,
    [strategies, activeMenu]
  );

  const confirmDelete = async () => {
    if (!strategyToDelete) return;
    setIsDeleting(true);
    try {
      await onDeleteStrategy(strategyToDelete.id);
      setStrategyToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <aside className="apple-ui flex h-full w-full flex-col overflow-hidden border-r border-border bg-card text-card-foreground">
        {/* Header & Primary Add Strategy Button */}
        <div className="shrink-0 space-y-3 border-b border-border px-4 py-4">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-foreground">
                Strategies
              </span>
              <span className="text-xs font-mono font-medium px-1.5 py-0.5 rounded-full bg-muted/80 text-muted-foreground border border-border">
                {strategies.length}
              </span>
            </div>
          </div>

          {/* Primary Action Button */}
          <Button
            type="button"
            onClick={onOpenAddModal}
            size="sm"
            className="h-9 w-full gap-1.5 rounded-lg text-sm font-medium shadow-none transition-colors"
          >
            <Plus size={14} className="stroke-[2.5]" />
            <span>Add Strategy</span>
          </Button>
        </div>

        {/* Search Filter */}
        {strategies.length > 2 && (
          <div className="shrink-0 px-4 py-3">
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search strategies or category…"
                className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
        )}

        {/* Strategy Items List */}
        <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1">
          {activeStrategies.map((item) => {
            const isSelected = item.id === selectedStrategyId;
            const isMenuOpen = activeMenu?.id === item.id;
            const isLoading = loadingStrategyId === item.id;

            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectStrategy(item.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectStrategy(item.id);
                  }
                }}
                className={cn(
                  "group relative flex w-full cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "border-primary/25 bg-primary/10 text-foreground"
                    : "border-transparent text-foreground/90 hover:bg-muted/60 dark:hover:bg-muted/40"
                )}
              >
                {/* Status dot or loading spinner */}
                {isLoading ? (
                  <Loader2 size={12} className="size-3 mt-1 shrink-0 animate-spin text-primary" />
                ) : (
                  <span
                    className={cn(
                      "size-2 rounded-full mt-1.5 shrink-0 ring-2 ring-background transition-transform",
                      statusDot[item.status],
                      isSelected && "scale-110"
                    )}
                    title={`Status: ${item.status}`}
                  />
                )}

                <div className="flex-1 min-w-0 pr-1">
                  <span
                    className={cn(
                      "text-sm font-medium truncate leading-tight block",
                      isSelected ? "text-foreground font-semibold" : "text-foreground/90"
                    )}
                  >
                    {item.name}
                  </span>

                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-xs text-muted-foreground truncate leading-snug">
                      {item.category}
                    </span>
                    {item.expectancyR > 0 && (
                      <span className="text-xs text-success font-mono font-medium shrink-0">
                        +{item.expectancyR}R
                      </span>
                    )}
                  </div>
                </div>

                {/* 3-dot dropdown menu trigger */}
                <button
                  type="button"
                  onClick={(e) => handleOpenMenu(e, item)}
                  aria-label={`Options for ${item.name}`}
                  className={cn(
                    "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                    isMenuOpen || isSelected
                      ? "opacity-100 bg-muted text-foreground"
                      : "opacity-0 group-hover:opacity-100"
                  )}
                >
                  <MoreVertical size={14} />
                </button>
              </div>
            );
          })}

          {activeStrategies.length === 0 && search && (
            <div className="p-4 text-center text-xs text-muted-foreground">
              No strategies matching &ldquo;{search}&rdquo;
            </div>
          )}

          {/* Archived Section */}
          {archivedStrategies.length > 0 && (
            <section className="pt-3">
              <button
                type="button"
                aria-expanded={!archivedCollapsed}
                onClick={() => setArchivedCollapsed((collapsed) => !collapsed)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/40"
              >
                <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
                  Archived ({archivedStrategies.length})
                </span>
                <ChevronDown
                  size={13}
                  className={cn("text-muted-foreground transition-transform duration-200", archivedCollapsed && "-rotate-90")}
                />
              </button>

              <div className={cn(
                "grid transition-[grid-template-rows] duration-200 ease-out",
                archivedCollapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
              )}>
                <div className="min-h-0 overflow-hidden">
              {archivedStrategies.map((item) => {
                const isSelected = item.id === selectedStrategyId;
                const isMenuOpen = activeMenu?.id === item.id;
                const isLoading = loadingStrategyId === item.id;

                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectStrategy(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectStrategy(item.id);
                      }
                    }}
                    className={cn(
                      "group flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? "bg-primary/10 text-foreground"
                        : "hover:bg-muted/60 dark:hover:bg-muted/30 text-muted-foreground"
                    )}
                  >
                    {isLoading ? (
                      <Loader2 size={12} className="size-3 mt-1 shrink-0 animate-spin text-primary" />
                    ) : (
                      <span
                        className={cn(
                          "size-2 rounded-full mt-1.5 shrink-0",
                          statusDot[item.status]
                        )}
                      />
                    )}
                    <div className="min-w-0 flex-1 pr-1">
                      <span className="text-xs font-medium truncate block">
                        {item.name}
                      </span>
                      <span className="text-xs text-muted-foreground/60 truncate block mt-0.5">
                        {item.category}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleOpenMenu(e, item)}
                      aria-label={`Options for ${item.name}`}
                      className={cn(
                        "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                        isMenuOpen ? "opacity-100 bg-muted" : "opacity-0 group-hover:opacity-100"
                      )}
                    >
                      <MoreVertical size={14} />
                    </button>
                  </div>
                );
              })}
                </div>
              </div>
            </section>
          )}
        </div>
      </aside>

      {/* ─── Floating Dropdown Menu ─── */}
      {activeMenu && activeMenuStrategy && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setActiveMenu(null)}
          />

          <div
            style={{ top: activeMenu.top, left: activeMenu.left }}
            className="fixed z-50 w-56 rounded-xl border border-border bg-popover p-1.5 text-sm text-popover-foreground shadow-lg animate-in fade-in zoom-in-95 duration-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header info inside dropdown */}
            <div className="px-2.5 py-1.5 border-b border-border mb-1">
              <p className="font-semibold text-foreground truncate text-xs">
                {activeMenuStrategy.name}
              </p>
            </div>

            {/* Edit Strategy */}
            <button
              type="button"
              onClick={() => {
                setActiveMenu(null);
                onOpenEditModal(activeMenuStrategy);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-primary/15 hover:text-primary transition-colors cursor-pointer"
            >
              <Edit3 size={13} className="text-primary" />
              <span>Edit Strategy</span>
            </button>

            {/* Open Word Playbook Doc */}
            {onOpenPlaybook && (
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  onOpenPlaybook(activeMenuStrategy);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-primary/15 hover:text-primary transition-colors cursor-pointer"
              >
                <FileText size={13} className="text-primary" />
                <span>Word Playbook Doc</span>
              </button>
            )}

            {/* Duplicate Strategy */}
            <button
              type="button"
              onClick={() => {
                setActiveMenu(null);
                onDuplicateStrategy(activeMenuStrategy);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <Copy size={13} className="text-primary" />
              <span>Duplicate Strategy</span>
            </button>

            {/* Copy Playbook Markdown */}
            <button
              type="button"
              onClick={() => {
                setActiveMenu(null);
                onCopyPlaybook(activeMenuStrategy);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              <FileText size={13} className="text-warning" />
              <span>Copy Playbook Summary</span>
            </button>

            {/* Divider */}
            <div className="my-1 border-t border-border" />

            {/* Status Change Section */}
            <div className="px-2 py-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground/70">
              Change Status
            </div>

            {activeMenuStrategy.status !== "ACTIVE" && (
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  onStatusChange(activeMenuStrategy.id, "ACTIVE");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-success/15 hover:text-success transition-colors cursor-pointer"
              >
                <span className="size-2 rounded-full bg-success shrink-0" />
                <span>Mark as Active</span>
              </button>
            )}

            {activeMenuStrategy.status !== "CALIBRATING" && (
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  onStatusChange(activeMenuStrategy.id, "CALIBRATING");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-warning/15 hover:text-warning transition-colors cursor-pointer"
              >
                <span className="size-2 rounded-full bg-warning shrink-0" />
                <span>Mark as Calibrating</span>
              </button>
            )}

            {activeMenuStrategy.status !== "PROBATION" && (
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  onStatusChange(activeMenuStrategy.id, "PROBATION");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-destructive/15 hover:text-destructive transition-colors cursor-pointer"
              >
                <span className="size-2 rounded-full bg-destructive shrink-0" />
                <span>Mark as Probation</span>
              </button>
            )}

            {activeMenuStrategy.status !== "ARCHIVED" ? (
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  onStatusChange(activeMenuStrategy.id, "ARCHIVED");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <Archive size={13} className="text-muted-foreground" />
                <span>Archive Strategy</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveMenu(null);
                  onStatusChange(activeMenuStrategy.id, "ACTIVE");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-foreground hover:bg-success/15 hover:text-success transition-colors cursor-pointer"
              >
                <ArchiveRestore size={13} className="text-success" />
                <span>Restore to Active</span>
              </button>
            )}

            {/* Divider */}
            <div className="my-1 border-t border-border" />

            {/* Delete Strategy */}
            <button
              type="button"
              onClick={() => {
                const strat = activeMenuStrategy;
                setActiveMenu(null);
                setStrategyToDelete(strat);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/15 hover:text-destructive transition-colors cursor-pointer"
            >
              <Trash2 size={13} />
              <span>Delete Strategy</span>
            </button>
          </div>
        </>
      )}

      {/* ─── Delete Confirmation Dialog ─── */}
      <Dialog
        open={!!strategyToDelete}
        onOpenChange={(o) => {
          if (!o && !isDeleting) setStrategyToDelete(null);
        }}
      >
        <DialogContent className="apple-ui max-w-md rounded-2xl border-border bg-card p-5 shadow-xl sm:p-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 text-destructive mb-1">
              <span className="flex size-8 items-center justify-center rounded-lg bg-destructive/15">
                <AlertTriangle size={18} />
              </span>
              <DialogTitle className="text-lg font-semibold tracking-tight">Delete strategy</DialogTitle>
            </div>
            <DialogDescription className="pt-1 text-sm leading-5">
              Are you sure you want to permanently delete{" "}
              <strong className="text-foreground">{strategyToDelete?.name}</strong>?
              This will remove all associated checklists, guardrails, and refinement records. This
              action cannot be undone.
            </DialogDescription>
          </div>

          <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row sm:items-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDeleting}
              onClick={() => setStrategyToDelete(null)}
              className="h-9 text-sm cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={isDeleting}
              onClick={confirmDelete}
              className="h-9 gap-1.5 text-sm font-medium cursor-pointer"
            >
              {isDeleting ? (
                <>
                  <Loader2 size={13} className="animate-spin" />
                  <span>Deleting…</span>
                </>
              ) : (
                <>
                  <Trash2 size={13} />
                  <span>Delete Strategy</span>
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
