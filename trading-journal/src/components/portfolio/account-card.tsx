"use client";

import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronRight,
  DollarSign,
  MoreVertical,
  RotateCcw,
  Sliders,
  Star,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TradingAccount } from "@/types/account";
import { useEffect, useRef, useState } from "react";

interface AccountCardProps {
  account: TradingAccount;
  onSetDefault: (accountId: string) => void;
  onEdit: (account: TradingAccount) => void;
  onReset: (account: TradingAccount) => void;
  onDelete: (account: TradingAccount) => void;
}

export function AccountCard({
  account,
  onSetDefault,
  onEdit,
  onReset,
  onDelete,
}: AccountCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (menuOpen) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [menuOpen]);

  const isDemo = account.accountType === "demo";
  const netPnl = account.currentBalance - account.startingBalance;
  const netPnlPercent =
    account.startingBalance > 0 ? (netPnl / account.startingBalance) * 100 : 0;
  const isProfitable = netPnl >= 0;

  // Status badge style
  const getStatusBadge = () => {
    switch (account.status) {
      case "passed":
        return {
          label: "Target Met",
          className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
        };
      case "breached":
        return {
          label: "Breached",
          className: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20",
        };
      case "paused":
        return {
          label: "Paused",
          className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
        };
      case "archived":
        return {
          label: "Archived",
          className: "bg-secondary/50 text-muted-foreground border-border",
        };
      default:
        return {
          label: "Active",
          className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
        };
    }
  };

  const statusBadge = getStatusBadge();

  return (
    <div
      className={`group relative flex flex-col justify-between rounded-xl border bg-card p-4 transition-colors duration-200 ${
        account.isDefault
          ? "border-primary/50 ring-1 ring-primary/20"
          : "border-border hover:border-ring/50"
      }`}
    >
      <div>
        {/* Top Header Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-semibold  ${
                isDemo
                  ? "bg-primary/10 text-primary border border-primary/25"
                  : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25"
              }`}
            >
              {isDemo ? <BriefcaseBusiness size={11} /> : <DollarSign size={11} />}
              {isDemo ? "Demo / Practice" : "Live Account"}
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[12px] font-medium ${statusBadge.className}`}
            >
              <span className="size-1.5 rounded-full bg-current" />
              {statusBadge.label}
            </span>

            {account.isDefault && (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[12px] font-medium text-amber-700 dark:text-amber-300">
                <Star size={11} className="fill-current" />
                Active Primary
              </span>
            )}
          </div>

          {/* More menu */}
          <div className="relative">
            <button
              type="button"
              ref={menuButtonRef}
              onClick={() => setMenuOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? `account-menu-${account.id}` : undefined}
              className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Account actions menu"
            >
              <MoreVertical size={16} />
            </button>

            {menuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setMenuOpen(false)}
                />
                <div
                  id={`account-menu-${account.id}`}
                  ref={menuRef}
                  role="menu"
                  onKeyDown={(event) => {
                    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
                    if (event.key === "Escape") {
                      event.preventDefault();
                      setMenuOpen(false);
                      menuButtonRef.current?.focus();
                      return;
                    }
                    if (items.length === 0) return;
                    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                      event.preventDefault();
                      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
                      const nextIndex = event.key === "Home"
                        ? 0
                        : event.key === "End"
                        ? items.length - 1
                        : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
                      items[nextIndex].focus();
                    }
                  }}
                  className="absolute right-0 top-full z-30 mt-1 w-52 rounded-lg border border-border bg-popover p-1.5 text-[13px] shadow-lg"
                >
                  {!account.isDefault && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSetDefault(account.id);
                      }}
                      role="menuitem"
                      tabIndex={-1}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Star size={13} />
                      <span>Set as active primary</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onEdit(account);
                    }}
                    role="menuitem"
                    tabIndex={-1}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Sliders size={13} />
                    <span>Edit guardrails & info</span>
                  </button>
                  {isDemo && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onReset(account);
                      }}
                      role="menuitem"
                      tabIndex={-1}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-amber-700 transition-colors hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-300"
                    >
                      <RotateCcw size={13} />
                      <span>Reset demo balance</span>
                    </button>
                  )}
                  <Link
                    href={`/trade-log?account=${account.id}`}
                    role="menuitem"
                    tabIndex={-1}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setMenuOpen(false)}
                  >
                    <TrendingUp size={13} />
                    <span>View account trades</span>
                  </Link>
                  <div className="my-1 border-t border-border/60" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete(account);
                    }}
                    role="menuitem"
                    tabIndex={-1}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 size={13} />
                    <span>Delete account</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Account Title & Broker */}
        <div className="mt-3.5">
          <h3 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
            {account.name}
          </h3>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {account.brokerName || (isDemo ? "Simulated Practice" : "Personal Broker")}{" "}
            {account.accountNumber ? `· ${account.accountNumber}` : ""}
          </p>
        </div>

        {/* Balance & P&L Block */}
        <div className="mt-4 rounded-xl border border-border/60 bg-muted/40 p-3.5 sm:p-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <span className="text-[12px] font-medium text-muted-foreground">
                Current Equity
              </span>
              <div className="text-2xl font-semibold tracking-tight text-foreground">
                {account.currency} {account.currentBalance.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>

            <div className="text-right">
              <span className="text-[12px] font-medium text-muted-foreground">
                Net Return
              </span>
              <div
                className={`flex items-center justify-end text-sm font-semibold sm:text-base ${
                  isProfitable ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
                }`}
              >
                {isProfitable ? (
                  <ArrowUpRight size={16} className="inline" />
                ) : (
                  <ArrowDownRight size={16} className="inline" />
                )}
                <span>
                  {isProfitable ? "+" : ""}
                  {netPnl.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="ml-1 text-[13px] opacity-90">
                  ({isProfitable ? "+" : ""}
                  {netPnlPercent.toFixed(2)}%)
                </span>
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-border/40 pt-2 text-[12px] text-muted-foreground">
            <span>Starting Capital</span>
            <span className="font-medium text-foreground/80">
              {account.currency} {account.startingBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      </div>

      {/* Footer Action Buttons */}
      <div className="mt-5 flex items-center justify-between gap-2 border-t border-border/50 pt-4">
        {!account.isDefault ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSetDefault(account.id)}
            className="h-9 gap-1 rounded-md px-3 text-[13px] hover:border-primary/40 hover:text-primary"
          >
            <Star size={12} />
            Set as Primary
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-primary">
            <CheckCircle2 size={13} />
            Primary Account
          </span>
        )}

        <div className="flex items-center gap-1.5">
          {isDemo && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onReset(account)}
              title="Reset simulated balance"
              className="size-9 rounded-md p-0 text-muted-foreground hover:bg-accent hover:text-amber-700 dark:hover:text-amber-300"
            >
              <RotateCcw size={14} />
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onEdit(account)}
            className="h-9 gap-1 rounded-md px-3 text-[13px]"
          >
            <Sliders size={12} />
            Guardrails
          </Button>
        </div>
      </div>
    </div>
  );
}
