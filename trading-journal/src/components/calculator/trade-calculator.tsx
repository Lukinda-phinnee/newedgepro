"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Calculator, ChevronDown } from "lucide-react";
import { TradeCalculatorPanel } from "@/components/calculator/trade-calculator-panel";
import { shouldCloseFromKey, trapTabIndex } from "@/lib/calculator-ui-state.mjs";
import { cn } from "@/lib/utils";

/**
 * Persistent header trigger for the global trade calculator. Renders an
 * anchored (non-navigating) dropdown panel; the panel owns data loading so no
 * account/rule/FX requests happen until it is opened.
 */
export function TradeCalculator({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const root = containerRef.current;
      const initial = root?.querySelector<HTMLElement>("[data-calculator-panel] [data-calculator-initial-focus]");
      if (initial) {
        initial.focus();
        return;
      }
      const fallback = root?.querySelector<HTMLElement>("[data-calculator-panel] input, [data-calculator-panel] select, [data-calculator-panel] button");
      fallback?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    if (shouldCloseFromKey(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    if (event.key === "Tab" && containerRef.current) {
      const focusable = Array.from(containerRef.current.querySelectorAll<HTMLElement>(
        "button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex='-1'])",
      ));
      const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
      const nextIndex = trapTabIndex({
        key: event.key,
        shiftKey: event.shiftKey,
        activeIndex,
        count: focusable.length,
      });
      if (nextIndex !== null) {
        event.preventDefault();
        focusable[nextIndex]?.focus();
      }
    }
  };

  return (
    <div ref={containerRef} className={cn("relative", className)} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? "trade-calculator-panel" : undefined}
        title="Trade Calculator"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background/70 px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:h-9",
          open && "border-primary/40 bg-primary/10 text-primary",
        )}
      >
        <Calculator size={16} aria-hidden="true" />
        <span className="hidden sm:inline">Calculator</span>
        <span className="sr-only sm:hidden">Calculator</span>
        <ChevronDown
          size={13}
          aria-hidden="true"
          className={cn("text-muted-foreground transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
      {open && <TradeCalculatorPanel id="trade-calculator-panel" onClose={() => close(true)} />}
    </div>
  );
}
