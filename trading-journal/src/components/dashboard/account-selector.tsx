"use client";

import { useState, useRef, useEffect } from "react";
import { Check, ChevronDown, ChevronsUpDown } from "lucide-react";
import { useActiveAccount } from "@/components/active-account-context";
import { cn } from "@/lib/utils";

export function AccountSelector() {
  const { accounts, activeAccount, setActiveAccount, isSwitching } =
    useActiveAccount();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open]);

  if (!activeAccount) return null;

  return (
    <div ref={containerRef} className="relative hidden md:block">
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Select trading account"
        className={cn(
          "flex h-9 items-center gap-2 rounded-md border px-2.5 text-[13px] transition-colors duration-150 motion-reduce:transition-none",
          "border-border bg-background/70 text-foreground",
          "hover:bg-accent hover:text-accent-foreground",
          open && "bg-accent text-accent-foreground ring-2 ring-ring/40",
          isSwitching && "opacity-70 pointer-events-none",
        )}
      >
        <span
          className={cn(
            "size-2 rounded-full shrink-0",
            activeAccount.accountType === "live"
              ? "bg-emerald-400"
              : "bg-primary",
          )}
        />
        <span className="font-medium truncate max-w-[110px]">
          {activeAccount.name}
        </span>
        <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
          {activeAccount.currency}{" "}
          {activeAccount.currentBalance.toLocaleString("en-US", {
            maximumFractionDigits: 0,
          })}
        </span>
        <ChevronsUpDown
          size={12}
          className="shrink-0 text-muted-foreground/60"
        />
      </button>

      {/* Dropdown */}
      {open && (
        <div
          role="listbox"
          aria-label="Trading accounts"
          className={cn(
            "absolute right-0 top-[calc(100%+6px)] z-50 w-[280px]",
            "rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl shadow-black/20",
            "animate-in fade-in slide-in-from-top-1 duration-150 motion-reduce:animate-none",
          )}
        >
          {/* Header */}
          <div className="px-2.5 py-2">
            <p className="text-xs font-medium text-muted-foreground">
              Switch account
            </p>
          </div>

          {/* Account list */}
          <div className="max-h-[280px] overflow-y-auto space-y-0.5">
            {accounts.map((account) => {
              const isSelected = account.id === activeAccount.id;
              const pnl = account.currentBalance - account.startingBalance;
              const pnlPos = pnl >= 0;

              return (
                <button
                  key={account.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    if (!isSelected) {
                      setActiveAccount(account.id);
                    }
                    setOpen(false);
                  }}
                  className={cn(
                    "flex min-h-[56px] w-full items-center gap-3 rounded-md px-2.5 py-2.5 text-left text-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent motion-reduce:transition-none",
                    isSelected
                      ? "bg-accent text-accent-foreground"
                      : "",
                  )}
                >
                  {/* Status dot */}
                  <span
                    className={cn(
                      "size-2 rounded-full shrink-0",
                      account.accountType === "live"
                        ? "bg-emerald-400"
                        : "bg-primary",
                    )}
                  />

                  {/* Info */}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium">
                        {account.name}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold capitalize",
                          account.accountType === "live"
                            ? "bg-emerald-500/10 text-emerald-400"
                            : "bg-primary/10 text-primary",
                        )}
                      >
                        {account.accountType}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span className="tabular-nums">
                        {account.currency}{" "}
                        {account.currentBalance.toLocaleString("en-US", {
                          maximumFractionDigits: 0,
                        })}
                      </span>
                      <span className="text-muted-foreground/40">·</span>
                      <span
                        className={cn(
                          "tabular-nums font-medium",
                          pnlPos
                            ? "text-emerald-400"
                            : "text-rose-400",
                        )}
                      >
                        {pnlPos ? "+" : ""}
                        {pnl.toLocaleString("en-US", {
                          maximumFractionDigits: 0,
                        })}
                      </span>
                    </span>
                  </span>

                  {/* Check mark */}
                  {isSelected && (
                    <Check
                      size={14}
                      className="shrink-0 text-primary"
                      strokeWidth={2.5}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Separator + Manage link */}
          <div className="mt-1 border-t border-border/70 pt-1">
            <a
              href="/portfolio-hub"
              className="flex min-h-10 items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-primary transition-colors hover:bg-accent motion-reduce:transition-none"
              onClick={() => setOpen(false)}
            >
              Manage accounts in Portfolio Hub
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
