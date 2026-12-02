"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Building2, Check, ImagePlus, LoaderCircle, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PropfirmChallengeDashboard } from "@/components/propfirm-tracker/propfirm-challenge-dashboard";
import { PropfirmCard } from "@/components/propfirm-tracker/propfirm-card";
import type { PropfirmRecord } from "@/types/propfirm-tracker";

type PhaseRules = PropfirmRecord["phases"][number];
const EVALUATION_TYPES = ["1-phase", "2-phase", "3-phase", "Instant funding", "Custom"];

function createPhase(name: string): PhaseRules {
  return { name, profitTarget: "", dailyLossLimit: "", maxDrawdown: "", drawdownType: "not-set", riskPerTrade: "", maxOpenRisk: "", minTradingDays: "", maxTradesPerDay: "", consistencyLimit: "", newsTrading: "not-set", overnightHolding: false, weekendHolding: false };
}

function phasesForType(type: string): PhaseRules[] {
  if (type === "Instant funding") return [createPhase("Funded")];
  if (type === "1-phase") return [createPhase("Phase 1")];
  if (type === "3-phase") return [createPhase("Phase 1"), createPhase("Phase 2"), createPhase("Phase 3")];
  if (type === "Custom") return [createPhase("Phase 1")];
  return [createPhase("Phase 1"), createPhase("Phase 2")];
}

export default function PropfirmTrackerPage() {
  const [firms, setFirms] = useState<PropfirmRecord[]>([]);
  const [selectedFirmId, setSelectedFirmId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [evaluation, setEvaluation] = useState("2-phase");
  const [phases, setPhases] = useState<PhaseRules[]>(() => phasesForType("2-phase"));
  const [logo, setLogo] = useState<string | null>(null);
  const [logoError, setLogoError] = useState("");
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [addStep, setAddStep] = useState(0);
  const [pageError, setPageError] = useState("");
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/propfirms", { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "We couldn’t load your prop firms.");
        setFirms(data.firms as PropfirmRecord[]);
      })
      .catch((error: unknown) => { if (!controller.signal.aborted) setPageError(error instanceof Error ? error.message : "We couldn’t load your prop firms."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const handleLogoChange = (file?: File) => {
    setLogoError("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { setLogoError("Choose a PNG, JPG, or WebP image."); return; }
    if (file.size > 2 * 1024 * 1024) { setLogoError("Logo must be smaller than 2 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => setLogo(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addStep < 3) {
      if (addStep === 0 && !name.trim()) { setFormError("Enter a prop firm name to continue."); return; }
      if (addStep === 0 && logoError) { setFormError("Fix the logo upload before continuing."); return; }
      setFormError(""); setAddStep((step) => step + 1); return;
    }
    setSaving(true); setFormError("");
    try {
      const response = await fetch("/api/propfirms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), evaluation, phases, logo }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "We couldn’t add that prop firm.");
      setFirms((current) => [...current, data.firm as PropfirmRecord]);
      setSelectedFirmId(data.firm.id as string);
      setName(""); setEvaluation("2-phase"); setPhases(phasesForType("2-phase")); setLogo(null);
      setAddStep(0);
      setAddDialogOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "We couldn’t add that prop firm.");
    } finally { setSaving(false); }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id); setPageError("");
    try {
      const response = await fetch(`/api/propfirms/${id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "We couldn’t remove that prop firm.");
      setFirms((current) => current.filter((firm) => firm.id !== id));
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "We couldn’t remove that prop firm.");
    } finally { setDeletingId(null); }
  };

  const selectedFirm = selectedFirmId ? firms.find((firm) => firm.id === selectedFirmId) : null;

  return (
    <main className={`w-full space-y-7 ${selectedFirm ? "[&_*]:!font-normal" : "apple-ui"}`} aria-label="Propfirm tracker">
      {!selectedFirm && (
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Propfirm tracker</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground"><Building2 size={15} className="text-primary" />{firms.length} {firms.length === 1 ? "firm" : "firms"} tracked</div>
            <Button type="button" onClick={() => setAddDialogOpen(true)} className="h-9 gap-1.5 px-3.5 text-sm font-medium"><Plus size={15} />Add prop firm</Button>
          </div>
        </header>
      )}

      <Dialog open={addDialogOpen} onOpenChange={(open) => { setAddDialogOpen(open); if (!open) setAddStep(0); }}>
        <DialogContent className="apple-ui max-h-[min(90dvh,900px)] max-w-3xl overflow-y-auto rounded-2xl border-border bg-card p-0 shadow-xl">
          <div className="flex items-start justify-between border-b border-border p-5 sm:p-7">
            <div><DialogTitle className="text-xl font-semibold">Add a prop firm</DialogTitle><DialogDescription className="mt-1">Add the firm details and rules you want to track.</DialogDescription></div>
            <button type="button" aria-label="Close dialog" onClick={() => setAddDialogOpen(false)} className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><X size={18} /></button>
          </div>
          <div className="px-5 pt-5 sm:px-7 sm:pt-6">
            <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground"><span>Step {addStep + 1} of 4</span><span>{["Firm details", "Targets & loss limits", "Risk & conditions", "Review"][addStep]}</span></div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Add prop firm progress" aria-valuemin={1} aria-valuemax={4} aria-valuenow={addStep + 1}><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${((addStep + 1) / 4) * 100}%` }} /></div>
          </div>
          <form onSubmit={handleSubmit} className="p-5 sm:p-7">
          {addStep === 0 && <section aria-labelledby="firm-details-title" className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2"><h3 id="firm-details-title" className="text-base font-semibold">Firm details</h3><Label htmlFor="propfirm-name">Prop firm name</Label><Input id="propfirm-name" value={name} onChange={(event) => { setName(event.target.value); setFormError(""); }} placeholder="e.g. Apex Trader Funding" maxLength={80} required /></div>
          <div className="space-y-2"><Label htmlFor="evaluation-type">Evaluation type</Label><select id="evaluation-type" value={evaluation} onChange={(event) => { setEvaluation(event.target.value); setPhases(phasesForType(event.target.value)); }} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">{EVALUATION_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></div>
          <div className="space-y-2">
            <Label htmlFor="propfirm-logo">Firm logo <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <input ref={fileInputRef} id="propfirm-logo" type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(event) => handleLogoChange(event.target.files?.[0])} />
            <button type="button" onClick={() => fileInputRef.current?.click()} className="flex min-h-[126px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 text-center text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5">
              {logo ? <><img src={logo} alt="Prop firm logo preview" className="size-14 rounded-lg object-contain" /><span className="text-xs">Change logo</span></> : <><ImagePlus size={22} className="text-primary" /><span>Upload logo</span><span className="text-xs">Image up to 2 MB</span></>}
            </button>
            {logoError && <p className="text-xs text-destructive">{logoError}</p>}
          </div>
          </section>}
          {(addStep === 1 || addStep === 2) && <section aria-labelledby="challenge-rules-title" className="space-y-5">
            <div><h3 id="challenge-rules-title" className="text-base font-semibold">{addStep === 1 ? "Targets & loss limits" : "Risk & trading conditions"}</h3><p className="mt-1 text-sm text-muted-foreground">{addStep === 1 ? "Set each phase’s profit target and drawdown boundaries." : "Add exposure limits and trading restrictions you want to track."} Blank values are skipped.</p></div>
          <div className="space-y-3 lg:col-span-3">
            <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div><p className="text-sm font-semibold text-foreground">Evaluation phases &amp; risk rules</p><p className="mt-1 text-xs leading-5 text-muted-foreground">Set each firm limit by phase. Blank limits are simply left untracked.</p></div>
              {evaluation === "Custom" && <Button type="button" variant="outline" size="sm" onClick={() => setPhases([...phases, createPhase(`Phase ${phases.length + 1}`)])}><Plus />Add phase</Button>}
            </div>
            <div className="space-y-4">{phases.map((phase, index) => {
              const updatePhase = (values: Partial<PhaseRules>) => setPhases(phases.map((item, itemIndex) => itemIndex === index ? { ...item, ...values } : item));
              const numberField = (key: "profitTarget" | "dailyLossLimit" | "maxDrawdown" | "riskPerTrade" | "maxOpenRisk" | "minTradingDays" | "maxTradesPerDay" | "consistencyLimit", label: string, unit?: string) => <div className="space-y-1.5" key={key}>
                <Label htmlFor={`${key}-${index}`} className="text-sm font-medium">{label}</Label>
                <div className="relative"><Input id={`${key}-${index}`} type="number" min="0" step="any" value={phase[key]} onChange={(e) => updatePhase({ [key]: e.target.value } as Partial<PhaseRules>)} placeholder="Not set" className={unit ? "pr-9" : ""} />{unit && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">{unit}</span>}</div>
              </div>;
              const selectField = (id: string, label: string, value: string, options: [string, string][], onChange: (value: string) => void) => <div className="space-y-1.5" key={id}>
                <Label htmlFor={`${id}-${index}`} className="text-sm font-medium">{label}</Label>
                <select id={`${id}-${index}`} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">{options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</select>
              </div>;
              return <fieldset key={index} className="border-t border-border/70 pt-5 first:border-t-0 first:pt-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-medium text-primary">{String(index + 1).padStart(2, "0")}</span>{evaluation === "Custom" ? <Input aria-label="Phase name" value={phase.name} onChange={(e) => updatePhase({ name: e.target.value })} maxLength={40} className="h-9 max-w-56 font-medium" /> : <div><p className="text-sm font-semibold text-foreground">{phase.name}</p><p className="text-xs text-muted-foreground">Configure this stage’s limits</p></div>}</div>
                  {evaluation === "Custom" && phases.length > 1 && <button type="button" onClick={() => setPhases(phases.filter((_, i) => i !== index))} className="rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive">Remove</button>}
                </div>
                <div className="space-y-5 pt-4">
                  {addStep === 1 && <section><div className="mb-3"><p className="text-sm font-semibold text-foreground">Targets &amp; loss limits</p><p className="mt-1 text-xs text-muted-foreground">The firm’s pass target and account loss boundaries.</p></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {numberField("profitTarget", "Profit target", "%")}
                    {numberField("dailyLossLimit", "Daily loss limit", "%")}
                    {numberField("maxDrawdown", "Maximum drawdown", "%")}
                    {selectField("drawdown", "Drawdown calculation", phase.drawdownType, [["not-set", "Not set"], ["static", "Static"], ["trailing", "Trailing"], ["end-of-day", "End-of-day trailing"]], (value) => updatePhase({ drawdownType: value }))}
                  </div></section>}
                  {addStep === 2 && <><section><div className="mb-3"><p className="text-sm font-semibold text-foreground">Position &amp; consistency</p><p className="mt-1 text-xs text-muted-foreground">Define your own exposure limits within the firm’s rules.</p></div><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {numberField("riskPerTrade", "Risk per trade", "%")}
                    {numberField("maxOpenRisk", "Total open risk", "%")}
                    {numberField("maxTradesPerDay", "Trades per day", "trades")}
                    {numberField("consistencyLimit", "Consistency limit", "%")}
                    {numberField("minTradingDays", "Minimum trading days", "days")}
                  </div></section>
                  <section className="border-t border-border/60 pt-5"><div className="mb-3"><p className="text-sm font-semibold text-foreground">Trading conditions</p><p className="mt-1 text-xs text-muted-foreground">Note restrictions that affect when positions may be held.</p></div><div className="grid gap-4 sm:grid-cols-2">
                    {selectField("news", "News trading", phase.newsTrading, [["not-set", "Not set"], ["allowed", "Allowed"], ["restricted", "Restricted around news"], ["prohibited", "Prohibited"]], (value) => updatePhase({ newsTrading: value }))}
                    <div className="grid gap-2 sm:grid-cols-2 sm:items-end"><label className="flex min-h-10 items-center gap-2.5 rounded-lg border border-border bg-muted/20 px-3 text-[13px] text-foreground"><input type="checkbox" checked={phase.overnightHolding} onChange={(e) => updatePhase({ overnightHolding: e.target.checked })} className="!min-h-4 !min-w-4 size-4 accent-primary" />Overnight positions allowed</label><label className="flex min-h-10 items-center gap-2.5 rounded-lg border border-border bg-muted/20 px-3 text-[13px] text-foreground"><input type="checkbox" checked={phase.weekendHolding} onChange={(e) => updatePhase({ weekendHolding: e.target.checked })} className="!min-h-4 !min-w-4 size-4 accent-primary" />Weekend positions allowed</label></div>
                  </div></section></>}
                </div>
              </fieldset>;
            })}</div>
          </div>
          </section>}
          {addStep === 3 && <section aria-labelledby="review-firm-title" className="space-y-5">
            <div><h3 id="review-firm-title" className="text-base font-semibold">Review your prop firm</h3><p className="mt-1 text-sm text-muted-foreground">Check the details before adding it to your tracker.</p></div>
            <div className="rounded-xl border border-border bg-muted/20 p-4 sm:p-5">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <div className="flex size-11 items-center justify-center overflow-hidden rounded-xl border border-border bg-card">{logo ? <img src={logo} alt="" className="size-full object-contain p-1" /> : <span className="text-sm font-semibold text-primary">{name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("")}</span>}</div>
                <div className="min-w-0"><p className="truncate text-base font-semibold">{name.trim() || "Prop firm name"}</p><p className="text-sm text-muted-foreground">{evaluation}</p></div>
              </div>
              <div className="divide-y divide-border">{phases.map((phase, index) => {
                const rules = [["Profit target", phase.profitTarget, "%"], ["Daily loss limit", phase.dailyLossLimit, "%"], ["Maximum drawdown", phase.maxDrawdown, "%"], ["Drawdown", phase.drawdownType === "not-set" ? "" : phase.drawdownType, ""], ["Risk per trade", phase.riskPerTrade, "%"], ["Max open risk", phase.maxOpenRisk, "%"], ["Minimum trading days", phase.minTradingDays, " days"], ["Trades per day", phase.maxTradesPerDay, ""], ["Consistency limit", phase.consistencyLimit, "%"], ["News trading", phase.newsTrading === "not-set" ? "" : phase.newsTrading, ""], ["Overnight", phase.overnightHolding ? "Allowed" : "", ""], ["Weekend", phase.weekendHolding ? "Allowed" : "", ""]] as const;
                return <div key={`${phase.name}-${index}`} className="py-4 last:pb-0"><p className="mb-2 text-sm font-semibold">{phase.name || `Phase ${index + 1}`}</p><div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">{rules.filter(([, value]) => Boolean(value)).map(([label, value, unit]) => <p key={label} className="text-muted-foreground">{label}: <span className="font-medium text-foreground">{value}{unit}</span></p>)}</div>{rules.every(([, value]) => !value) && <p className="text-sm text-muted-foreground">No limits set for this phase.</p>}</div>;
              })}</div>
            </div>
          </section>}
          {formError && <p role="alert" className="mt-4 text-sm text-destructive">{formError}</p>}
          <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>{addStep > 0 ? <Button type="button" variant="outline" onClick={() => { setFormError(""); setAddStep((step) => step - 1); }} className="h-9 gap-1.5 text-sm"><ArrowLeft size={15} />Back</Button> : <Button type="button" variant="ghost" onClick={() => setAddDialogOpen(false)} className="h-9 text-sm">Cancel</Button>}</div>
            {addStep < 3 ? <Button type="button" onClick={() => { if (addStep === 0 && !name.trim()) { setFormError("Enter a prop firm name to continue."); return; } if (addStep === 0 && logoError) { setFormError("Fix the logo upload before continuing."); return; } setFormError(""); setAddStep((step) => step + 1); }} className="h-9 gap-1.5 px-4 text-sm">Continue<ArrowRight size={15} /></Button> : <Button type="submit" disabled={saving || !name.trim()} className="h-9 gap-1.5 px-4 text-sm">{saving ? <LoaderCircle size={15} className="motion-safe:animate-spin" /> : <Check size={15} />}{saving ? "Adding…" : "Add prop firm"}</Button>}
          </div>
          </form>
        </DialogContent>
      </Dialog>

      {pageError && <p role="alert" className="rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive">{pageError}</p>}
      {loading ? (
        <section role="status" aria-live="polite" aria-label="Loading prop firms" className="apple-ui flex min-h-48 items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm text-muted-foreground">
          <LoaderCircle size={16} className="motion-safe:animate-spin text-primary" />
          Loading prop firms…
        </section>
      ) : selectedFirmId && firms.some((firm) => firm.id === selectedFirmId) ? (
        <PropfirmChallengeDashboard key={selectedFirmId} firm={firms.find((firm) => firm.id === selectedFirmId)!} onBack={() => setSelectedFirmId(null)} />
      ) : firms.length > 0 ? (
        <section aria-label="Tracked prop firms" className="grid items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {firms.map((firm) => (
            <PropfirmCard
              key={firm.id}
              firm={firm}
              onOpen={setSelectedFirmId}
              onDelete={handleDelete}
              isDeleting={deletingId === firm.id}
            />
          ))}
        </section>
      ) : (
        <section className="apple-ui flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Building2 size={24} />
          </div>
          <p className="mt-3 text-base font-semibold text-foreground">No prop firms added yet</p>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Track evaluation phases, drawdown limits, profit targets, and challenge rules in one place.
          </p>
          <Button
            type="button"
            onClick={() => setAddDialogOpen(true)}
            className="mt-4 h-9 gap-1.5 px-3.5 text-sm font-medium"
          >
            <Plus size={15} />
            Add your first firm
          </Button>
        </section>
      )}
    </main>
  );
}
