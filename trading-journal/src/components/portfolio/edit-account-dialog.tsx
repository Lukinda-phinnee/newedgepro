"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Check,
  DollarSign,
  Loader2,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import type { TradingAccount, AccountStatus } from "@/types/account";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

interface EditAccountDialogProps {
  account: TradingAccount | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccountUpdated: (updated: TradingAccount) => void;
}

export function EditAccountDialog({
  account,
  open,
  onOpenChange,
  onAccountUpdated,
}: EditAccountDialogProps) {
  const { showFeedback, showProcessing } = useOperationFeedback();
  const [name, setName] = useState("");
  const [brokerName, setBrokerName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [currentBalance, setCurrentBalance] = useState("");
  const [status, setStatus] = useState<AccountStatus>("active");
  const [notes, setNotes] = useState("");

  const [maxDailyLossPercent, setMaxDailyLossPercent] = useState("2.0");
  const [maxDrawdownPercent, setMaxDrawdownPercent] = useState("6.0");
  const [profitTargetPercent, setProfitTargetPercent] = useState("10.0");
  const [riskPerTradePercent, setRiskPerTradePercent] = useState("1.0");
  const [maxTradesPerDay, setMaxTradesPerDay] = useState("3");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (account) {
      setName(account.name);
      setBrokerName(account.brokerName || "");
      setAccountNumber(account.accountNumber || "");
      setCurrentBalance(String(account.currentBalance));
      setStatus(account.status);
      setNotes(account.notes || "");
      setMaxDailyLossPercent(String(account.maxDailyLossPercent));
      setMaxDrawdownPercent(String(account.maxDrawdownPercent));
      setProfitTargetPercent(String(account.profitTargetPercent));
      setRiskPerTradePercent(String(account.riskPerTradePercent));
      setMaxTradesPerDay(String(account.maxTradesPerDay));
      setError(null);
    }
  }, [account]);

  if (!account) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const balanceNum = Number(currentBalance);
    if (!Number.isFinite(balanceNum) || balanceNum < 0) {
      setError("Please specify a valid balance.");
      return;
    }

    setLoading(true);
    showProcessing("Saving account changes…");

    try {
      const response = await fetch(`/api/accounts/${account.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || undefined,
          brokerName: brokerName.trim() || null,
          accountNumber: accountNumber.trim() || null,
          currentBalance: balanceNum,
          status,
          notes: notes.trim() || null,
          maxDailyLossPercent: Number(maxDailyLossPercent),
          maxDrawdownPercent: Number(maxDrawdownPercent),
          profitTargetPercent: Number(profitTargetPercent),
          riskPerTradePercent: Number(riskPerTradePercent),
          maxTradesPerDay: Math.round(Number(maxTradesPerDay)),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to update account");
      }

      onAccountUpdated(data.account);
      onOpenChange(false);
    } catch (err: unknown) {
      showFeedback({ kind: "failure", title: "Account wasn’t updated", description: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-h-[90vh] max-w-xl overflow-y-auto p-0 sm:max-w-xl">
        <div className="relative border-b border-border/80 bg-muted/30 p-5 sm:p-6">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => onOpenChange(false)}
            className="absolute top-5 right-5 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={18} />
          </button>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[12px] font-medium text-primary">
            <Sliders size={12} />
            <span>Account Settings</span>
          </div>
          <DialogTitle className="mt-2 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
            Edit Account & Guardrails
          </DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-muted-foreground">
            Adjust limits, status, and details for {account.name}.
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5 sm:p-6">
          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[13px] text-destructive">
              {error}
            </div>
          )}

          {/* Account Details */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-account-name" className="text-[13px]">
                Account Name
              </Label>
              <Input
                id="edit-account-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="h-9 text-[13px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-broker-name" className="text-[13px]">
                Broker / Firm Name
              </Label>
              <Input
                id="edit-broker-name"
                value={brokerName}
                onChange={(e) => setBrokerName(e.target.value)}
                placeholder="e.g. Apex, IBKR"
                className="h-9 text-[13px]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-current-balance" className="text-[13px]">
                Current Equity / Balance ({account.currency})
              </Label>
              <Input
                id="edit-current-balance"
                type="number"
                step="any"
                value={currentBalance}
                onChange={(e) => setCurrentBalance(e.target.value)}
                required
                className="h-9 text-[13px] font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-account-status" className="text-[13px]">
                Account Status
              </Label>
              <select
                id="edit-account-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as AccountStatus)}
                className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-[13px] text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="passed">Target Passed / Funded</option>
                <option value="breached">Breached</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>

          {/* Guardrails */}
          <div className="space-y-3 rounded-xl border border-border/70 bg-card/60 p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-primary" />
              <h4 className="text-[13px] font-semibold text-foreground">
                Guardrail Rules
              </h4>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="edit-max-daily-loss" className="text-[12px] text-muted-foreground">
                  Max Daily Loss (%)
                </Label>
                <Input
                  id="edit-max-daily-loss"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="100"
                  value={maxDailyLossPercent}
                  onChange={(e) => setMaxDailyLossPercent(e.target.value)}
                  className="h-9 text-[13px] font-medium"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="edit-max-drawdown" className="text-[12px] text-muted-foreground">
                  Max Drawdown (%)
                </Label>
                <Input
                  id="edit-max-drawdown"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="100"
                  value={maxDrawdownPercent}
                  onChange={(e) => setMaxDrawdownPercent(e.target.value)}
                  className="h-9 text-[13px] font-medium"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="edit-profit-target" className="text-[12px] text-muted-foreground">
                  Profit Target (%)
                </Label>
                <Input
                  id="edit-profit-target"
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="1000"
                  value={profitTargetPercent}
                  onChange={(e) => setProfitTargetPercent(e.target.value)}
                  className="h-9 text-[13px] font-medium"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="edit-risk-trade" className="text-[12px] text-muted-foreground">
                  Risk Per Trade (%)
                </Label>
                <Input
                  id="edit-risk-trade"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="100"
                  value={riskPerTradePercent}
                  onChange={(e) => setRiskPerTradePercent(e.target.value)}
                  className="h-9 text-[13px] font-medium"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <Label htmlFor="edit-max-trades" className="text-[13px] text-foreground/80">
                Max Trades Per Day
              </Label>
              <Input
                id="edit-max-trades"
                type="number"
                min="1"
                max="100"
                value={maxTradesPerDay}
                onChange={(e) => setMaxTradesPerDay(e.target.value)}
                className="h-8 w-20 text-center text-[13px] font-semibold"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={loading}
              className="h-9 px-4 text-[13px]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="h-9 gap-1.5 bg-primary px-5 text-[13px] font-medium text-primary-foreground shadow-none hover:bg-primary/90"
            >
              {loading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Check size={14} />
                  Save Changes
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
