import { Lock } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";

type AuthMode = "sign-in" | "sign-up";

interface Props {
  mode: AuthMode;
}

/**
 * The editorial half of the split screen.
 *
 * One statement, one supporting line, one footnote — Apple's deference
 * principle: the brand panel orients the person without competing with the
 * form for attention.
 */
export default function AuthBranding({ mode }: Props) {
  const isSignIn = mode === "sign-in";

  return (
    <div className="flex h-full w-full flex-col justify-between">
      <div className="flex h-16 items-center gap-2.5">
        <BrandMark className="size-8 shrink-0 object-contain" priority />
        <span className="text-[17px] font-semibold tracking-[-0.01em] text-white">EdgePro</span>
      </div>

      <div className="max-w-[420px] py-16">
        <h1 className="text-[clamp(2.5rem,3.6vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.02em] text-white">
          {isSignIn ? "Every trade, remembered." : "Trade with clarity."}
        </h1>
        <p className="mt-6 max-w-[34ch] text-pretty text-[17px] leading-[1.47] tracking-[-0.01em] text-white/70">
          {isSignIn
            ? "Your journal, your rules, and every lesson from the last session — right where you left them."
            : "A quiet place to log trades, review your process, and keep your edge sharp."}
        </p>
      </div>

      <p className="flex items-center gap-2 text-[12px] leading-[1.4] tracking-[0.005em] text-white/60">
        <Lock size={12} strokeWidth={1.5} aria-hidden />
        Private by design. Your journal is yours alone.
      </p>
    </div>
  );
}
