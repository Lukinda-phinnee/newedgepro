"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertCircle, Loader2, Trash2, X } from "lucide-react";
import type { TradingAccount } from "@/types/account";
import { useOperationFeedback } from "@/components/ui/operation-feedback";

interface DeleteAccountDialogProps {
  account: TradingAccount | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccountDeleted: (accountId: string) => void;
}

export function DeleteAccountDialog({
  account,
  open,
  onOpenChange,
  onAccountDeleted,
}: DeleteAccountDialogProps) {
  const { showFeedback, showProcessing } = useOperationFeedback();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!account) return null;

  const handleDelete = async () => {
    setError(null);
    setLoading(true);
    showProcessing("Deleting account…");

    try {
      const response = await fetch(`/api/accounts/${account.id}`, {
        method: "DELETE",
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to delete account");
      }

      onAccountDeleted(account.id);
      onOpenChange(false);
    } catch (err: unknown) {
      showFeedback({ kind: "failure", title: "Account wasn’t deleted", description: err instanceof Error ? err.message : "Please try again." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apple-ui max-w-md p-0">
        <div className="relative border-b border-border bg-muted/30 p-5 sm:p-6">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => onOpenChange(false)}
            className="absolute top-5 right-5 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={18} />
          </button>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-destructive/20 bg-destructive/10 px-2.5 py-1 text-[12px] font-medium text-destructive">
            <AlertCircle size={12} />
            <span>Danger Zone</span>
          </div>
          <DialogTitle className="mt-2 text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            Delete Trading Account
          </DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-muted-foreground">
            Are you sure you want to delete <span className="font-semibold text-foreground">{account.name}</span>?
          </DialogDescription>
        </div>

        <div className="space-y-4 p-5 sm:p-6">
          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-[13px] text-destructive">
              {error}
            </div>
          )}

          <p className="text-[13px] leading-relaxed text-muted-foreground">
            This will permanently remove this account from your portfolio hub. If this was your active default account, EdgePro will automatically assign your next account as primary.
          </p>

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
              type="button"
              onClick={handleDelete}
              disabled={loading}
              className="h-9 gap-1.5 bg-destructive px-4 text-[13px] font-medium text-primary-foreground shadow-sm hover:bg-destructive/90"
            >
              {loading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  Deleting...
                </>
              ) : (
                <>
                  <Trash2 size={14} />
                  Delete Account
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
