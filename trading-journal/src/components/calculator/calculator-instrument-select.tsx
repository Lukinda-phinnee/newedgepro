"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { nextActiveIndex } from "@/lib/calculator-ui-state.mjs";

export type CalculatorCategoryFilter = "all" | "forex" | "stocks" | "futures" | "crypto";

interface InstrumentResult {
  symbol: string;
  rawSymbol?: string;
  name: string;
  type: string;
  exchange: string;
}

const CATEGORIES: Array<{ value: CalculatorCategoryFilter; label: string; sample: string }> = [
  { value: "all", label: "All", sample: "NQ" },
  { value: "forex", label: "Forex", sample: "EURUSD" },
  { value: "stocks", label: "Stocks", sample: "AAPL" },
  { value: "futures", label: "Futures", sample: "NQ" },
  { value: "crypto", label: "Crypto", sample: "BTCUSD" },
];

const TYPE_FILTERS: Record<Exclude<CalculatorCategoryFilter, "all">, string[]> = {
  forex: ["forex"],
  stocks: ["equity", "etf"],
  futures: ["futures"],
  crypto: ["crypto"],
};

function matchesCategory(item: InstrumentResult, category: CalculatorCategoryFilter) {
  if (category === "all") return true;
  return TYPE_FILTERS[category].includes(String(item.type ?? "").trim().toLowerCase());
}

export function CalculatorInstrumentSelect({
  id,
  value,
  onChange,
  category,
  onCategoryChange,
}: {
  id?: string;
  value: string;
  onChange: (symbol: string) => void;
  category: CalculatorCategoryFilter;
  onCategoryChange: (category: CalculatorCategoryFilter) => void;
}) {
  const generatedId = useId();
  const inputId = id ?? `calculator-instrument-${generatedId}`;
  const listId = `${inputId}-list`;
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<InstrumentResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
    const sample = CATEGORIES.find((entry) => entry.value === category)?.sample ?? "NQ";
    const term = query.trim() || sample;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      setError(null);
      fetch(`/api/instruments/search?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error("Instrument search is unavailable.");
          return data as { instruments?: InstrumentResult[] };
        })
        .then((data) => {
          setResults((data.instruments ?? []).filter((item) => matchesCategory(item, category)));
          setActiveIndex(0);
        })
        .catch((requestError: unknown) => {
          if (requestError instanceof DOMException && requestError.name === "AbortError") return;
          setResults([]);
          setError("Instrument search is unavailable. Type a symbol and press Enter to use it.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, open, category]);

  const commitTyped = () => {
    const cleaned = query.trim().toUpperCase();
    if (cleaned && cleaned !== value) onChange(cleaned);
  };

  const select = (item: InstrumentResult) => {
    onChange(item.symbol);
    setQuery(item.symbol);
    setOpen(false);
    inputRef.current?.focus();
  };

  const active = results[activeIndex];

  return (
    <div ref={containerRef} className="relative">
      <div className="mb-1.5 flex flex-wrap items-center gap-1" role="group" aria-label="Instrument category">
        {CATEGORIES.map((entry) => (
          <button
            key={entry.value}
            type="button"
            aria-pressed={category === entry.value}
            onClick={() => onCategoryChange(entry.value)}
            className={cn(
              "rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              category === entry.value
                ? "border-primary/50 bg-primary/10 text-foreground"
                : "border-border/60 bg-background/40 text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <label htmlFor={inputId} className="mb-1 block text-[11px] font-medium text-muted-foreground">
        Instrument
      </label>
      <div className="relative">
        <Search size={13} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={open && active ? `${listId}-option-${activeIndex}` : undefined}
          value={open ? query : value}
          placeholder="Search Forex, stocks, futures, crypto…"
          autoComplete="off"
          spellCheck={false}
          className="flex h-9 w-full rounded-lg border border-border/80 bg-background/50 pl-8 pr-3 text-[13px] text-foreground shadow-xs transition-colors placeholder:text-muted-foreground/60 hover:border-border focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setQuery(value);
            setOpen(true);
          }}
          onBlur={(event) => {
            if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
              commitTyped();
              setOpen(false);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
              event.preventDefault();
              setOpen(true);
              setActiveIndex((current) => nextActiveIndex({ key: event.key, activeIndex: current, count: results.length }));
              return;
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (open && active) select(active);
              else {
                commitTyped();
                setOpen(false);
              }
              return;
            }
            if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {loading && (
          <Loader2 size={13} aria-hidden="true" className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Instrument suggestions"
          className="absolute left-0 right-0 z-50 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-xl"
        >
          {loading && results.length === 0 && (
            <li className="px-2 py-2 text-[11px] text-muted-foreground">Searching instruments…</li>
          )}
          {!loading && error && (
            <li className="px-2 py-2 text-[11px] text-amber-600 dark:text-amber-400">{error}</li>
          )}
          {!loading && !error && results.length === 0 && (
            <li className="px-2 py-2 text-[11px] text-muted-foreground">
              No listed instruments match. Press Enter to use “{query.trim().toUpperCase() || "—"}”.
            </li>
          )}
          {results.map((item, index) => (
            <li
              key={`${item.symbol}-${item.type}-${index}`}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => select(item)}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left",
                index === activeIndex ? "bg-accent text-foreground" : "text-foreground/90 hover:bg-accent/70",
              )}
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[12px] font-semibold">
                  {item.symbol}
                  <span className="rounded border border-border/60 px-1 py-px text-[9px] font-normal text-muted-foreground">{item.type}</span>
                </span>
                <span className="block truncate text-[10px] text-muted-foreground">{item.name}</span>
              </span>
              {index === activeIndex && <Check size={12} aria-hidden="true" className="shrink-0 text-muted-foreground" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
