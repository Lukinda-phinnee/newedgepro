"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";

export default function TraderNotesError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Trader Notes failed to render", error);
  }, [error]);

  return (
    <div className="apple-ui tn-scope flex h-dvh w-full items-center justify-center bg-[var(--tn-canvas)] px-5">
      <div className="w-full max-w-md rounded-2xl border border-[var(--tn-border)] bg-[var(--tn-surface)] p-8 text-center">
        <span className="tn-danger-surface mx-auto flex size-11 items-center justify-center rounded-xl text-[var(--tn-danger)]">
          <AlertCircle size={21} aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-[19px] font-semibold tracking-[-0.015em] text-[var(--tn-text)]">
          Trader Notes couldn’t load
        </h1>
        <p className="mt-1.5 text-[13px] leading-5 text-[var(--tn-text-secondary)]">
          Something went wrong while loading your workspaces. Your notes are
          safe — try again in a moment.
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <button type="button" onClick={() => reset()} className="tn-btn-primary">
            Try again
          </button>
          <Link href="/trader-notes" className="tn-btn-secondary">
            Back to workspaces
          </Link>
        </div>
      </div>
    </div>
  );
}
