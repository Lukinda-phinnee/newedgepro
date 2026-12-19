"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  Table as TableIcon,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveAccount } from "@/components/active-account-context";
import { buildMonthCalendar } from "@/lib/trade-calendar";
import { PnlHeatmap } from "@/components/trade-log/pnl-heatmap";
import { TradeCalendarView } from "@/components/trade-log/trade-calendar-view";
import { TradeTableView } from "@/components/trade-log/trade-table-view";
import { useOperationFeedback } from "@/components/ui/operation-feedback";
import { LogTradeDialog } from "@/components/trade-log/log-trade-dialog";
import type { Trade } from "@/types/trade";

interface TradeLogViewProps {
  initialTrades: Trade[];
}

export function TradeLogView({ initialTrades }: TradeLogViewProps) {
  const { activeAccount, refreshAccounts } = useActiveAccount();
  const { showFeedback, confirmAction } = useOperationFeedback();

  // Local trades state (synced with mutations)
  const [trades, setTrades] = useState<Trade[]>(initialTrades);
  useEffect(() => {
    setTrades(initialTrades);
  }, [initialTrades]);

  useEffect(() => {
    const handleTradeCreated = (event: Event) => {
      const trade = (event as CustomEvent<Trade>).detail;
      if (!trade) return;
      setTrades((current) => [trade, ...current.filter((item) => item.id !== trade.id)]);
    };
    window.addEventListener("trade-log:created", handleTradeCreated);
    return () => window.removeEventListener("trade-log:created", handleTradeCreated);
  }, []);

  // Active view: 'calendar' or 'table'
  const [activeView, setActiveView] = useState<"calendar" | "table">("calendar");

  // Selected calendar month/year
  const today = new Date();
  const [selectedYear, setSelectedYear] = useState<number>(today.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(today.getMonth()); // 0-indexed

  // Modals state
  const [logModalOpen, setLogModalOpen] = useState(false);


  // Month navigation handlers
  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear((prev) => prev - 1);
    } else {
      setSelectedMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear((prev) => prev + 1);
    } else {
      setSelectedMonth((prev) => prev + 1);
    }
  };

  const handleToday = () => {
    const now = new Date();
    setSelectedYear(now.getFullYear());
    setSelectedMonth(now.getMonth());
  };

  // Compute month calendar data
  const monthSummary = useMemo(() => {
    return buildMonthCalendar(trades, selectedYear, selectedMonth);
  }, [trades, selectedYear, selectedMonth]);

  // Handlers for mutations
  const handleTradeLogged = (newTrade: Trade) => {
    setTrades((prev) => [newTrade, ...prev]);
    window.dispatchEvent(new Event("trade-log:updated"));
    showFeedback({ kind: "success", title: "Trade logged", description: `${newTrade.side.toUpperCase()} ${newTrade.symbol} was added to your journal.` });
  };

  const handleDeleteTrade = async (id: string) => {
    const trade = trades.find((item) => item.id === id);
    if (!(await confirmAction({ title: "Delete this trade?", description: `“${trade?.symbol ?? "This trade"}” will be removed from your journal. This can’t be undone.`, confirmLabel: "Delete trade" }))) {
      return;
    }
    try {
      const res = await fetch(`/api/trades/${id}`, { method: "DELETE" });
      if (res.ok) {
        setTrades((prev) => prev.filter((t) => t.id !== id));
        window.dispatchEvent(new Event("trade-log:updated"));
        showFeedback({ kind: "success", title: "Trade deleted", description: "The trade was removed from your journal." });
      } else {
        showFeedback({ kind: "failure", title: "Trade wasn’t deleted", description: "The server couldn’t remove this trade. Please try again." });
      }
    } catch (error) {
      showFeedback({ kind: "failure", title: "Trade wasn’t deleted", description: error instanceof Error ? error.message : "Please check your connection and try again." });
    }
  };

  return (
    <div className="apple-ui w-full space-y-7">
      {/* Header Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Trade Log
          </h1>
        </div>

        {/* View Switcher & Action Button */}
        <div className="flex items-center gap-2.5">
          {/* View Toggle */}
          <div role="group" aria-label="Trade log view" className="flex h-9 items-center rounded-md border border-border bg-background p-0.5">
            <button
              type="button"
              aria-pressed={activeView === "calendar"}
              onClick={() => setActiveView("calendar")}
              className={`flex h-8 items-center gap-1.5 rounded-sm px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none ${
                activeView === "calendar"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <CalendarIcon size={14} />
              <span>Calendar</span>
            </button>
            <button
              type="button"
              aria-pressed={activeView === "table"}
              onClick={() => setActiveView("table")}
              className={`flex h-8 items-center gap-1.5 rounded-sm px-3 text-[13px] font-medium transition-colors motion-reduce:transition-none ${
                activeView === "table"
                  ? "bg-primary/10 text-primary font-semibold"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              <TableIcon size={14} />
              <span>Table</span>
            </button>
          </div>

          {/* Log Trade Button */}
          <Button
            onClick={() => setLogModalOpen(true)}
            className="h-9 gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 motion-reduce:transition-none"
          >
            <Plus size={15} />
            Log a trade
          </Button>
        </div>
      </div>

      {/* Main Content: Calendar View vs Table View */}
      {activeView === "calendar" ? (
        <TradeCalendarView
          monthSummary={monthSummary}
          monthlyPnlBar={
            <PnlHeatmap
              trades={trades}
              month={monthSummary}
              currency={activeAccount?.currency || "USD"}
              accountBalance={activeAccount?.currentBalance ?? 0}
            />
          }
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
          onToday={handleToday}
          currency={activeAccount?.currency || "USD"}
          onLogTradeClick={() => setLogModalOpen(true)}
        />
      ) : (
        <TradeTableView
          trades={trades}
          onTradeUpdated={(updated) => {
            setTrades((current) => current.map((trade) => trade.id === updated.id ? updated : trade));
            window.dispatchEvent(new Event("trade-log:updated"));
            void fetch("/api/accounts").then((response) => response.ok ? response.json() : null).then((data) => {
              if (Array.isArray(data?.accounts)) refreshAccounts(data.accounts);
            }).catch(() => undefined);
            showFeedback({ kind: "success", title: "Trade closed", description: `${updated.symbol} closed with ${updated.pnl >= 0 ? "a gain" : "a loss"} of ${activeAccount?.currency ?? "USD"} ${Math.abs(updated.pnl).toFixed(2)}.` });
          }}
          onDeleteTrade={handleDeleteTrade}
          onLogTradeClick={() => setLogModalOpen(true)}
          currency={activeAccount?.currency || "USD"}
        />
      )}

      {/* Log Trade Modal Dialog */}
      <LogTradeDialog
        open={logModalOpen}
        onOpenChange={setLogModalOpen}
        onTradeLogged={handleTradeLogged}
      />
    </div>
  );
}
