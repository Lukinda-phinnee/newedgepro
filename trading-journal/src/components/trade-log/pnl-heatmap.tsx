"use client";

import { useMemo } from "react";
import type { MonthTradeSummary, Trade } from "@/types/trade";

interface PnlHeatmapProps {
  trades: Trade[];
  month: MonthTradeSummary;
  currency: string;
  accountBalance: number;
}

export function PnlHeatmap({ trades, month, currency, accountBalance }: PnlHeatmapProps) {
  const { profit, loss } = useMemo(() => {
    const prefix = `${month.year}-${String(month.month + 1).padStart(2, "0")}`;
    let profit = 0;
    let loss = 0;
    for (const trade of trades) {
      if (trade.status !== "closed") continue;
      const date = (trade.closedAt || trade.openedAt).slice(0, 10);
      if (!date.startsWith(prefix)) continue;
      if (trade.pnl > 0) profit += trade.pnl;
      if (trade.pnl < 0) loss += Math.abs(trade.pnl);
    }
    return { profit, loss };
  }, [trades, month.year, month.month]);

  const split = profit + loss > 0 ? (profit / (profit + loss)) * 100 : 50;
  const format = (value: number) => `${currency} ${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  return (
    <div role="img" aria-label={`Monthly profit ${format(profit)}, loss ${format(loss)}, account balance ${format(accountBalance)}`}
      className="w-full">
      <div aria-hidden="true" className="relative mb-1 h-5 text-xs font-semibold tabular-nums sm:text-sm">
        <span className="absolute left-0 text-emerald-700 dark:text-emerald-400">{format(profit)}</span>
        <span className="absolute right-0 text-rose-700 dark:text-rose-400">-{format(loss)}</span>
        <span className="absolute whitespace-nowrap text-foreground"
          style={{ left: `${split}%`, transform: `translateX(-${split}%)` }}>
          {format(accountBalance)}
        </span>
      </div>
      <div aria-hidden="true" className="flex h-[2px] w-full">
        <div className="bg-emerald-600" style={{ width: `${split}%` }} />
        <div className="bg-rose-600" style={{ width: `${100 - split}%` }} />
      </div>
    </div>
  );
}
