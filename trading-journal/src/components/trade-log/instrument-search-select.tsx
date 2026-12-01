"use client";

import { useEffect, useRef, useState } from "react";
import { Search, Loader2, X, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface InstrumentItem {
  symbol: string;
  rawSymbol?: string;
  name: string;
  type: string;
  exchange: string;
}

interface InstrumentSearchSelectProps {
  id?: string;
  value: string;
  onChange: (symbol: string, meta?: InstrumentItem) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
}

export function InstrumentSearchSelect({
  id = "trade-symbol",
  value,
  onChange,
  placeholder = "Search pair (e.g. NQ, EURUSD, AAPL, Gold)...",
  required = false,
  className,
}: InstrumentSearchSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState(value || "");
  const [results, setResults] = useState<InstrumentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectedMeta, setSelectedMeta] = useState<InstrumentItem | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Sync external value changes
  useEffect(() => {
    if (value !== query && !isOpen) {
      setQuery(value);
    }
  }, [value, isOpen]);

  // Handle outside clicks to close dropdown
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        // If query was modified without selecting, keep the typed query as the symbol
        if (query.trim() && query.trim().toUpperCase() !== value) {
          onChange(query.trim().toUpperCase());
        } else if (!query.trim()) {
          setQuery(value);
        }
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [query, value, onChange]);

  // Online search with debounce
  useEffect(() => {
    if (!isOpen) return;

    const trimmed = query.trim();
    if (!trimmed) {
      // Fetch default popular suggestions when query is empty
      setLoading(true);
      fetch(`/api/instruments/search?q=NQ`)
        .then((r) => r.json())
        .then((data) => {
          setResults(data.instruments || []);
          setSelectedIndex(0);
        })
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
      return;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      fetch(`/api/instruments/search?q=${encodeURIComponent(trimmed)}`)
        .then((r) => r.json())
        .then((data) => {
          setResults(data.instruments || []);
          setSelectedIndex(0);
        })
        .catch(() => {
          setResults([]);
        })
        .finally(() => {
          setLoading(false);
        });
    }, 220);

    return () => clearTimeout(timer);
  }, [query, isOpen]);

  // Scroll active item into view
  useEffect(() => {
    if (listRef.current && results.length > 0) {
      const activeEl = listRef.current.children[selectedIndex] as HTMLElement | undefined;
      if (activeEl) {
        activeEl.scrollIntoView({ block: "nearest" });
      }
    }
  }, [selectedIndex, results.length]);

  const handleSelect = (item: InstrumentItem) => {
    onChange(item.symbol, item);
    setSelectedMeta(item);
    setQuery(item.symbol);
    setIsOpen(false);
  };

  const handleSelectCustom = () => {
    const custom = query.trim().toUpperCase();
    if (!custom) return;
    onChange(custom);
    setSelectedMeta(null);
    setQuery(custom);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        setIsOpen(true);
        e.preventDefault();
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < results.length ? prev + 1 : prev));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedIndex < results.length && results[selectedIndex]) {
        handleSelect(results[selectedIndex]);
      } else {
        handleSelectCustom();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
    }
  };

  const handleClear = () => {
    setQuery("");
    onChange("");
    setSelectedMeta(null);
    if (inputRef.current) {
      inputRef.current.focus();
    }
    setIsOpen(true);
  };

  const trimmedQuery = query.trim().toUpperCase();
  const hasExactMatch = results.some((r) => r.symbol.toUpperCase() === trimmedQuery);

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      <div className="relative flex items-center">
        <Search
          size={14}
          className="pointer-events-none absolute left-3 text-muted-foreground/60"
        />

        <input
          ref={inputRef}
          id={id}
          type="text"
          value={query}
          required={required}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "flex h-9 w-full min-w-0 rounded-md border border-input bg-background pl-8 pr-16 text-[13px] uppercase font-medium text-foreground transition-colors",
            "placeholder:text-muted-foreground/50 placeholder:normal-case placeholder:font-normal",
            "hover:border-border",
            "focus:outline-none focus:border-ring focus:ring-2 focus:ring-ring/30",
            isOpen && "border-ring ring-2 ring-ring/30"
          )}
        />

        <div className="absolute right-2.5 flex items-center gap-1">
          {loading && (
            <Loader2 size={14} className="animate-spin text-primary" />
          )}

          {query && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear instrument"
              className="inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Clear instrument"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Selected meta subtitle preview */}
      {selectedMeta && !isOpen && (
        <div className="mt-1 flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground">
          <span className="min-w-0 truncate text-foreground/80 font-medium">
            {selectedMeta.name}
          </span>
          {selectedMeta.exchange && (
            <span className="shrink-0 text-[11px] text-muted-foreground/70">
              · {selectedMeta.exchange}
            </span>
          )}
        </div>
      )}

      {/* Dropdown Popover */}
      {isOpen && (
        <div className="absolute left-0 top-full z-50 mt-1.5 w-full min-w-[300px] max-w-[420px] rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl animate-in fade-in-0 zoom-in-95 motion-reduce:animate-none">
          <ul ref={listRef} role="listbox" aria-label="Market symbols" className="max-h-56 overflow-y-auto py-1 space-y-0.5">
            {results.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              const isCurrent = item.symbol.toUpperCase() === value.toUpperCase();

              return (
                <li
                  role="option"
                  aria-selected={isSelected}
                  key={`${item.symbol}-${idx}`}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleSelect(item)}
                  className={cn(
                    "flex min-h-10 items-center gap-3 rounded-md px-2.5 py-2 text-[13px] cursor-pointer transition-colors motion-reduce:transition-none",
                    isSelected
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    isCurrent && !isSelected && "bg-muted/60"
                  )}
                >
                  <span className="min-w-0 flex-1 truncate text-left text-[12px] font-medium text-foreground">
                    {item.name}
                  </span>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.exchange && (
                    <span className="text-xs text-muted-foreground/70">
                        {item.exchange}
                      </span>
                    )}
                    {isCurrent && (
                      <Check size={12} className="text-emerald-400 ml-0.5" />
                    )}
                  </div>
                </li>
              );
            })}

            {results.length === 0 && !loading && (
              <div className="px-3 py-4 text-center text-[13px] text-muted-foreground">
                No market symbols found for &quot;{query}&quot;
              </div>
            )}

            {/* Custom symbol entry option */}
            {trimmedQuery && !hasExactMatch && (
              <li
                role="option"
                aria-selected={selectedIndex === results.length}
                onMouseEnter={() => setSelectedIndex(results.length)}
                onClick={handleSelectCustom}
                className={cn(
                  "border-t border-border mt-1 pt-1.5 flex min-h-10 items-center justify-between rounded-md px-2.5 py-2 text-[13px] cursor-pointer transition-colors motion-reduce:transition-none",
                  selectedIndex === results.length
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <span className="text-xs">Use custom ticker:</span>
                  <span className="font-semibold text-foreground bg-muted px-1.5 py-0.5 rounded text-[13px]">
                    {trimmedQuery}
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground/70">
                  Custom
                </span>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
