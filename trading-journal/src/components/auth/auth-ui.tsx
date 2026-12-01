"use client";

import { useTheme } from "next-themes";
import { Eye, EyeOff, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Shared Apple-style tokens for the authentication screens.
 *
 * Values map to HIG dynamic colors — label, secondaryLabel, link and system
 * red — expressed as explicit light/dark pairs so the two halves of the split
 * screen keep the same hierarchy in both appearances.
 */
export const authLabelClass =
  "text-[13px] font-medium leading-none tracking-[-0.005em] text-[#1d1d1f] dark:text-[#f5f5f7]";

export const authBodyClass =
  "text-[15px] leading-[1.5] tracking-[-0.005em] text-[#6e6e73] dark:text-[#a1a1a6]";

export const authLinkClass =
  "text-[#0066cc] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 dark:text-[#2997ff]";

/** 44pt control height, 10pt radius, filled surface — no visible border at rest. */
export const authFieldClass = cn(
  "h-11 w-full rounded-[10px] border-0 bg-[#f5f5f7] px-3.5 py-0 text-[16px] tracking-[-0.005em] text-[#1d1d1f] shadow-none",
  "placeholder:text-[#86868b]",
  "focus:border focus:border-[#0071e3] focus:ring-4 focus:ring-[#0071e3]/15",
  "aria-invalid:border aria-invalid:border-[#d70015]/60 dark:aria-invalid:border-[#ff453a]/60",
  "dark:bg-[#1d1d1f] dark:text-[#f5f5f7] dark:placeholder:text-[#8e8e93]",
);

/** One prominent action per screen, 44pt tall, accent blue. */
export const authPrimaryButtonClass = cn(
  "h-11 w-full rounded-[10px] border-0 bg-[#0071e3] px-5 text-[15px] font-medium tracking-[-0.005em] text-white shadow-none",
  "hover:bg-[#0077ed] active:scale-[0.995]",
  "focus-visible:ring-4 focus-visible:ring-[#0071e3]/30",
  "disabled:opacity-100",
);

export function AuthAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[13px] leading-[1.4] text-[#d70015] dark:text-[#ff453a]">
      {message}
    </p>
  );
}

export function AuthFieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-[12px] leading-[1.4] tracking-[0.005em] text-[#d70015] dark:text-[#ff453a]">
      {message}
    </p>
  );
}

export function AuthPasswordToggle({
  visible,
  onToggle,
}: {
  visible: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? "Hide password" : "Show password"}
      className="absolute right-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#86868b] transition-colors hover:text-[#1d1d1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 dark:text-[#8e8e93] dark:hover:text-[#f5f5f7]"
    >
      {visible ? (
        <EyeOff size={16} strokeWidth={1.5} aria-hidden />
      ) : (
        <Eye size={16} strokeWidth={1.5} aria-hidden />
      )}
    </button>
  );
}

export function AuthSwitch({
  id,
  prompt,
  actionLabel,
  onClick,
}: {
  id?: string;
  prompt: string;
  actionLabel: string;
  onClick: () => void;
}) {
  return (
    <p className="pt-1 text-center text-[13px] leading-[1.45] tracking-[-0.005em] text-[#6e6e73] dark:text-[#a1a1a6]">
      {prompt}{" "}
      <button id={id} type="button" onClick={onClick} className={cn("font-normal", authLinkClass)}>
        {actionLabel}
      </button>
    </p>
  );
}

/**
 * Monochrome appearance switch. The sun/moon swap is CSS-driven so the first
 * paint matches the server render — no mounted-state flicker.
 */
export function AuthThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label="Toggle appearance"
      title="Toggle appearance"
      className="flex size-11 items-center justify-center rounded-full text-[#6e6e73] transition-colors hover:bg-black/[0.04] hover:text-[#1d1d1f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40 dark:text-[#a1a1a6] dark:hover:bg-white/[0.06] dark:hover:text-[#f5f5f7]"
    >
      <Sun size={18} strokeWidth={1.5} aria-hidden className="dark:hidden" />
      <Moon size={18} strokeWidth={1.5} aria-hidden className="hidden dark:block" />
    </button>
  );
}
