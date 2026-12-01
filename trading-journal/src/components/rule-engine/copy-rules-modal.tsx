"use client";

import { useState } from "react";
import { Copy, AlertCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TradingAccount } from "@/types/account";
import type { RuleSet } from "@/types/rules";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

interface CopyRulesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceRuleSet: RuleSet | null;
  accounts: TradingAccount[];
  onCopySuccess: (newSet: RuleSet) => void;
}

export function CopyRulesModal({
  open,
  onOpenChange,
  sourceRuleSet,
  accounts,
  onCopySuccess,
}: CopyRulesModalProps) {
  const { showFeedback, showProcessing } = useOperationFeedback();
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    accounts[0]?.id || "",
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!sourceRuleSet) return null;

  const targetAccount = accounts.find((a) => a.id === selectedAccountId);

  const handleCopy = async () => {
    if (!selectedAccountId) {
      showFeedback({ kind: "failure", title: "Choose an account", description: "Select a target trading account before copying rules." });
      return;
    }

    setIsSubmitting(true);
    showProcessing("Copying rules…");

    try {
      const res = await fetch("/api/rules/copy-to-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceRuleSetId: sourceRuleSet.id,
          targetAccountId: selectedAccountId,
          targetAccountName: targetAccount?.name,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to copy rules");
      }

      const { ruleSet } = await res.json();
      onCopySuccess(ruleSet);
      onOpenChange(false);
      showFeedback({ kind: "success", title: "Rules copied", description: `Rules were copied to “${targetAccount?.name ?? "the selected account"}”.` });
    } catch (err: unknown) {
      showFeedback({ kind: "failure", title: "Rules weren’t copied", description: err instanceof Error ? err.message : "Error copying rules" });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-h-[90vh] w-full max-w-md overflow-y-auto p-0 sm:max-w-md">
        {/* Header - Unified system gradient and borders */}
        <div className="relative border-b border-border bg-muted/30 p-5 sm:p-6">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close dialog"
            className="absolute top-5 right-5 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={18} />
          </button>

          <DialogTitle className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            Connect Rules to Account
          </DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-muted-foreground">
            Copy this rule set into dedicated guardrails for a specific account.
          </DialogDescription>
        </div>

        {/* Content - System unified background surfaces */}
        <div className="space-y-4 p-5 sm:p-6">
          <div className="rounded-xl border border-border/70 bg-card/60 p-3.5 space-y-1 text-[13px]">
            <span className="text-[12px] text-muted-foreground block font-medium">Source Rule Set:</span>
            <span className="font-semibold text-foreground block text-sm">
              {sourceRuleSet.name}
            </span>
            <span className="text-muted-foreground block text-[12px]">
              {sourceRuleSet.rules?.length || sourceRuleSet.ruleCount || 0} active rules will be duplicated.
            </span>
          </div>

          <div>
            <Label className="text-[13px] font-medium text-foreground">
              Select Target Trading Account
            </Label>
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-md border border-border bg-background px-3 text-[13px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} className="bg-popover text-popover-foreground">
                  {acc.name} ({acc.currency} {acc.startingBalance.toLocaleString()} — {acc.accountType})
                </option>
              ))}
            </select>
          </div>

          <p className="text-[12px] text-muted-foreground leading-relaxed">
            By default, the Rule Engine applies system-wide. Connecting rules to an account creates an account-specific rule set so that this account enforces custom constraints independently of global rules.
          </p>
        </div>

        {/* Footer - Unified system muted background and borders */}
        <div className="flex items-center justify-end gap-2.5 border-t border-border/80 bg-muted/20 px-5 py-4 sm:px-6">
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="text-[13px] text-muted-foreground hover:text-foreground press-scale-sm"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleCopy}
            disabled={isSubmitting}
            className="h-9 rounded-md bg-primary px-3.5 text-[13px] font-medium text-primary-foreground shadow-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isSubmitting ? "Connecting..." : "Duplicate to Account"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
