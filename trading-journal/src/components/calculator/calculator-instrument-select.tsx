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
      <div
        className="mb-3 inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-border/70 bg-muted/40 p-0.5"
        role="group"
        aria-label="Instrument category"
      >
        {CATEGORIES.map((entry) => (
          <button
            key={entry.value}
            type="button"
            aria-pressed={category === entry.value}
            onClick={() => onCategoryChange(entry.value)}
            className={cn(
              "min-h-8 rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              category === entry.value
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>
      <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-foreground/80">
        Instrument
      </label>
      <div className="relative">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={open && active ? `${listId}-option-${activeIndex}` : undefined}
          value={open ? query : value}
          placeholder="Search symbol, e.g. EURUSD or AAPL"
          autoComplete="off"
          spellCheck={false}
          className="flex h-11 w-full rounded-lg border border-border/80 bg-background/50 pl-9 pr-9 text-[15px] text-foreground shadow-xs transition-colors placeholder:text-muted-foreground/60 hover:border-border focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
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
          <Loader2 size={15} aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Instrument suggestions"
          className="absolute left-0 right-0 z-50 mt-2 max-h-64 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 shadow-xl shadow-black/15"
        >
          {loading && results.length === 0 && (
            <li className="px-3 py-2.5 text-[13px] text-muted-foreground">Searching instruments…</li>
          )}
          {!loading && error && (
            <li className="px-3 py-2.5 text-[13px] leading-relaxed text-amber-600 dark:text-amber-400">{error}</li>
          )}
          {!loading && !error && results.length === 0 && (
            <li className="px-3 py-2.5 text-[13px] leading-relaxed text-muted-foreground">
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
                "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left",
                index === activeIndex ? "bg-accent text-foreground" : "text-foreground/90 hover:bg-accent/70",
              )}
            >
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-[14px] font-semibold">
                  {item.symbol}
                  <span className="text-[13px] font-normal text-muted-foreground">{item.type}</span>
                </span>
                <span className="block truncate text-[13px] text-muted-foreground">{item.name}</span>
              </span>
              {index === activeIndex && <Check size={15} aria-hidden="true" className="shrink-0 text-muted-foreground" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
