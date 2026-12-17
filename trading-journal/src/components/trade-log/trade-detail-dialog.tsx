"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  Clock3,
  Image as ImageIcon,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Trade } from "@/types/trade";

interface TradeDetailDialogProps {
  trade: Trade | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency?: string;
  onTradeUpdated?: (trade: Trade) => void;
}

export function TradeDetailDialog({ trade, open, onOpenChange, currency = "USD", onTradeUpdated }: TradeDetailDialogProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [exitPrice, setExitPrice] = useState("");
  const [closingFees, setClosingFees] = useState("0");
  const [closeError, setCloseError] = useState("");
  const [closing, setClosing] = useState(false);
  const closeKey = useRef<{ payload: string; key: string } | null>(null);
  if (!trade) return null;

  const money = (value: number | null | undefined) => value == null
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  const dateTime = (value: string | null | undefined) => value
    ? new Date(value).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })
    : "—";
  const reviewed = trade.reviewStatus === "reviewed";
  const flagged = trade.reviewStatus === "flagged";
  const compliant = trade.ruleVerdict === "ACCEPT" || (!trade.ruleVerdict && trade.followedRules === "yes");
  const violated = trade.ruleVerdict === "BLOCK" || (!trade.ruleVerdict && trade.followedRules === "no");
  const unverified = trade.ruleVerdict === "UNVERIFIED";
  const ruleLabel = unverified
    ? "Risk unverified"
    : violated
      ? "Rule violation"
      : trade.ruleVerdict === "WARN" || trade.followedRules === "partial"
        ? "Review warning"
        : compliant
          ? "Compliant"
          : "Not recorded";
  const ruleTone = violated ? "destructive" : unverified || ruleLabel === "Review warning" ? "warning" : compliant ? "success" : "muted";
  const stopOnWrongSide =
    trade.stopLoss != null &&
    (trade.side === "long" ? trade.stopLoss >= trade.entryPrice : trade.stopLoss <= trade.entryPrice);
  const financialReason =
    trade.financialReason ??
    (trade.riskPercent == null || trade.riskReward == null
      ? trade.stopLoss == null
        ? "No stop loss recorded, so risk and R:R cannot be verified."
        : stopOnWrongSide
          ? `Stop loss ${trade.stopLoss} is on the wrong side of entry ${trade.entryPrice} for this ${trade.side} trade, so risk cannot be verified.`
          : "This historical trade predates financial snapshots; values were never stored."
      : null);

  const submitClose = async () => {
    const payload = { exitPrice: Number(exitPrice), fees: Number(closingFees) };
    const fingerprint = JSON.stringify(payload);
    if (!closeKey.current || closeKey.current.payload !== fingerprint) closeKey.current = { payload: fingerprint, key: crypto.randomUUID() };
    setClosing(true); setCloseError("");
    try {
      const response = await fetch(`/api/trades/${trade.id}/close`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": closeKey.current.key }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message || result?.error || "Trade could not be closed.");
      onTradeUpdated?.(result.trade as Trade);
      setCloseError("");
    } catch (error) { setCloseError(error instanceof Error ? error.message : "Trade could not be closed."); }
    finally { setClosing(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-h-[min(90dvh,900px)] max-w-4xl overflow-hidden rounded-xl border-border bg-card p-0 shadow-xl data-[starting-style]:translate-y-2 data-[starting-style]:scale-[0.99] data-[ending-style]:translate-y-2 data-[ending-style]:scale-[0.99] transition-[opacity,transform] duration-200 motion-reduce:transition-opacity">
        <div className="flex max-h-[min(90dvh,900px)] flex-col">
          <header className="border-b border-border bg-secondary/20 px-5 py-5 sm:px-7">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="text-2xl font-semibold tracking-tight">{trade.symbol}</DialogTitle>
                  <Badge variant={trade.side === "long" ? "success" : "destructive"} className="uppercase">
                    {trade.side === "long" ? <ArrowUpRight size={13} /> : <ArrowDownLeft size={13} />}{trade.side}
                  </Badge>
                  <Badge variant={trade.status === "open" ? "warning" : "muted"}>{trade.status === "open" ? "Open position" : "Closed"}</Badge>
                </div>
                <DialogDescription className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13px]">
                  <span>{dateTime(trade.openedAt)}</span><span aria-hidden="true">·</span><span>{trade.strategy || "Unassigned setup"}</span>
                </DialogDescription>
              </div>
              <Button variant="ghost" size="icon" aria-label="Close trade details" onClick={() => onOpenChange(false)} className="-mr-2 -mt-2 size-9 shrink-0 rounded-md">
                <X size={17} />
              </Button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-border bg-background p-4 sm:grid-cols-4 sm:gap-4 sm:p-5">
              <Metric label="Net P&L" value={`${trade.pnl > 0 ? "+" : ""}${money(trade.pnl)}`} detail={`${trade.pnlPercentage > 0 ? "+" : ""}${trade.pnlPercentage.toFixed(2)}%`} tone={trade.pnl > 0 ? "positive" : trade.pnl < 0 ? "negative" : "neutral"} />
              <Metric label="Entry" value={money(trade.entryPrice)} detail={`Qty ${trade.quantity}`} />
              <Metric label="Exit" value={money(trade.exitPrice)} detail={trade.closedAt ? dateTime(trade.closedAt) : "Still in position"} />
              <div className="min-w-0">
                <div className="text-xs font-medium text-muted-foreground">Review</div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant={reviewed ? "success" : flagged ? "warning" : "warning"}>
                    {reviewed ? <CheckCircle2 size={12} /> : flagged ? <Bookmark size={12} /> : <Clock3 size={12} />}
                    {reviewed ? "Reviewed" : flagged ? "Flagged" : "Awaiting review"}
                  </Badge>
                  {trade.executionGrade && <Badge variant="outline">Grade {trade.executionGrade}</Badge>}
                </div>
                {reviewed && trade.reviewedAt && <p className="mt-1.5 text-xs text-muted-foreground">{dateTime(trade.reviewedAt)}</p>}
              </div>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
            <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
              <div className="space-y-6">
                <DetailSection title="Trade execution">
                  <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
                    <Field label="Opened" value={dateTime(trade.openedAt)} />
                    <Field label="Closed" value={dateTime(trade.closedAt)} />
                    <Field label="Duration" value={trade.closedAt ? duration(trade.openedAt, trade.closedAt) : "In progress"} />
                    <Field label="Planned entry" value={money(trade.plannedEntry)} />
                    <Field label="Stop loss" value={money(trade.stopLoss)} />
                    <Field label="Take profit" value={money(trade.takeProfit)} />
                    <Field label="Fees" value={money(trade.fees)} />
                    <Field label="Risk at entry" value={trade.riskAmount == null ? "N/A" : money(trade.riskAmount)} />
                    <Field label="Risk %" value={trade.riskPercent == null ? "N/A" : `${trade.riskPercent.toFixed(2)}%`} />
                    <Field label="Planned R:R" value={trade.riskReward == null ? "N/A" : `1:${trade.riskReward.toFixed(1)}`} />
                    <Field label="R multiple" value={trade.rMultiple == null ? "N/A" : `${trade.rMultiple.toFixed(2)}R`} />
                    <Field label="Confidence" value={trade.confidence == null ? "—" : `${trade.confidence}/10`} />
                    <Field label="Market session" value={trade.marketSession || "—"} />
                    <Field label="Market condition" value={trade.marketCondition || "—"} />
                    <Field label="Setup" value={trade.strategy || "—"} />
                  </div>
                  {financialReason && (trade.riskAmount == null || trade.riskPercent == null || trade.riskReward == null || trade.rMultiple == null) && (
                    <p className="mt-3 text-xs text-muted-foreground">
                      Financial note: {financialReason}
                      {trade.financialStatus ? ` (status: ${trade.financialStatus})` : ""}
                    </p>
                  )}
                </DetailSection>

                {trade.status === "open" && <DetailSection title="Close position">
                  <p className="mb-3 text-xs text-muted-foreground">Enter the broker execution price and any additional closing fees. Realized P&amp;L is calculated on the server.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium">Exit price<input inputMode="decimal" value={exitPrice} onChange={(event) => { setExitPrice(event.target.value); closeKey.current = null; }} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm" /></label>
                    <label className="text-xs font-medium">Closing fees<input inputMode="decimal" value={closingFees} onChange={(event) => { setClosingFees(event.target.value); closeKey.current = null; }} className="mt-1 h-9 w-full rounded-md border border-input bg-background px-3 text-sm" /></label>
                  </div>
                  {closeError && <p role="alert" className="mt-3 text-sm text-destructive">{closeError}</p>}
                  <Button type="button" disabled={closing || !Number(exitPrice) || Number(closingFees) < 0} onClick={submitClose} className="mt-3">{closing ? "Closing…" : "Close trade"}</Button>
                </DetailSection>}

                <DetailSection title="Rule discipline">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={ruleTone}>{violated || unverified ? <ShieldAlert size={13} /> : compliant ? <ShieldCheck size={13} /> : <AlertTriangle size={13} />}{ruleLabel}</Badge>
                    {trade.followedRules && <span className="text-xs text-muted-foreground">Plan followed: {trade.followedRules === "yes" ? "Yes" : trade.followedRules === "partial" ? "Partially" : "No"}</span>}
                    {trade.ruleEvaluation?.ruleSetName && <span className="text-xs text-muted-foreground">· {trade.ruleEvaluation.ruleSetName}</span>}
                  </div>
                  {trade.ruleEvaluation?.triggeredRules?.length ? (
                    <ul className="mt-3 space-y-2">
                      {trade.ruleEvaluation.triggeredRules.map((rule, index) => <li key={`${rule.ruleId}-${index}`} className="rounded-xl border border-border/60 bg-secondary/30 p-3">
                        <div className="flex items-center justify-between gap-3"><span className="text-xs font-semibold text-foreground">{rule.ruleName}</span><Badge variant={rule.severity === "critical" || rule.severity === "high" ? "destructive" : "warning"} size="sm">{rule.severity}</Badge></div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{rule.message}</p>
                      </li>)}
                    </ul>
                  ) : trade.ruleEvaluation?.messages?.length ? <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{trade.ruleEvaluation.messages.join(" · ")}</p> : <p className="mt-3 text-xs text-muted-foreground">No rule evaluation details recorded.</p>}
                </DetailSection>

                <DetailSection title="Trade notes">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/85">{trade.notes || <span className="text-muted-foreground">No trade notes added.</span>}</p>
                </DetailSection>
              </div>

              <div className="space-y-6">
                <DetailSection title="Review record" action={trade.reviewRating ? <span className="flex items-center gap-1 text-xs font-semibold text-amber-500"><Star size={13} fill="currentColor" />{trade.reviewRating}/5</span> : null}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={reviewed ? "success" : "warning"}>{reviewed ? "Review complete" : flagged ? "Flagged for follow-up" : "Not reviewed yet"}</Badge>
                    {trade.executionGrade && <Badge variant="outline">Execution {trade.executionGrade}</Badge>}
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4">
                    <Field label="Intended plan" value={trade.strategy || "—"} />
                    <Field label="Trade management" value={trade.tradeManagement || "—"} />
                    <Field label="Entry emotion" value={emotionLabel(trade.entryEmotion)} />
                    <Field label="Exit emotion" value={emotionLabel(trade.exitEmotion)} />
                  </div>
                  {trade.entryConfluences?.length ? <div className="mt-4"><h4 className="text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">Entry confluences</h4><div className="mt-2 flex flex-wrap gap-1.5">{trade.entryConfluences.map((item) => <Badge key={item} variant="muted">{item}</Badge>)}</div></div> : null}
                  {trade.mistakeTags?.length ? <div className="mt-3 flex flex-wrap gap-1.5">{trade.mistakeTags.map((tag) => <Badge key={tag} variant="muted">{tag}</Badge>)}</div> : null}
                  <ReviewText title="What went well" value={trade.whatWentWell} />
                  <ReviewText title="To improve" value={trade.whatToImprove} />
                  <ReviewText title="Lesson learned" value={trade.lessonsLearned} />
                  <ReviewText title="Review notes" value={trade.reviewNotes} />
                  {!trade.whatWentWell && !trade.whatToImprove && !trade.lessonsLearned && !trade.reviewNotes && <p className="mt-3 text-xs text-muted-foreground">{reviewed ? "This review has no written reflections." : "Review reflections will appear here once recorded."}</p>}
                </DetailSection>

                <DetailSection title="Chart captures" action={trade.screenshots?.length ? <span className="text-[10px] text-muted-foreground">{trade.screenshots.length} attached</span> : null}>
                  {trade.screenshots?.length ? <div className="grid grid-cols-2 gap-3">{trade.screenshots.map((src, index) => { const title = trade.screenshotTitles?.[index] || `Chart ${index + 1}`; return <div key={`${index}-${src.slice(0, 24)}`} className="space-y-1.5"><button type="button" onClick={() => setPreview(src)} className="group relative block aspect-video w-full overflow-hidden rounded-lg border border-border bg-secondary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`View ${title}`}><Image src={src} alt={title} fill sizes="(max-width: 640px) 50vw, 360px" unoptimized className="object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none" /><span className="absolute inset-0 flex items-center justify-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100"><ImageIcon size={18} /></span></button><p className="truncate text-[13px] font-medium text-foreground/80" title={title}>{title}</p></div>; })}</div> : <p className="text-[13px] text-muted-foreground">No chart captures attached to this trade.</p>}
                </DetailSection>

                <DetailSection title="Record details">
                  <div className="grid grid-cols-2 gap-x-5 gap-y-3"><Field label="Trade ID" value={trade.id} mono /><Field label="Account ID" value={trade.accountId} mono /><Field label="Created" value={dateTime(trade.createdAt)} /><Field label="Last updated" value={dateTime(trade.updatedAt)} /></div>
                </DetailSection>
              </div>
            </div>
          </div>
          <footer className="flex justify-end border-t border-border/70 bg-card/80 px-5 py-3 sm:px-7">
            <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>Done</Button>
          </footer>
        </div>
        {preview && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md" onClick={() => setPreview(null)} role="presentation"><button type="button" onClick={() => setPreview(null)} className="absolute right-5 top-5 rounded-full bg-white/10 p-2 text-white" aria-label="Close image preview"><X size={18} /></button><div className="relative h-[88dvh] w-[94vw]"><Image src={preview} alt="Enlarged trade chart capture" fill sizes="94vw" unoptimized className="rounded-xl object-contain shadow-2xl" /></div></div>}
      </DialogContent>
    </Dialog>
  );
}

function Metric({ label, value, detail, tone = "neutral" }: { label: string; value: string; detail?: string; tone?: "positive" | "negative" | "neutral" }) {
  return <div className="min-w-0"><div className="text-xs font-medium text-muted-foreground">{label}</div><div className={`mt-1 truncate text-lg font-semibold tabular-nums tracking-tight ${tone === "positive" ? "text-emerald-500" : tone === "negative" ? "text-rose-500" : "text-foreground"}`}>{value}</div>{detail && <div className="mt-0.5 truncate text-xs text-muted-foreground">{detail}</div>}</div>;
}
function DetailSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section><div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>{action}</div><div className="rounded-xl border border-border bg-background p-4 sm:p-5">{children}</div></section>;
}
function Field({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return <div className="min-w-0"><div className="text-xs font-medium text-muted-foreground">{label}</div><div className={`mt-1 truncate text-[13px] font-medium text-foreground ${mono ? "font-mono" : "tabular-nums"}`} title={value}>{value}</div></div>;
}
function ReviewText({ title, value }: { title: string; value?: string | null }) {
  return value ? <div className="mt-4"><h4 className="text-xs font-semibold text-muted-foreground">{title}</h4><p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground/85">{value}</p></div> : null;
}
function emotionLabel(value: string | null | undefined) {
  if (!value) return "—";
  const emoji: Record<string, string> = { Calm: "😌", Confident: "😎", Focused: "🎯", Patient: "🧘", Anxious: "😰", Fearful: "😨", Greedy: "🤑", Frustrated: "😤", Revenge: "😡", Relieved: "😮‍💨", Excited: "🤩" };
  return `${emoji[value] || ""} ${value}`.trim();
}
function duration(start: string, end: string) {
  const minutes = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const remainder = minutes % 60;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${remainder}m` : `${remainder}m`;
}
