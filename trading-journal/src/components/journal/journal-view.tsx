"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Image as LucideImage,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useActiveAccount } from "@/components/active-account-context";
import { JournalTradeCard } from "@/components/journal/journal-trade-card";
import { JournalDetailModal } from "@/components/journal/journal-detail-modal";
import { LogTradeDialog } from "@/components/trade-log/log-trade-dialog";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import type { Trade } from "@/types/trade";
import { cn } from "@/lib/utils";

interface JournalViewProps {
  initialTrades: Trade[];
}

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface MonthGroup {
  key: string; // YYYY-MM
  year: number;
  month: number; // 0-11
  label: string;
  isCurrentMonth: boolean;
  trades: Trade[];
}

export function JournalView({ initialTrades }: JournalViewProps) {
  const { activeAccount } = useActiveAccount();
  const { showFeedback } = useOperationFeedback();

  // Local trades state
  const [trades, setTrades] = useState<Trade[]>(initialTrades);
  useEffect(() => {
    setTrades(initialTrades);
  }, [initialTrades]);

  // Year state (page is scrollable per year)
  const currentCalendarYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentCalendarYear);

  // Sync with active account changes or trade-log:updated events
  useEffect(() => {
    if (!activeAccount?.id) return;

    const controller = new AbortController();
    const fetchTrades = async () => {
      try {
        const res = await fetch(`/api/trades?accountId=${encodeURIComponent(activeAccount.id)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.trades)) {
          setTrades(data.trades);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    };

    fetchTrades();
    window.addEventListener("trade-log:updated", fetchTrades);
    return () => {
      controller.abort();
      window.removeEventListener("trade-log:updated", fetchTrades);
    };
  }, [activeAccount?.id]);

  // Extract all distinct years with trades (plus current year)
  const availableYears = useMemo(() => {
    const yearsSet = new Set<number>();
    yearsSet.add(currentCalendarYear);
    for (const t of trades) {
      const d = new Date(t.openedAt || t.createdAt);
      if (!isNaN(d.getTime())) {
        yearsSet.add(d.getFullYear());
      }
    }
    return Array.from(yearsSet).sort((a, b) => b - a);
  }, [trades, currentCalendarYear]);

  // Filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | "win" | "loss" | "breakeven">("all");
  const [mediaFilter, setMediaFilter] = useState<"all" | "with-charts">("all");

  // Modals state
  const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);


  // Filtered trades by search and filters
  const filteredTrades = useMemo(() => {
    return trades.filter((trade) => {
      // Outcome filter
      if (outcomeFilter === "win" && trade.pnl <= 0) return false;
      if (outcomeFilter === "loss" && trade.pnl >= 0) return false;
      if (outcomeFilter === "breakeven" && trade.pnl !== 0) return false;

      // Media filter
      if (
        mediaFilter === "with-charts" &&
        (!trade.screenshots || trade.screenshots.length === 0)
      ) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchSymbol = trade.symbol.toLowerCase().includes(q);
        const matchStrategy = trade.strategy?.toLowerCase().includes(q) ?? false;
        const matchNotes = trade.notes?.toLowerCase().includes(q) ?? false;
        const matchLessons = trade.lessonsLearned?.toLowerCase().includes(q) ?? false;
        const matchWentWell = trade.whatWentWell?.toLowerCase().includes(q) ?? false;
        const matchImprove = trade.whatToImprove?.toLowerCase().includes(q) ?? false;
        const matchTags = trade.mistakeTags?.some((t) => t.toLowerCase().includes(q)) ?? false;
        const matchSession = trade.marketSession?.toLowerCase().includes(q) ?? false;

        if (
          !matchSymbol &&
          !matchStrategy &&
          !matchNotes &&
          !matchLessons &&
          !matchWentWell &&
          !matchImprove &&
          !matchTags &&
          !matchSession
        ) {
          return false;
        }
      }

      return true;
    });
  }, [trades, outcomeFilter, mediaFilter, searchQuery]);

  // Group trades by month for the selected year:
  // Shows ONLY months with trades, sorted latest/current month first going backward
  const monthGroups: MonthGroup[] = useMemo(() => {
    const groupsMap = new Map<number, Trade[]>(); // month index (0-11) -> trades

    for (const trade of filteredTrades) {
      const d = new Date(trade.openedAt || trade.createdAt);
      if (isNaN(d.getTime())) continue;
      if (d.getFullYear() !== selectedYear) continue;

      const m = d.getMonth();
      const list = groupsMap.get(m) || [];
      list.push(trade);
      groupsMap.set(m, list);
    }

    // Only include months that actually have trades (> 0)
    const monthsWithTrades = Array.from(groupsMap.keys()).sort((a, b) => b - a); // 11 down to 0 (descending)

    const now = new Date();
    const isCurrentYear = selectedYear === now.getFullYear();
    const currentMonthIndex = now.getMonth();

    return monthsWithTrades.map((month) => {
      const monthTrades = groupsMap.get(month) || [];

      // Sort trades inside the month descending by openedAt
      monthTrades.sort((a, b) => {
        const timeA = new Date(a.openedAt || a.createdAt).getTime();
        const timeB = new Date(b.openedAt || b.createdAt).getTime();
        return timeB - timeA;
      });

      const isCurrent = isCurrentYear && month === currentMonthIndex;

      return {
        key: `${selectedYear}-${String(month + 1).padStart(2, "0")}`,
        year: selectedYear,
        month,
        label: `${MONTH_NAMES[month]} ${selectedYear}`,
        isCurrentMonth: isCurrent,
        trades: monthTrades,
      };
    });
  }, [filteredTrades, selectedYear]);

  const hasJournalFilters =
    Boolean(searchQuery.trim()) || outcomeFilter !== "all" || mediaFilter !== "all";

  // Handle modal navigation between trades in current list
  const currentTradeIndex = useMemo(() => {
    if (!selectedTrade) return -1;
    return filteredTrades.findIndex((t) => t.id === selectedTrade.id);
  }, [selectedTrade, filteredTrades]);

  const handleNavigatePrev = () => {
    if (currentTradeIndex > 0) {
      setSelectedTrade(filteredTrades[currentTradeIndex - 1]);
    }
  };

  const handleNavigateNext = () => {
    if (currentTradeIndex < filteredTrades.length - 1) {
      setSelectedTrade(filteredTrades[currentTradeIndex + 1]);
    }
  };

  const handleTradeClick = (trade: Trade) => {
    setSelectedTrade(trade);
    setDetailModalOpen(true);
  };

  const handleTradeLogged = (newTrade: Trade) => {
    setTrades((prev) => [newTrade, ...prev]);
    const tradeYear = new Date(newTrade.openedAt || newTrade.createdAt).getFullYear();
    if (tradeYear && tradeYear !== selectedYear) {
      setSelectedYear(tradeYear);
    }
    window.dispatchEvent(new Event("trade-log:updated"));
    showFeedback({
      kind: "success",
      title: "Trade added to Journal",
      description: `${newTrade.side.toUpperCase()} ${newTrade.symbol} was recorded in your journal.`,
    });
  };

  return (
    <div className="w-full space-y-7 pb-12">
      {/* ─── Page Header & Quick Actions (Clean, no subtitle) ─── */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Journal
          </h1>

          {/* Year Switcher */}
          <div className="flex h-9 items-center rounded-md border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setSelectedYear((y) => y - 1)}
              aria-label="Previous year"
              className="inline-flex size-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <ChevronLeft size={15} />
            </button>

            <span className="px-2 text-[13px] font-medium text-foreground tabular-nums">
              {selectedYear}
            </span>

            <button
              type="button"
              onClick={() => setSelectedYear((y) => y + 1)}
              aria-label="Next year"
              className="inline-flex size-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Quick Year Pill Selectors (if multiple years exist) */}
          {availableYears.length > 1 && (
            <div className="hidden items-center gap-1 sm:flex">
              {availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  className={cn(
                    "rounded-md px-2 py-1 text-[13px] font-medium tabular-nums transition-colors motion-reduce:transition-none",
                    selectedYear === yr
                      ? "bg-secondary text-foreground font-semibold"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                  )}
                >
                  {yr}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={() => setLogModalOpen(true)}
            className="h-9 gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 motion-reduce:transition-none"
          >
            <Plus size={15} />
            <span>Log a trade</span>
          </Button>
        </div>
      </div>

      {/* ─── Search & Filters Bar (Border-free, padding-free, background-free) ─── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by symbol, notes, lesson, strategy, or tags…"
            className="h-9 rounded-md border-border bg-background pl-9 text-[13px]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-1 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Outcome Toggle */}
          <div role="group" aria-label="Filter by outcome" className="relative flex h-9 items-center rounded-md border border-border bg-background p-0.5 text-[13px]">
            <button
              type="button"
              aria-pressed={outcomeFilter === "all"}
              onClick={() => setOutcomeFilter("all")}
              className={cn(
                "relative h-8 rounded-sm px-2.5 font-medium transition-colors motion-reduce:transition-none",
                outcomeFilter === "all"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              All
            </button>
            <button
              type="button"
              aria-pressed={outcomeFilter === "win"}
              onClick={() => setOutcomeFilter("win")}
              className={cn(
                "relative h-8 rounded-sm px-2.5 font-medium transition-colors motion-reduce:transition-none",
                outcomeFilter === "win"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              Wins
            </button>
            <button
              type="button"
              aria-pressed={outcomeFilter === "loss"}
              onClick={() => setOutcomeFilter("loss")}
              className={cn(
                "relative h-8 rounded-sm px-2.5 font-medium transition-colors motion-reduce:transition-none",
                outcomeFilter === "loss"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              Losses
            </button>
          </div>

          {/* Media Filter */}
          <div role="group" aria-label="Filter by chart" className="relative flex h-9 items-center rounded-md border border-border bg-background p-0.5 text-[13px]">
            <button
              type="button"
              aria-pressed={mediaFilter === "all"}
              onClick={() => setMediaFilter("all")}
              className={cn(
                "relative h-8 rounded-sm px-2.5 font-medium transition-colors motion-reduce:transition-none",
                mediaFilter === "all"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              All Trades
            </button>
            <button
              type="button"
              aria-pressed={mediaFilter === "with-charts"}
              onClick={() => setMediaFilter("with-charts")}
              className={cn(
                "relative flex h-8 items-center gap-1 rounded-sm px-2.5 font-medium transition-colors motion-reduce:transition-none",
                mediaFilter === "with-charts"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              <LucideImage size={12} />
              With charts
            </button>
          </div>
        </div>
      </div>

      {/* ─── Scrollable Months of Selected Year (Only months with trades, latest first) ─── */}
      <div className="space-y-10">
        {monthGroups.map((group) => (
          <section
            key={group.key}
            aria-label={group.label}
            className="space-y-4"
          >
            {/* Month Section Header */}
            <div className="flex items-center justify-between border-b border-border/70 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-7 items-center justify-center rounded-lg bg-secondary/80 text-foreground border border-border/60">
                  <CalendarIcon size={14} />
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-foreground">
                  {group.label}
                </h2>

                {group.isCurrentMonth && (
                  <Badge variant="secondary" size="sm" className="font-medium text-[11px]">
                    <Sparkles size={12} className="mr-1" />
                    Current month
                  </Badge>
                )}
              </div>

              <span className="text-xs text-muted-foreground font-medium tabular-nums">
                {group.trades.length} {group.trades.length === 1 ? "trade" : "trades"}
              </span>
            </div>

            {/* Cards Grid */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {group.trades.map((trade) => (
                <JournalTradeCard
                  key={trade.id}
                  trade={trade}
                  currency={activeAccount?.currency || "USD"}
                  onClick={handleTradeClick}
                />
              ))}
            </div>
          </section>
        ))}

        {/* Empty State when no trades exist for selected year or filter match */}
        {monthGroups.length === 0 && (
          <section
            aria-label="Journal entries"
            className="flex min-h-[240px] flex-col items-center justify-center gap-4 rounded-xl border border-border bg-card/50 px-6 py-10 text-center sm:min-h-[280px]"
          >
            <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              {hasJournalFilters ? <Search size={18} /> : <CalendarIcon size={18} />}
            </div>
            <div className="max-w-md">
              <h3 className="text-lg font-semibold tracking-tight text-foreground">
                {hasJournalFilters
                  ? "No matching trades"
                  : `No trades in ${selectedYear}`}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {hasJournalFilters
                  ? "Try a different search or adjust the filters above."
                  : "Trades you record for this year will appear here."}
              </p>
            </div>
            {hasJournalFilters ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearchQuery("");
                  setOutcomeFilter("all");
                  setMediaFilter("all");
                }}
                className="h-9 rounded-md px-3 text-[13px]"
              >
                Reset filters
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => setLogModalOpen(true)}
                className="h-9 gap-1.5 rounded-md px-3 text-[13px] font-medium"
              >
                <Plus size={15} />
                Log a trade
              </Button>
            )}
          </section>
        )}
      </div>

      {/* ─── Detail & Lightbox Modal ─── */}
      <JournalDetailModal
        trade={selectedTrade}
        currency={activeAccount?.currency || "USD"}
        open={detailModalOpen}
        onOpenChange={setDetailModalOpen}
        onNavigatePrev={handleNavigatePrev}
        onNavigateNext={handleNavigateNext}
        hasPrev={currentTradeIndex > 0}
        hasNext={currentTradeIndex < filteredTrades.length - 1}
      />

      {/* ─── Log Trade Dialog ─── */}
      <LogTradeDialog
        open={logModalOpen}
        onOpenChange={setLogModalOpen}
        onTradeLogged={handleTradeLogged}
      />
    </div>
  );
}
