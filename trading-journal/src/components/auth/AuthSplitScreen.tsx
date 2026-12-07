"use client";

import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import SignInForm from "@/components/auth/SignInForm";
import SignUpForm from "@/components/auth/SignUpForm";
import AuthBranding from "@/components/auth/AuthBranding";
import { AuthThemeToggle } from "@/components/auth/auth-ui";
import { BrandMark } from "@/components/brand-mark";
import authBackdrop from "@/assets/auth-quantum.jpg";

type AuthMode = "sign-in" | "sign-up";

export default function AuthSplitScreen({ year }: { year: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const mode: AuthMode = pathname === "/sign-up" ? "sign-up" : "sign-in";

  const switchTo = (target: AuthMode) => {
    router.push(target === "sign-up" ? "/sign-up" : "/sign-in");
  };

  return (
    <div className="font-apple min-h-svh bg-white text-[#1d1d1f] dark:bg-black dark:text-[#f5f5f7]">
      <div className="grid min-h-svh lg:grid-cols-2">
        {/* ── Editorial panel (large screens only) ── */}
        <aside className="relative hidden overflow-hidden border-r border-white/10 bg-[#05060a] lg:flex lg:flex-col">
          <Image
            src={authBackdrop}
            alt=""
            fill
            priority
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover"
          />
          {/* Scrims keep the type legible over the bright parts of the image. */}
          <div aria-hidden className="absolute inset-0 bg-black/35" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/45" />
          <div className="relative z-10 flex h-full flex-col px-12 pb-12 xl:px-16 xl:pb-16">
            <AuthBranding mode={mode} />
          </div>
        </aside>

        {/* ── Form panel ── */}
        <main className="flex min-h-svh flex-col">
          <header className="flex h-16 shrink-0 items-center justify-between px-6 sm:px-10 lg:justify-end">
            <div className="flex items-center gap-2 lg:hidden">
              <BrandMark className="size-7 shrink-0 object-contain" priority />
              <span className="text-[15px] font-semibold tracking-[-0.01em]">EdgePro</span>
            </div>
            <AuthThemeToggle />
          </header>

          <div className="flex flex-1 items-center justify-center px-6 py-6 sm:px-10">
            <div className="auth-form-enter w-full max-w-[420px] xl:max-w-[460px]">
              {mode === "sign-in" ? (
                <SignInForm onSwitch={() => switchTo("sign-up")} />
              ) : (
                <SignUpForm onSwitch={() => switchTo("sign-in")} />
              )}
            </div>
          </div>

          <footer className="shrink-0 px-6 pb-8 text-center text-[12px] leading-[1.4] tracking-[0.005em] text-[#6e6e73] dark:text-[#8e8e93]">
            © {year} EdgePro. All rights reserved.
          </footer>
        </main>
      </div>
    </div>
  );
}
