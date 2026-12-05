"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { useActiveAccount } from "@/components/active-account-context";
import { InstrumentSearchSelect } from "@/components/trade-log/instrument-search-select";
import { calculatePipInfo } from "@/lib/pips";
import { calculateForexNotional, calculateForexPipInfo, calculateForexPnl, getForexPair } from "@/lib/forex-financials.mjs";
import { cn } from "@/lib/utils";
import type { Trade } from "@/types/trade";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target?.result as string;
      const img = new window.Image();
      img.onload = () => {
        const maxWidth = 1920;
        const maxHeight = 1080;
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            resolve(canvas.toDataURL("image/jpeg", 0.88));
            return;
          }
        }
        resolve(src);
      };
      img.onerror = () => resolve(src);
      img.src = src;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

interface LogTradeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTradeLogged: (trade: Trade) => void;
}

const POPULAR_STRATEGIES = [
  "None",
  "Opening Range Breakout",
  "VWAP Rejection",
  "Fair Value Gap",
  "Break & Retest",
  "Liquidity Sweep",
  "Key Level Reversal",
  "Trend Continuation",
  "Other / Custom",
];

const MARKET_SESSIONS = [
  "Sydney",
  "Tokyo",
  "London",
  "New York",
  "London / New York Overlap",
  "Off-Hours",
];

const MARKET_ConditionS = [
  "Trend",
  "Range",
  "Breakout",
  "Reversal",
  "Choppy",
  "Low Volatility",
  "High Volatility",
  "News-Driven",
];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-t border-border pt-5 pb-1 first:border-t-0 first:pt-0">
      <span className="text-sm font-semibold text-foreground">{children}</span>
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}

export function LogTradeDialog({
  open,
  onOpenChange,
  onTradeLogged,
}: LogTradeDialogProps) {
  const { showFeedback, showProcessing } = useOperationFeedback();
  const { accounts, activeAccount } = useActiveAccount();

  const [accountId, setAccountId] = useState(activeAccount?.id || accounts[0]?.id || "");
  const [symbol, setSymbol] = useState("");
  const [side, setSide] = useState<"long" | "short">("long");
  const [entryPrice, setEntryPrice] = useState("");
  const [exitPrice, setExitPrice] = useState("");
  const [quantity, setQuantity] = useState("0.1");
  const [fees, setFees] = useState("0");
  const [manualGrossPnl, setManualGrossPnl] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [plannedEntry, setPlannedEntry] = useState("");
  const [isPlanned, setIsPlanned] = useState<boolean>(true);
  const [strategy, setStrategy] = useState("None");
  const [playbookCatalog, setPlaybookCatalog] = useState<{ accountId: string; names: string[] } | null>(null);
  const [customStrategy, setCustomStrategy] = useState("");
  const [marketSession, setMarketSession] = useState("");
  const [marketCondition, setMarketCondition] = useState("Trend");
  const [confidence, setConfidence] = useState<number>(0);
  const [openedAt, setOpenedAt] = useState(new Date().toISOString().slice(0, 16));
  const [notes, setNotes] = useState("");
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playbookNames = playbookCatalog?.accountId === accountId ? playbookCatalog.names : [];

  // Handle files compression & addition
  const handleFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;

    try {
      const compressedList = await Promise.all(list.map((f) => compressImage(f)));
      setScreenshots((prev) => [...prev, ...compressedList]);
    } catch (err) {
      console.error("Error processing screenshots:", err);
    }
  }, []);

  useEffect(() => {
    if (!open || !accountId) return;

    const controller = new AbortController();
    fetch(`/api/strategies?accountId=${encodeURIComponent(accountId)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load playbooks");
        return (await response.json()) as { strategies?: Array<{ name?: string }> };
      })
      .then((data) => {
        const popularNames = new Set(POPULAR_STRATEGIES.map((name) => name.toLowerCase()));
        const names = [...new Set((data.strategies ?? [])
          .map((item) => item.name?.trim())
          .filter((name): name is string => typeof name === "string" && name.length > 0 && !popularNames.has(name.toLowerCase())))];
        setPlaybookCatalog({ accountId, names });
      })
      .catch((loadError: unknown) => {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        setPlaybookCatalog({ accountId, names: [] });
      });

    return () => controller.abort();
  }, [open, accountId]);

  // Global paste handler: Ctrl+V chart screenshots directly while logging trade
  useEffect(() => {
    if (!open) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const file = items[i].getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        handleFiles(imageFiles);
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [open, handleFiles]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleRemoveScreenshot = (index: number) => {
    setScreenshots((prev) => prev.filter((_, i) => i !== index));
    if (lightboxIndex === index) {
      setLightboxIndex(null);
    } else if (lightboxIndex !== null && lightboxIndex > index) {
      setLightboxIndex(lightboxIndex - 1);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  // Live PnL calculation
  const entryNum = Number(entryPrice) || 0;
  const exitNum = Number(exitPrice) || 0;
  const qtyNum = Number(quantity) || 0;
  const selectedAccount = accounts.find((account) => account.id === accountId) ?? activeAccount;
  const accountCurrency = selectedAccount?.currency.toUpperCase() ?? "USD";
  const forexPair = getForexPair(symbol);
  let calculatedPnl: number | null = null;
  let calculatedPnlPercent: number | null = null;
  let pnlCalculationError: string | null = null;
  if (forexPair && entryNum > 0 && exitNum > 0 && qtyNum > 0) {
    try {
      const financialInputs = {
        symbol,
        side,
        entryPrice: entryNum,
        exitPrice: exitNum,
        quantityLots: qtyNum,
        contractSize: 100_000,
        accountCurrency,
        fees: Number(fees || 0),
      };
      calculatedPnl = calculateForexPnl(financialInputs);
      const notional = calculateForexNotional(financialInputs);
      calculatedPnlPercent = notional > 0 ? (calculatedPnl / notional) * 100 : null;
    } catch (calculationError) {
      pnlCalculationError = calculationError instanceof Error ? calculationError.message : "P&L requires verified Forex specifications.";
    }
  } else if (!forexPair && exitNum > 0 && manualGrossPnl !== "") {
    calculatedPnl = Number(manualGrossPnl) - Number(fees || 0);
  }

  // Live auto calculation of pips and risk/reward
  const pipInfo = useMemo(() => {
    const exit = exitNum > 0 ? exitNum : null;
    const stop = stopLoss ? Number(stopLoss) : null;
    const target = takeProfit ? Number(takeProfit) : null;
    if (forexPair) {
      return calculateForexPipInfo({ symbol, entryPrice: entryNum, exitPrice: exit, side, stopLoss: stop, takeProfit: target })!;
    }
    return calculatePipInfo(symbol, entryNum, exit, side, stop, target);
  }, [forexPair, symbol, entryNum, exitNum, side, stopLoss, takeProfit]);

  const resetForm = () => {
    setSymbol("");
    setSide("long");
    setEntryPrice("");
    setExitPrice("");
    setQuantity("0.1");
    setFees("0");
    setManualGrossPnl("");
    setStopLoss("");
    setTakeProfit("");
    setPlannedEntry("");
    setIsPlanned(true);
    setStrategy("None");
    setCustomStrategy("");
    setMarketSession("");
    setMarketCondition("Trend");
    setConfidence(0);
    setOpenedAt(new Date().toISOString().slice(0, 16));
    setNotes("");
    setScreenshots([]);
    setLightboxIndex(null);
    setError(null);
  };

  const handleClose = () => {
    resetForm();
    onOpenChange(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!accountId) {
      setError("Please select a trading account.");
      return;
    }
    if (!symbol.trim()) {
      setError("Please search and select an instrument.");
      return;
    }
    if (entryNum <= 0) {
      setError("Entry price must be greater than 0.");
      return;
    }
    if (qtyNum <= 0) {
      setError("Quantity must be greater than 0.");
      return;
    }
    if (exitNum > 0 && forexPair && calculatedPnl === null) {
      setError(pnlCalculationError || "P&L cannot be calculated without the required account-currency conversion rate.");
      return;
    }
    if (exitNum > 0 && !forexPair && (manualGrossPnl === "" || !Number.isFinite(Number(manualGrossPnl)))) {
      setError("This instrument has no verified contract specification. Enter gross realized P&L from your broker statement.");
      return;
    }

    setLoading(true);
    showProcessing("Adding trade…");

    try {
      const chosenStrategy =
        strategy === "Other / Custom" ? customStrategy.trim() || null
        : strategy === "None" ? null
        : strategy || null;

      const formattedNotes = notes.trim()
        ? (!isPlanned && !notes.includes("[Unplanned]") ? `[Unplanned] ${notes.trim()}` : notes.trim())
        : (!isPlanned ? "[Unplanned Trade]" : null);

      const tradePayload = {
        accountId,
        symbol: symbol.trim().toUpperCase(),
        side,
        entryPrice: entryNum,
        exitPrice: exitNum > 0 ? exitNum : null,
        quantity: qtyNum,
        stopLoss: stopLoss ? Number(stopLoss) : null,
        takeProfit: takeProfit ? Number(takeProfit) : null,
        plannedEntry: plannedEntry ? Number(plannedEntry) : null,
        fees: Number(fees || 0),
        manualGrossPnl: !forexPair && exitNum > 0 ? Number(manualGrossPnl) : undefined,
        strategy: chosenStrategy,
        marketSession: marketSession || null,
        marketCondition: marketCondition || null,
        confidence: confidence > 0 ? confidence : null,
        notes: formattedNotes,
        openedAt: new Date(openedAt).toISOString(),
        closedAt: exitNum > 0 ? new Date().toISOString() : null,
        reviewStatus: "unreviewed" as const,
        screenshots,
      };

      const res = await fetch("/api/trades", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tradePayload),
      });

      const data = await res.json();
      if (!res.ok) {
        const message = typeof data.error === "string" ? data.error : data.error?.message;
        const reasons = Array.isArray(data.evaluation?.messages) ? data.evaluation.messages.join(" ") : "";
        throw new Error(message || reasons || "Failed to log trade");
      }

      onTradeLogged(data.trade);
      handleClose();
    } catch (err: unknown) {
      showFeedback({ kind: "failure", title: "Trade wasn’t logged", description: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-h-[min(92dvh,960px)] w-full max-w-5xl overflow-y-auto rounded-2xl border-border bg-card p-0 shadow-xl sm:max-w-5xl">
        <div className="relative border-b border-border bg-card px-5 py-5 sm:px-7 sm:py-6">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close trade form"
            className="absolute right-5 top-5 inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:right-7 sm:top-6"
          >
            <X size={18} />
          </button>
          <DialogTitle className="pr-10 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Log a trade
          </DialogTitle>
          <DialogDescription className="mt-1 max-w-xl text-sm leading-5 text-muted-foreground">
            Add a new execution to your journal
          </DialogDescription>

          {/* ─── DIRECTION ─── */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label className="text-sm font-medium text-foreground">Direction</Label>
              <div role="group" aria-label="Trade direction" className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/50 p-1">
                <button
                  type="button"
                  aria-pressed={side === "long"}
                  onClick={() => setSide("long")}
                  className={`flex h-10 items-center justify-center gap-1 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
                    side === "long"
                      ? "border border-success/20 bg-success/20 text-success font-semibold shadow-sm"
                      : "border border-transparent text-muted-foreground hover:bg-success/[0.04] hover:text-success"
                  }`}
                >
                  <ArrowUpRight size={15} />
                  Long
                </button>
                <button
                  type="button"
                  aria-pressed={side === "short"}
                  onClick={() => setSide("short")}
                  className={`flex h-10 items-center justify-center gap-1 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
                    side === "short"
                      ? "border border-destructive/20 bg-destructive/20 text-destructive font-semibold shadow-sm"
                      : "border border-transparent text-muted-foreground hover:bg-destructive/[0.04] hover:text-destructive"
                  }`}
                >
                  <ArrowDownLeft size={15} />
                  Short
                </button>
              </div>
            </div>

            <div>
              <Label className="text-sm font-medium text-foreground">Trading account</Label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="mt-2 flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5 sm:space-y-6 sm:p-7">
          {error && (
            <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-3.5 text-sm text-destructive">
              {error}
            </div>
          )}

          {/* ═══════════════ MARKET SELECTION & EXECUTION ═══════════════ */}
          <SectionLabel>Market Selection &amp; Execution</SectionLabel>

          {/* Instrument & Volume */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trade-symbol" className="text-sm font-medium">
                Instrument
              </Label>
              <InstrumentSearchSelect
                id="trade-symbol"
                value={symbol}
                onChange={(sym) => setSymbol(sym)}
                placeholder="Search pair (e.g. NQ, EURUSD, AAPL)..."
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trade-qty" className="text-sm font-medium">
                Trade volume (lots)
              </Label>
              <Input
                id="trade-qty"
                type="number"
                step="any"
                min="0.01"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
                className="h-10 text-sm font-semibold"
              />
            </div>
          </div>

          {/* Trade Date */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trade-time" className="text-sm font-medium">
                Trade date
              </Label>
              <Input
                id="trade-time"
                type="datetime-local"
                value={openedAt}
                onChange={(e) => setOpenedAt(e.target.value)}
                required
                dir="ltr"
                className="h-10 w-full text-left text-sm"
              />
            </div>
          </div>

          {/* Entry & Exit */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trade-entry" className="text-sm font-medium">
                Entry price
              </Label>
              <Input
                id="trade-entry"
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                placeholder="Entry price"
                required
                className="h-10 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trade-exit" className="text-sm font-medium">
                Exit price <span className="text-muted-foreground">(Required for outcome)</span>
              </Label>
              <Input
                id="trade-exit"
                type="number"
                step="any"
                value={exitPrice}
                onChange={(e) => setExitPrice(e.target.value)}
                placeholder="Required for outcome"
                className="h-10 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!forexPair && exitNum > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="manual-gross-pnl">Gross realized P&L from broker statement ({accountCurrency})</Label>
                <Input id="manual-gross-pnl" type="number" step="any" value={manualGrossPnl} onChange={(event) => setManualGrossPnl(event.target.value)} placeholder="Positive win, negative loss" className="h-10 text-sm" />
                <p className="text-xs text-muted-foreground">No verified contract specification is available for this instrument; this value is manual.</p>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="trade-fees">Commission and fees ({accountCurrency})</Label>
              <Input id="trade-fees" type="number" min="0" step="any" value={fees} onChange={(event) => setFees(event.target.value)} className="h-10 text-sm" />
              <p className="text-xs text-muted-foreground">Enter total fees once. Spread is reflected in the actual fill prices.</p>
            </div>
          </div>

          {/* Live PnL Preview Banner with Auto Pips */}
          {exitNum > 0 && entryNum > 0 && (
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2.5 rounded-xl border p-4 transition-colors",
                (calculatedPnl ?? Number(manualGrossPnl || 0)) >= 0
                  ? "border-success/20 bg-success/5 text-success"
                  : "border-destructive/20 bg-destructive/5 text-destructive"
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{forexPair ? "Estimated net realized P&L" : "Manual net realized P&L"}</span>
                {pipInfo.pipsFormatted && (
                  <span className="rounded-md border border-current/20 bg-card/70 px-2 py-1 text-sm font-semibold tracking-tight">
                    {pipInfo.pipsFormatted}
                  </span>
                )}
                {pipInfo.rMultiple !== null && (
                  <span className="text-sm font-medium opacity-85">
                    ({pipInfo.rMultiple >= 0 ? "+" : ""}{pipInfo.rMultiple}R)
                  </span>
                )}
              </div>
              <span className="text-base font-semibold tabular-nums tracking-tight">
                {calculatedPnl === null
                  ? "Enter verified gross P&L"
                  : `${calculatedPnl >= 0 ? "+" : ""}${calculatedPnl.toFixed(2)} ${accountCurrency}${calculatedPnlPercent === null ? "" : ` (${calculatedPnlPercent >= 0 ? "+" : ""}${calculatedPnlPercent.toFixed(2)}%)`}`}
              </span>
            </div>
          )}
          {pnlCalculationError && <p role="alert" className="text-sm text-destructive">{pnlCalculationError}</p>}

          {/* ═══════════════ PLAN VERIFICATION ═══════════════ */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5 pb-1">
            <span className="text-sm font-semibold text-foreground">
              Plan Verification
            </span>

            {/* Planned vs Unplanned Tabs */}
            <div role="group" aria-label="Plan verification" className="inline-flex rounded-xl border border-border bg-muted/50 p-1">
              <button
                type="button"
                aria-pressed={isPlanned}
                onClick={() => setIsPlanned(true)}
                className={cn(
                  "flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1 text-sm font-medium transition-colors motion-reduce:transition-none",
                  isPlanned
                    ? "bg-card text-foreground font-semibold shadow-sm"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                  <CheckCircle2 size={15} />
                Planned Trade
              </button>
              <button
                type="button"
                aria-pressed={!isPlanned}
                onClick={() => setIsPlanned(false)}
                className={cn(
                  "flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1 text-sm font-medium transition-colors motion-reduce:transition-none",
                  !isPlanned
                    ? "bg-card text-foreground font-semibold shadow-sm"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                  <AlertTriangle size={15} />
                Unplanned Trade
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="trade-planned-entry" className="text-sm font-medium">
                Planned entry
              </Label>
              <Input
                id="trade-planned-entry"
                type="number"
                step="any"
                value={plannedEntry}
                onChange={(e) => setPlannedEntry(e.target.value)}
                placeholder="Planned entry"
                className="h-10 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="trade-sl" className="text-sm font-medium">
                  Stop loss
                </Label>
                {pipInfo.slPips !== null && (
                  <span className="text-xs font-semibold text-destructive">
                    -{pipInfo.slPips} {pipInfo.unit}
                  </span>
                )}
              </div>
              <Input
                id="trade-sl"
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                placeholder="Stop loss"
                className="h-10 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="trade-tp" className="text-sm font-medium">
                  Take profit
                </Label>
                {pipInfo.tpPips !== null && (
                  <span className="text-xs font-semibold text-success">
                    +{pipInfo.tpPips} {pipInfo.unit}
                  </span>
                )}
              </div>
              <Input
                id="trade-tp"
                type="number"
                step="any"
                value={takeProfit}
                onChange={(e) => setTakeProfit(e.target.value)}
                placeholder="Take profit"
                className="h-10 text-sm"
              />
            </div>
          </div>

          {/* Planned Risk to Reward summary pill */}
          {pipInfo.riskRewardRatio && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
              <span>Planned risk / reward ratio</span>
              <span className="font-semibold text-foreground">
                {pipInfo.riskRewardRatio} R
              </span>
            </div>
          )}

          {/* Rule Engine Discipline Pre-flight Check */}
          {entryPrice && (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm">
              {stopLoss ? (
                <div className="flex items-center gap-1.5 text-success">
                  <ShieldCheck size={14} className="shrink-0" />
                  <span className="text-sm font-medium">
                    Stop loss defined (${Number(stopLoss).toLocaleString()}); the server checks all configured guardrails when you submit.
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-warning">
                  <ShieldAlert size={14} className="shrink-0" />
                  <span className="text-sm font-medium">
                    Rule Warning: No stop loss defined. Will register as a rule discipline deviation upon logging.
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ═══════════════ Strategy & CONTEXT ═══════════════ */}
          <SectionLabel>Strategy &amp; Context</SectionLabel>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trade-strat" className="text-sm font-medium">
                Strategy
              </Label>
              <select
                id="trade-strat"
                value={strategy}
                onChange={(e) => setStrategy(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {POPULAR_STRATEGIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
                {playbookNames.length > 0 && (
                  <optgroup label="My playbooks">
                    {playbookNames.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trade-session" className="text-sm font-medium">
                Market session
              </Label>
              <select
                id="trade-session"
                value={marketSession}
                onChange={(e) => setMarketSession(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select session...</option>
                {MARKET_SESSIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {strategy === "Other / Custom" && (
            <div className="space-y-1.5">
              <Label htmlFor="trade-custom-strat" className="text-sm font-medium">
                Specify Strategy Name
              </Label>
              <Input
                id="trade-custom-strat"
                value={customStrategy}
                onChange={(e) => setCustomStrategy(e.target.value)}
                placeholder="e.g. Asia High Sweep, News Spike"
                className="h-10 text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trade-condition" className="text-sm font-medium">
                Condition
              </Label>
              <select
                id="trade-condition"
                value={marketCondition}
                onChange={(e) => setMarketCondition(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {MARKET_ConditionS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Confidence</Label>
              <div className="mt-1 flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setConfidence(confidence === level ? 0 : level)}
                    className={`inline-flex size-9 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      level <= confidence
                        ? "text-warning hover:bg-warning/10"
                        : "text-muted-foreground/50 hover:bg-muted hover:text-muted-foreground"
                    }`}
                    title={`Confidence: ${level}/5`}
                    aria-label={`Set confidence to ${level} out of 5`}
                    aria-pressed={confidence === level}
                  >
                    <Star
                      size={18}
                      fill={level <= confidence ? "currentColor" : "none"}
                      strokeWidth={1.5}
                    />
                  </button>
                ))}
                {confidence > 0 && (
                  <span className="ml-1 text-sm font-medium text-muted-foreground">
                    {confidence}/5
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
              <Label htmlFor="trade-notes" className="text-sm font-medium">
              Trade Notes & Psychology <span className="text-muted-foreground">(optional)</span>
            </Label>
            <textarea
              id="trade-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What did you observe? Why did you enter? Did you follow your rules?"
              rows={2}
              className="flex w-full rounded-xl border border-input bg-background p-3 text-sm leading-6 text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {/* Trade Screenshots & Evidence Upload */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold text-foreground">
                Trade Screenshots &amp; Charts <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              {screenshots.length > 0 && (
                <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  {screenshots.length} {screenshots.length === 1 ? "Image" : "Images"}
                </span>
              )}
            </div>

            {/* Hidden multiple file input */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*"
              onChange={handleFileInputChange}
              className="hidden"
            />

            {screenshots.length === 0 ? (
              /* Dropzone Placeholder when no images */
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInputRef.current?.click(); } }}
                role="button"
                tabIndex={0}
                aria-label="Upload trade screenshots"
                className={cn(
                  "group relative flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isDragging
                    ? "border-primary bg-primary/5"
                    : "border-border bg-muted/20 hover:border-primary/40 hover:bg-muted/40"
                )}
              >
                <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary/15 motion-reduce:transition-none">
                  <UploadCloud size={20} />
                </div>
                <div className="mt-3 space-y-0.5">
                  <p className="text-sm font-semibold text-foreground">
                    Upload trade screenshots, or{" "}
                    <span className="text-primary underline decoration-primary/40 underline-offset-2">
                      browse
                    </span>
                  </p>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Attach multiple charts (entry, exit, HTF context). Paste directly with Ctrl+V.
                  </p>
                </div>
              </div>
            ) : (
              /* Grid of preview images + matching-size 'Add Another' card */
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {screenshots.map((src, idx) => (
                  <div
                    key={idx}
                    className="group relative aspect-video overflow-hidden rounded-xl border border-border bg-muted shadow-xs transition-colors hover:border-primary/40"
                  >
                    <img
                      src={src}
                      alt={`Trade chart ${idx + 1}`}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />

                    <div className="absolute left-2 top-2 z-10 rounded-md bg-black/70 px-2 py-1 text-xs font-medium text-white backdrop-blur-xs">
                      #{idx + 1}
                    </div>

                    {/* Hover actions */}
                    <div className="absolute inset-0 z-20 flex items-center justify-center gap-1.5 bg-black/60 opacity-0 backdrop-blur-2xs transition-opacity duration-200 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => setLightboxIndex(idx)}
                        className="flex size-8 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-sm transition hover:bg-white/30"
                        title="View Fullscreen"
                      >
                        <Eye size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveScreenshot(idx)}
                        className="flex size-8 items-center justify-center rounded-full bg-destructive/90 text-destructive-foreground backdrop-blur-sm transition hover:bg-destructive"
                        title="Remove Image"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}

                {/* 'Add Another Image' button - EXACT same aspect-video size as the image previews */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={cn(
                    "group relative aspect-video flex flex-col items-center justify-center rounded-xl border border-dashed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isDragging
                      ? "border-primary bg-primary/10"
                      : "border-border bg-muted/20 hover:border-primary/40 hover:bg-muted/40"
                  )}
                  title="Add Another Image"
                >
                  <div className="flex size-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors group-hover:border-primary/40 group-hover:bg-primary/10 group-hover:text-primary motion-reduce:transition-none">
                    <Plus size={16} />
                  </div>
                  <span className="mt-1.5 text-sm font-medium text-muted-foreground group-hover:text-foreground">
                    Add Image
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse justify-end gap-2 border-t border-border pt-5 sm:flex-row sm:items-center sm:gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={loading}
              className="h-9 rounded-md px-4 text-sm"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="h-9 gap-1.5 rounded-md px-4 text-sm font-medium shadow-none"
            >
              {loading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Saving trade...
                </>
              ) : (
                <>
                  <Plus size={14} />
                  Record trade
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>

      {/* Fullscreen Screenshot Lightbox Modal */}
      {lightboxIndex !== null && screenshots[lightboxIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxIndex(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] max-w-[92vw] flex-col items-center"
          >
            {/* Lightbox Controls Header */}
            <div className="mb-2 flex w-full items-center justify-between text-sm text-white/90">
              <span className="rounded-md bg-white/10 px-2.5 py-1 font-semibold backdrop-blur-sm">
                Chart #{lightboxIndex + 1} of {screenshots.length}
              </span>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="flex size-8 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-white/25"
                title="Close (Esc)"
              >
                <X size={16} />
              </button>
            </div>

            {/* Lightbox Image */}
            <div className="relative overflow-hidden rounded-xl border border-white/15 bg-black/80 shadow-2xl">
              <img
                src={screenshots[lightboxIndex]}
                alt={`Screenshot #${lightboxIndex + 1}`}
                className="max-h-[80vh] max-w-[90vw] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
