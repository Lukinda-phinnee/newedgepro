"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, CircleHelp, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type FeedbackKind = "confirmation" | "processing" | "success" | "failure";
type FeedbackOptions = { kind: FeedbackKind; title: string; description: string; confirmLabel?: string; cancelLabel?: string; autoCloseMs?: number };
type FeedbackContextValue = {
  showFeedback: (options: FeedbackOptions) => void;
  showProcessing: (title: string, description?: string) => void;
  confirmAction: (options: Omit<FeedbackOptions, "kind" | "autoCloseMs">) => Promise<boolean>;
};
const FeedbackContext = createContext<FeedbackContextValue | null>(null);

export function OperationFeedbackProvider({ children }: { children: React.ReactNode }) {
  const [feedback, setFeedback] = useState<FeedbackOptions | null>(null);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const close = useCallback((confirmed = false) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setFeedback(null);
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
  }, []);
  const showFeedback = useCallback((options: FeedbackOptions) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    resolveRef.current?.(false);
    resolveRef.current = null;
    setFeedback(options);
    if (options.kind === "success") {
      timerRef.current = setTimeout(() => close(), options.autoCloseMs ?? 3600);
    }
  }, [close]);
  const showProcessing = useCallback((title: string, description = "Please wait while we complete this operation.") => {
    showFeedback({ kind: "processing", title, description });
  }, [showFeedback]);
  const confirmAction = useCallback((options: Omit<FeedbackOptions, "kind" | "autoCloseMs">) => new Promise<boolean>((resolve) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    resolveRef.current?.(false);
    resolveRef.current = resolve;
    setFeedback({ ...options, kind: "confirmation" });
  }), []);
  const startConfirmedAction = useCallback(() => {
    if (!feedback || feedback.kind !== "confirmation") return;
    setFeedback({
      ...feedback,
      kind: "processing",
      title: "Processing…",
      description: "Please wait while we complete this operation.",
    });
    resolveRef.current?.(true);
    resolveRef.current = null;
  }, [feedback]);
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); resolveRef.current?.(false); }, []);

  const Icon = feedback?.kind === "success" ? CheckCircle2 : feedback?.kind === "failure" ? AlertCircle : feedback?.kind === "processing" ? LoaderCircle : CircleHelp;
  const tone = feedback?.kind === "success" ? "text-success bg-success/10" : feedback?.kind === "failure" ? "text-destructive bg-destructive/10" : "text-primary bg-primary/10";
  const isAlert = feedback?.kind === "confirmation" || feedback?.kind === "failure";
  const isToast = feedback?.kind === "success" || feedback?.kind === "processing";
  return <FeedbackContext.Provider value={{ showFeedback, showProcessing, confirmAction }}>
    {children}
    <Dialog open={isAlert} onOpenChange={(open) => { if (!open && isAlert) close(false); }}>
      <DialogContent className="apple-ui max-w-sm rounded-2xl border-border bg-card p-6 shadow-xl data-[starting-style]:translate-y-1 data-[starting-style]:scale-[.99] data-[ending-style]:translate-y-1 data-[ending-style]:scale-[.99] transition-[opacity,transform] duration-200 motion-reduce:transition-opacity">
        {(feedback?.kind === "confirmation" || feedback?.kind === "failure") && (
          <button type="button" onClick={() => close(false)} aria-label="Close" className="absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <X size={16} />
          </button>
        )}
        {isAlert && feedback && <div className="flex flex-col items-center text-center">
          <div className={`mb-3 flex size-10 items-center justify-center rounded-full ${tone}`}>
            <Icon size={20} strokeWidth={2} />
          </div>
          <DialogTitle className="text-lg font-semibold tracking-tight">{feedback.title}</DialogTitle>
          <DialogDescription className="mt-2 max-w-[34ch] text-sm">{feedback.description}</DialogDescription>
          {feedback.kind === "confirmation" ? (
            <div className="mt-6 flex w-full gap-2">
              <Button variant="outline" className="min-h-10 flex-1" onClick={() => close(false)}>{feedback.cancelLabel ?? "Cancel"}</Button>
              <Button variant={/(delete|remove|reset|discard|clear)/i.test(feedback.confirmLabel ?? "") ? "destructive" : "default"} className="min-h-10 flex-1" onClick={startConfirmedAction}>{feedback.confirmLabel ?? "Confirm"}</Button>
            </div>
          ) : (
            <Button variant="outline" className="mt-6 min-h-10 w-full" onClick={() => close(false)}>Done</Button>
          )}
        </div>}
      </DialogContent>
    </Dialog>
    {isToast && feedback && (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-busy={feedback.kind === "processing"}
        className="apple-ui fixed inset-x-4 top-4 z-[100] mx-auto w-full max-w-sm animate-in fade-in slide-in-from-top-2 duration-200 motion-reduce:animate-none sm:inset-x-auto sm:right-6 sm:mx-0"
      >
        <div className="flex items-start gap-3 rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-lg">
          <div className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full ${tone}`}>
            <Icon className={feedback.kind === "processing" ? "motion-safe:animate-spin" : undefined} size={18} strokeWidth={2} />
          </div>
          <div className="min-w-0 flex-1 pt-0.5">
            <p className="text-sm font-semibold leading-5 text-foreground">{feedback.title}</p>
            <p className="mt-0.5 break-words text-[13px] leading-5 text-muted-foreground">{feedback.description}</p>
          </div>
          {feedback.kind === "success" && (
            <button type="button" onClick={() => close(false)} aria-label="Dismiss message" className="-mr-1 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <X size={16} />
            </button>
          )}
        </div>
      </div>
    )}
  </FeedbackContext.Provider>;
}

export function useOperationFeedback() {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error("useOperationFeedback must be used inside OperationFeedbackProvider");
  return value;
}
