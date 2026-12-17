"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { evaluateTradeFinancials, FINANCIAL_STATUS, resolveInstrument } from "@/lib/trade-financials.mjs";
import { cn } from "@/lib/utils";
import type { Trade } from "@/types/trade";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

type ScreenshotPhase = "before" | "after";
const MAX_TRADE_SCREENSHOTS = 10;
const newIdempotencyKey = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `trade-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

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
  const [screenshotGroups, setScreenshotGroups] = useState<Record<ScreenshotPhase, string[]>>({ before: [], after: [] });
  const [activeShotPhase, setActiveShotPhase] = useState<ScreenshotPhase>("before");
  const [lightbox, setLightbox] = useState<{ phase: ScreenshotPhase; index: number } | null>(null);
  const [draggingPhase, setDraggingPhase] = useState<ScreenshotPhase | null>(null);
  const beforeInputRef = useRef<HTMLInputElement>(null);
  const afterInputRef = useRef<HTMLInputElement>(null);
  const submissionRef = useRef<{ key: string; fingerprint: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversion, setConversion] = useState<{
    key: string;
    status: string;
    rate: number | null;
    source: string | null;
    timestamp: string | null;
    reason: string | null;
  } | null>(null);

  const playbookNames = playbookCatalog?.accountId === accountId ? playbookCatalog.names : [];
  const totalScreenshots = screenshotGroups.before.length + screenshotGroups.after.length;
  const inputRefFor = (phase: ScreenshotPhase) => (phase === "before" ? beforeInputRef : afterInputRef);

  // Handle files compression & addition into the chosen before/after group
  const addScreenshots = useCallback(async (files: FileList | File[], phase: ScreenshotPhase) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;

    try {
      const compressedList = await Promise.all(list.map((f) => compressImage(f)));
      setScreenshotGroups((prev) => {
        const remaining = MAX_TRADE_SCREENSHOTS - prev.before.length - prev.after.length;
        if (remaining <= 0) return prev;
        return { ...prev, [phase]: [...prev[phase], ...compressedList.slice(0, remaining)] };
      });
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
        void addScreenshots(imageFiles, activeShotPhase);
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [open, addScreenshots, activeShotPhase]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>, phase: ScreenshotPhase) => {
    if (e.target.files && e.target.files.length > 0) {
      void addScreenshots(e.target.files, phase);
      e.target.value = "";
    }
  };

  const handleRemoveScreenshot = (phase: ScreenshotPhase, index: number) => {
    setScreenshotGroups((prev) => ({ ...prev, [phase]: prev[phase].filter((_, i) => i !== index) }));
    setLightbox(null);
  };

  const handleDragOver = (e: React.DragEvent, phase: ScreenshotPhase) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingPhase(phase);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingPhase(null);
  };

  const handleDrop = (e: React.DragEvent, phase: ScreenshotPhase) => {
    e.preventDefault();
    e.stopPropagation();
    setDraggingPhase(null);
    setActiveShotPhase(phase);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void addScreenshots(e.dataTransfer.files, phase);
    }
  };

  // Live PnL calculation
  const entryNum = Number(entryPrice) || 0;
  const exitNum = Number(exitPrice) || 0;
  const qtyNum = Number(quantity) || 0;
  const feesNum = Number(fees || 0);
  const selectedAccount = accounts.find((account) => account.id === accountId) ?? activeAccount;
  const accountCurrency = selectedAccount?.currency.toUpperCase() ?? "USD";
  const normalizedSymbol = symbol.trim().toUpperCase();
  let instrumentPreview: ReturnType<typeof resolveInstrument> | null = null;
  if (normalizedSymbol) {
    try {
      instrumentPreview = resolveInstrument(normalizedSymbol, {});
    } catch {
      instrumentPreview = null;
    }
  }
  const quoteCurrency = instrumentPreview?.quoteCurrency ?? null;
  const openedAtIso = openedAt ? new Date(openedAt).toISOString() : new Date().toISOString();
  const needsProviderRate = Boolean(
    instrumentPreview &&
      accountCurrency !== instrumentPreview.quoteCurrency &&
      !(instrumentPreview.assetClass === "forex" && instrumentPreview.baseCurrency === accountCurrency),
  );
  const conversionKey =
    needsProviderRate && instrumentPreview && quoteCurrency
      ? `${instrumentPreview.symbol}|${quoteCurrency}|${accountCurrency}|${openedAtIso}`
      : null;
  const conversionForCurrent = conversion && conversion.key === conversionKey ? conversion : null;
  const conversionPending = Boolean(conversionKey) && !conversionForCurrent;
  const quoteToAccountRate = conversionForCurrent?.status === "VALID" ? conversionForCurrent.rate : null;
  const conversionSource = conversionForCurrent?.status === "VALID" ? conversionForCurrent.source : null;
  const conversionTimestamp = conversionForCurrent?.status === "VALID" ? conversionForCurrent.timestamp : null;

  useEffect(() => {
    if (!open || !conversionKey || !quoteCurrency || !needsProviderRate) {
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      from: quoteCurrency,
      to: accountCurrency,
      at: openedAtIso,
    });
    fetch(`/api/fx/rate?${params.toString()}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok || !body) {
          throw new Error(
            typeof body?.reason === "string" ? body.reason : "Unable to fetch a verified conversion rate.",
          );
        }
        return body as {
          status?: string;
          rate?: number | null;
          source?: string | null;
          timestamp?: string | null;
          reason?: string | null;
        };
      })
      .then((body) => {
        setConversion({
          key: conversionKey,
          status: body.status ?? "MISSING_RATE",
          rate: typeof body.rate === "number" ? body.rate : null,
          source: body.source ?? null,
          timestamp: body.timestamp ?? null,
          reason: body.reason ?? null,
        });
      })
      .catch((conversionError: unknown) => {
        if (conversionError instanceof DOMException && conversionError.name === "AbortError") return;
        setConversion({
          key: conversionKey,
          status: "PROVIDER_UNAVAILABLE",
          rate: null,
          source: null,
          timestamp: null,
          reason:
            conversionError instanceof Error
              ? conversionError.message
              : "Unable to fetch a verified conversion rate.",
        });
      });
    return () => controller.abort();
  }, [open, conversionKey, needsProviderRate, quoteCurrency, accountCurrency, openedAtIso]);

  const accountBalance = selectedAccount?.currentBalance ?? selectedAccount?.startingBalance ?? null;

  // One authoritative evaluation for the whole form. Validation, risk, R:R,
  // R-multiple and P&L preview all read this object; nothing is recomputed.
  // Pure function; the React Compiler memoizes it automatically.
  const financials = evaluateTradeFinancials({
    symbol: normalizedSymbol,
    side,
    entryPrice: entryNum,
    stopLoss: stopLoss ? Number(stopLoss) : null,
    takeProfit: takeProfit ? Number(takeProfit) : null,
    exitPrice: exitNum > 0 ? exitNum : null,
    quantity: qtyNum,
    ...(instrumentPreview?.assetClass === "forex" ? { contractSize: 100_000 } : {}),
    accountCurrency,
    accountBalance,
    quoteToAccountRate,
    conversionSource: conversionSource ?? undefined,
    conversionTimestamp: conversionTimestamp ?? undefined,
    fees: feesNum,
  });

  const calculatedPnl =
    financials.pnl.status === FINANCIAL_STATUS.VALID
      ? financials.pnl.value
      : exitNum > 0 && manualGrossPnl !== "" && Number.isFinite(Number(manualGrossPnl))
        ? Number(manualGrossPnl) - feesNum
        : null;
  const calculatedPnlPercent = financials.returnOnAccountPercent.value;
  const pnlCalculationError =
    exitNum > 0 && financials.pnl.status !== FINANCIAL_STATUS.VALID && calculatedPnl === null
      ? conversionPending
        ? "Checking the account-currency conversion rate…"
        : (financials.pnl.reason ?? "P&L cannot be calculated without a verified instrument specification.")
      : null;
  const financialsSetupValid =
    financials.validation.entry.ok &&
    financials.validation.stopLoss.ok &&
    financials.validation.takeProfit.ok &&
    financials.validation.quantity.ok;

  const pipSize = financials.distances.pipSize;
  const realizedPips =
    pipSize && pipSize > 0 && entryNum > 0 && exitNum > 0
      ? Number(((side === "long" ? exitNum - entryNum : entryNum - exitNum) / pipSize).toFixed(1))
      : null;

  // Presentation aliases derived from the engine result.
  const pipInfo = {
    unit: financials.distances.unit ?? "pips",
    slPips: financials.distances.stopUnits,
    tpPips: financials.distances.targetUnits,
    riskRewardRatio: financials.rr.value,
    rMultiple: financials.rMultiple.value,
    pipsFormatted:
      realizedPips !== null
        ? `${realizedPips >= 0 ? "+" : ""}${realizedPips} ${financials.distances.unit ?? "pips"}`
        : null,
  };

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
    setScreenshotGroups({ before: [], after: [] });
    setActiveShotPhase("before");
    setLightbox(null);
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
    if (!financials.validation.stopLoss.ok && stopLoss) {
      setError(financials.validation.stopLoss.reason ?? "Stop loss is on the wrong side of the entry price.");
      return;
    }
    if (!financials.validation.takeProfit.ok && takeProfit) {
      setError(financials.validation.takeProfit.reason ?? "Take profit is on the wrong side of the entry price.");
      return;
    }
    if (exitNum > 0 && financials.pnl.status !== FINANCIAL_STATUS.VALID && calculatedPnl === null) {
      setError(
        pnlCalculationError ||
          "P&L cannot be calculated without the required account-currency conversion rate or verified instrument specification.",
      );
      return;
    }

    setLoading(true);
    showProcessing("Adding trade…");

    try {
      const chosenStrategy =
        strategy === "Other / Custom" ? customStrategy.trim() || null
        : strategy === "None" ? null
        : strategy || null;

      // Planning status travels as its own field; notes stay user-authored.
      const formattedNotes = notes.trim() || null;

      // Before-trade captures come first, then post-trade ones; the phase is
      // carried in each title so every existing screenshot view can label it.
      const orderedScreenshots = [...screenshotGroups.before, ...screenshotGroups.after];
      const orderedScreenshotTitles = [
        ...screenshotGroups.before.map((_, index) => `Before trade · Chart ${index + 1}`),
        ...screenshotGroups.after.map((_, index) => `After trade · Chart ${index + 1}`),
      ];

      const tradePayload = {
        accountId,
        symbol: symbol.trim().toUpperCase(),
        side,
        entryPrice: entryNum,
        exitPrice: exitNum > 0 ? exitNum : null,
        quantity: qtyNum,
        stopLoss: stopLoss ? Number(stopLoss) : null,
        takeProfit: takeProfit ? Number(takeProfit) : null,
        isPlanned,
        plannedEntry: plannedEntry ? Number(plannedEntry) : null,
        fees: Number(fees || 0),
        manualGrossPnl:
          exitNum > 0 && financials.pnl.status !== FINANCIAL_STATUS.VALID && manualGrossPnl !== ""
            ? Number(manualGrossPnl)
            : undefined,
        strategy: chosenStrategy,
        marketSession: marketSession || null,
        marketCondition: marketCondition || null,
        confidence: confidence > 0 ? confidence : null,
        notes: formattedNotes,
        openedAt: new Date(openedAt).toISOString(),
        closedAt: exitNum > 0 ? new Date().toISOString() : null,
        reviewStatus: "unreviewed" as const,
        screenshots: orderedScreenshots,
        screenshotTitles: orderedScreenshotTitles,
      };

      const fingerprint = JSON.stringify({ ...tradePayload, closedAt: undefined });
      if (!submissionRef.current || submissionRef.current.fingerprint !== fingerprint) {
        submissionRef.current = { key: newIdempotencyKey(), fingerprint };
      }
      const res = await fetch("/api/trades", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": submissionRef.current.key,
        },
        body: JSON.stringify(tradePayload),
      });

      const data = await res.json();
      if (!res.ok) {
        const message = typeof data.error === "string" ? data.error : data.error?.message;
        const reasons = Array.isArray(data.evaluation?.messages) ? data.evaluation.messages.join(" ") : "";
        throw new Error(message || reasons || "Failed to log trade");
      }

      submissionRef.current = null;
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
      <DialogContent className="apple-ui flex max-h-[min(92dvh,960px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border-border bg-card p-0 shadow-xl sm:max-w-5xl">
        <div className="relative shrink-0 border-b border-border bg-card px-5 py-5 sm:px-7 sm:py-6">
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
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-auto space-y-5 overflow-y-auto overscroll-contain p-5 sm:space-y-6 sm:p-7">
          {error && (
            <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/5 p-3.5 text-sm text-destructive">
              {error}
            </div>
          )}

          {/* ─── DIRECTION & ACCOUNT ─── */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label className="text-sm font-medium text-foreground">Direction</Label>
              <div role="group" aria-label="Trade direction" className="mt-2 grid h-10 grid-cols-2 gap-1 rounded-xl border border-border bg-muted/50 p-0.5">
                <button
                  type="button"
                  aria-pressed={side === "long"}
                  onClick={() => setSide("long")}
                  className={`flex h-full items-center justify-center gap-1 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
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
                  className={`flex h-full items-center justify-center gap-1 rounded-lg text-sm font-medium transition-colors motion-reduce:transition-none ${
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
            {exitNum > 0 && financials.pnl.status !== FINANCIAL_STATUS.VALID && (
              <div className="space-y-1.5">
                <Label htmlFor="manual-gross-pnl">Gross realized P&L from broker statement ({accountCurrency})</Label>
                <Input id="manual-gross-pnl" type="number" step="any" value={manualGrossPnl} onChange={(event) => setManualGrossPnl(event.target.value)} placeholder="Positive win, negative loss" className="h-10 text-sm" />
                <p className="text-xs text-muted-foreground">
                  The financial engine could not verify realized P&amp;L for this setup
                  {financials.pnl.reason ? ` (${financials.pnl.reason})` : ""}; this value is manual.
                </p>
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
                calculatedPnl === null
                  ? "border-border bg-muted/20 text-muted-foreground"
                  : calculatedPnl >= 0
                  ? "border-success/20 bg-success/5 text-success"
                  : "border-destructive/20 bg-destructive/5 text-destructive"
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">
                  {financials.pnl.status === FINANCIAL_STATUS.VALID
                    ? "Estimated net realized P&L"
                    : "Manual net realized P&L"}
                </span>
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
                  ? conversionPending
                    ? "Checking conversion rate…"
                    : "Enter verified gross P&L"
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
            <div role="group" aria-label="Plan verification" className="inline-flex h-10 rounded-xl border border-border bg-muted/50 p-0.5">
              <button
                type="button"
                aria-pressed={isPlanned}
                onClick={() => setIsPlanned(true)}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors motion-reduce:transition-none",
                  isPlanned
                    ? "border-success/30 bg-success/20 text-success font-semibold shadow-sm"
                    : "border-transparent text-muted-foreground hover:bg-success/10 hover:text-success"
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
                  "inline-flex h-full items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition-colors motion-reduce:transition-none",
                  !isPlanned
                    ? "border-warning/30 bg-warning/20 text-warning font-semibold shadow-sm"
                    : "border-transparent text-muted-foreground hover:bg-warning/10 hover:text-warning"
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
              {stopLoss && !financials.validation.stopLoss.ok && (
                <p role="alert" className="text-xs text-destructive">
                  {financials.validation.stopLoss.reason}
                </p>
              )}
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
              {takeProfit && !financials.validation.takeProfit.ok && (
                <p role="alert" className="text-xs text-destructive">
                  {financials.validation.takeProfit.reason}
                </p>
              )}
            </div>
          </div>

          {/* Planned Risk to Reward summary pill */}
          {financials.rr.value !== null && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
              <span>Planned risk / reward ratio</span>
              <span className="font-semibold text-foreground">
                1:{financials.rr.value.toFixed(1)}
              </span>
            </div>
          )}

          {/* Financial pre-flight check — never green when the setup is invalid. */}
          {entryPrice && (
            <div
              className={cn(
                "flex items-start gap-2 rounded-xl border px-4 py-3 text-sm",
                !financialsSetupValid
                  ? "border-destructive/25 bg-destructive/5 text-destructive"
                  : financials.riskVerifiable
                    ? "border-success/25 bg-success/5 text-foreground"
                    : "border-warning/25 bg-warning/5 text-warning",
              )}
            >
              {!financialsSetupValid ? (
                <ShieldAlert size={14} className="mt-0.5 shrink-0" />
              ) : financials.riskVerifiable ? (
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-success" />
              ) : (
                <ShieldAlert size={14} className="mt-0.5 shrink-0" />
              )}
              <div className="space-y-0.5">
                {!financialsSetupValid ? (
                  <p className="font-medium">
                    {financials.validation.stopLoss.reason ??
                      financials.validation.takeProfit.reason ??
                      financials.validation.entry.reason ??
                      financials.validation.quantity.reason}
                  </p>
                ) : financials.riskVerifiable ? (
                  <p className="font-medium">
                    Risk {accountCurrency}{" "}
                    {financials.riskAmount.value !== null
                      ? financials.riskAmount.value.toLocaleString(undefined, { maximumFractionDigits: 2 })
                      : "—"}
                    {financials.riskPercent.value !== null
                      ? ` (${financials.riskPercent.value.toFixed(2)}% of ${accountCurrency} ${(accountBalance ?? 0).toLocaleString()})`
                      : ""}
                    {financials.rr.value !== null ? ` · R:R 1:${financials.rr.value.toFixed(1)}` : ""}
                  </p>
                ) : stopLoss ? (
                  <p className="font-medium">
                    {conversionPending
                      ? "Checking the account-currency conversion rate…"
                      : `Risk cannot be verified: ${
                          financials.riskAmount.status !== FINANCIAL_STATUS.VALID
                            ? financials.riskAmount.reason
                            : financials.riskPercent.status !== FINANCIAL_STATUS.VALID
                              ? financials.riskPercent.reason
                              : "required financial data is unavailable."
                        }`}
                  </p>
                ) : (
                  <p className="font-medium">
                    No stop loss defined. Risk cannot be verified, so the risk rule will block this trade.
                  </p>
                )}
                <p className="text-xs opacity-80">
                  Calculated by the EdgePro financial engine; the server re-validates every value before saving.
                </p>
              </div>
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

          {/* Trade Screenshots & Evidence Upload — before / after */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-sm font-semibold text-foreground">
                Trade Screenshots &amp; Charts <span className="text-muted-foreground font-normal">(optional)</span>
              </Label>
              {totalScreenshots > 0 && (
                <span className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  {totalScreenshots} / {MAX_TRADE_SCREENSHOTS} images
                </span>
              )}
            </div>

            <input
              ref={beforeInputRef}
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => handleFileInputChange(e, "before")}
              className="hidden"
            />
            <input
              ref={afterInputRef}
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => handleFileInputChange(e, "after")}
              className="hidden"
            />

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {([
                { phase: "before", title: "Before trade", hint: "Setup, thesis and plan" },
                { phase: "after", title: "After trade", hint: "Result, execution and review" },
              ] as const).map(({ phase, title, hint }) => {
                const shots = screenshotGroups[phase];
                const phaseDragging = draggingPhase === phase;
                const phaseActive = activeShotPhase === phase;

                return (
                  <div
                    key={phase}
                    className={cn(
                      "rounded-xl border p-3 transition-colors",
                      phaseActive ? "border-primary/30 bg-primary/[0.02]" : "border-border bg-muted/10"
                    )}
                  >
                    <div className="mb-2.5 flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                              phase === "before" ? "bg-primary/10 text-primary" : "bg-secondary text-secondary-foreground"
                            )}
                          >
                            {phase}
                          </span>
                          <p className="text-sm font-semibold text-foreground">{title}</p>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>
                      </div>
                      {shots.length > 0 && (
                        <span className="rounded-full bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground ring-1 ring-border">
                          {shots.length}
                        </span>
                      )}
                    </div>

                    <div
                      onDragOver={(e) => handleDragOver(e, phase)}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => handleDrop(e, phase)}
                      className={cn("rounded-lg transition-colors", phaseDragging && "bg-primary/5")}
                    >
                      {shots.length === 0 ? (
                        <div
                          onClick={() => {
                            setActiveShotPhase(phase);
                            inputRefFor(phase).current?.click();
                          }}
                          onFocus={() => setActiveShotPhase(phase)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setActiveShotPhase(phase);
                              inputRefFor(phase).current?.click();
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          aria-label={`Add ${title.toLowerCase()} screenshots`}
                          className={cn(
                            "group flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            phaseDragging
                              ? "border-primary bg-primary/5"
                              : "border-border bg-muted/20 hover:border-primary/40 hover:bg-muted/40"
                          )}
                        >
                          <UploadCloud size={16} className="text-primary" />
                          <p className="text-xs font-medium text-foreground">
                            Drop charts here or{" "}
                            <span className="text-primary underline decoration-primary/40 underline-offset-2">browse</span>
                          </p>
                          <p className="text-[11px] text-muted-foreground">Ctrl+V pastes here</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-1.5">
                          {shots.map((src, index) => (
                            <div key={index} className="group relative aspect-video overflow-hidden rounded-md border border-border bg-muted">
                              <img
                                src={src}
                                alt={`${title} chart ${index + 1}`}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                              <span className="absolute left-1 top-1 rounded bg-black/70 px-1 py-0.5 text-[10px] font-medium text-white">
                                {index + 1}
                              </span>
                              <div className="absolute inset-0 flex items-center justify-center gap-1 bg-black/60 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                                <button
                                  type="button"
                                  onClick={() => setLightbox({ phase, index })}
                                  className="flex size-6 items-center justify-center rounded-full bg-white/20 text-white transition hover:bg-white/30"
                                  title="View fullscreen"
                                >
                                  <Eye size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveScreenshot(phase, index)}
                                  className="flex size-6 items-center justify-center rounded-full bg-destructive/90 text-destructive-foreground transition hover:bg-destructive"
                                  title="Remove image"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </div>
                          ))}
                          {totalScreenshots < MAX_TRADE_SCREENSHOTS && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveShotPhase(phase);
                                inputRefFor(phase).current?.click();
                              }}
                              aria-label={`Add ${title.toLowerCase()} screenshots`}
                              className="flex aspect-video flex-col items-center justify-center gap-0.5 rounded-md border border-dashed border-border text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Plus size={15} />
                              Add image
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col-reverse justify-end gap-2 border-t border-border pt-5 sm:flex-row sm:items-center sm:gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={loading}
              className="h-10 rounded-lg px-4 text-sm"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="h-10 gap-1.5 rounded-lg px-4 text-sm font-medium shadow-none"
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
      {lightbox && screenshotGroups[lightbox.phase][lightbox.index] && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] max-w-[92vw] flex-col items-center"
          >
            {/* Lightbox Controls Header */}
            <div className="mb-2 flex w-full items-center justify-between text-sm text-white/90">
              <span className="rounded-md bg-white/10 px-2.5 py-1 font-semibold backdrop-blur-sm">
                {lightbox.phase === "before" ? "Before trade" : "After trade"} · Chart {lightbox.index + 1} of{" "}
                {screenshotGroups[lightbox.phase].length}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="flex size-8 items-center justify-center rounded-lg bg-white/15 text-white transition hover:bg-white/25"
                title="Close (Esc)"
              >
                <X size={16} />
              </button>
            </div>

            {/* Lightbox Image */}
            <div className="relative overflow-hidden rounded-xl border border-white/15 bg-black/80 shadow-2xl">
              <img
                src={screenshotGroups[lightbox.phase][lightbox.index]}
                alt={`${lightbox.phase} trade chart ${lightbox.index + 1}`}
                className="max-h-[80vh] max-w-[90vw] object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
