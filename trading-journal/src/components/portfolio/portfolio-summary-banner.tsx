"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  Shield,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { TradingAccount, PortfolioSummary } from "@/types/account";

interface PortfolioSummaryBannerProps {
  accounts: TradingAccount[];
  summary: PortfolioSummary;
}

export function PortfolioSummaryBanner({
  accounts,
  summary,
}: PortfolioSummaryBannerProps) {
  const isProfitable = summary.totalPnl >= 0;

  // Compute daily loss & drawdown allowance across accounts
  const totalDailyLossAllowance = accounts.reduce(
    (sum, a) => sum + a.startingBalance * (a.maxDailyLossPercent / 100),
    0,
  );
  const totalDrawdownAllowance = accounts.reduce(
    (sum, a) => sum + a.startingBalance * (a.maxDrawdownPercent / 100),
    0,
  );

  return (
    <div className="space-y-6">
      {/* Metric Cards Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Equity */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[13px] font-medium text-muted-foreground">Consolidated Equity</span>
            <Wallet size={16} className="text-primary" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
            {summary.primaryCurrency} {summary.totalEquity.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Starting: {summary.primaryCurrency} {summary.totalStartingBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
          </p>
        </div>

        {/* Total Net P&L */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[13px] font-medium text-muted-foreground">Portfolio Net Return</span>
            <TrendingUp size={16} className={isProfitable ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"} />
          </div>
          <div className={`mt-3 text-2xl font-semibold tracking-tight ${isProfitable ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"}`}>
            {isProfitable ? "+" : ""}
            {summary.primaryCurrency} {summary.totalPnl.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="mt-1 flex items-center text-[12px] font-medium text-muted-foreground">
            {isProfitable ? (
              <ArrowUpRight size={13} className="text-emerald-700 dark:text-emerald-400 mr-0.5" />
            ) : (
              <ArrowDownRight size={13} className="text-rose-700 dark:text-rose-400 mr-0.5" />
            )}
            <span className={isProfitable ? "text-emerald-700 dark:text-emerald-400 font-semibold" : "text-rose-700 dark:text-rose-400 font-semibold"}>
              {isProfitable ? "+" : ""}
              {summary.totalPnlPercent.toFixed(2)}%
            </span>
            <span className="ml-1 text-muted-foreground/80">cumulative return</span>
          </p>
        </div>

        {/* Daily Loss Guardrail Capacity */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[13px] font-medium text-muted-foreground">Daily Loss Capacity</span>
            <Shield size={16} className="text-amber-700 dark:text-amber-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
            {summary.primaryCurrency} {totalDailyLossAllowance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Aggregated max daily loss limits
          </p>
        </div>

        {/* Active Accounts Breakdown */}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[13px] font-medium text-muted-foreground">Monitored Accounts</span>
            <ShieldCheck size={16} className="text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
            {summary.activeAccounts}{" "}
            <span className="text-sm font-normal text-muted-foreground">
              / {summary.totalAccounts} active
            </span>
          </div>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {summary.demoAccounts} demo · {summary.liveAccounts} live
          </p>
        </div>
      </div>
    </div>
  );
}
