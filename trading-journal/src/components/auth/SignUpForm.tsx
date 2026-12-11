"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Circle, Loader2 } from "lucide-react";
import { signUpWithEmail } from "@/app/(auth)/sign-in/actions";
import { signUpSchema, type SignUpInput } from "@/lib/validations/auth";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AuthAlert,
  AuthFieldError,
  AuthPasswordToggle,
  AuthSwitch,
  authBodyClass,
  authFieldClass,
  authLabelClass,
  authLinkClass,
  authPrimaryButtonClass,
} from "@/components/auth/auth-ui";

interface Props {
  onSwitch: () => void;
}

const passwordRules = [
  { label: "8 characters minimum", test: (password: string) => password.length >= 8 },
  { label: "Uppercase letter", test: (password: string) => /[A-Z]/.test(password) },
  { label: "Lowercase letter", test: (password: string) => /[a-z]/.test(password) },
  { label: "Number", test: (password: string) => /\d/.test(password) },
];

function PasswordRequirements({ password }: { password: string }) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2" aria-label="Password requirements">
      {passwordRules.map((rule) => {
        const met = rule.test(password);
        return (
          <li key={rule.label} className="flex items-center gap-1.5 text-[12px] leading-[1.4] tracking-[0.005em]">
            {met ? (
              <Check
                size={12}
                strokeWidth={2.5}
                className="shrink-0 text-[#1d1d1f] dark:text-[#f5f5f7]"
                aria-hidden
              />
            ) : (
              <Circle
                size={12}
                strokeWidth={1.5}
                className="shrink-0 text-[#c7c7cc] dark:text-[#48484a]"
                aria-hidden
              />
            )}
            <span className={met ? "text-[#1d1d1f] dark:text-[#f5f5f7]" : "text-[#86868b] dark:text-[#8e8e93]"}>
              {rule.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export default function SignUpForm({ onSwitch }: Props) {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
  });

  const passwordValue = watch("password", "");

  const onSubmit = async (data: SignUpInput) => {
    setServerError(null);
    try {
      const { error } = await signUpWithEmail({
        email: data.email,
        password: data.password,
        name: data.name,
        acceptedLegalTerms: data.acceptedLegalTerms,
      });
      if (error) {
        setServerError(error);
        return;
      }
      setIsSuccess(true);
      await new Promise((resolve) => window.setTimeout(resolve, 650));
      window.location.assign("/dashboard");
    } catch {
      setServerError("Something went wrong. Please try again.");
    }
  };

  return (
    <div>
      <header>
        <h1 className="text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-[#1d1d1f] dark:text-[#f5f5f7]">
          Create account
        </h1>
        <p className={cn("mt-2", authBodyClass)}>Start your trading journal today.</p>
      </header>

      <form id="sign-up-form" onSubmit={handleSubmit(onSubmit)} noValidate className="mt-7 space-y-3.5">
        <AuthAlert message={serverError} />

        <div>
          <Label htmlFor="signup-name" className={authLabelClass}>
            Full name
          </Label>
          <Input
            id="signup-name"
            type="text"
            placeholder="First and last name"
            autoComplete="name"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "signup-name-error" : undefined}
            {...register("name")}
            className={cn(authFieldClass, "mt-1.5")}
          />
          <AuthFieldError id="signup-name-error" message={errors.name?.message} />
        </div>

        <div>
          <Label htmlFor="signup-email" className={authLabelClass}>
            Email
          </Label>
          <Input
            id="signup-email"
            type="email"
            placeholder="name@example.com"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "signup-email-error" : undefined}
            {...register("email")}
            className={cn(authFieldClass, "mt-1.5")}
          />
          <AuthFieldError id="signup-email-error" message={errors.email?.message} />
        </div>

        <div>
          <Label htmlFor="signup-password" className={authLabelClass}>
            Password
          </Label>
          <div className="relative mt-1.5">
            <Input
              id="signup-password"
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              autoComplete="new-password"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? "signup-password-error" : undefined}
              {...register("password")}
              className={cn(authFieldClass, "pr-12")}
            />
            <AuthPasswordToggle
              visible={showPassword}
              onToggle={() => setShowPassword((value) => !value)}
            />
          </div>
          <AuthFieldError id="signup-password-error" message={errors.password?.message} />
          <PasswordRequirements password={passwordValue} />
        </div>

        <div>
          <Label htmlFor="signup-confirm-password" className={authLabelClass}>
            Confirm password
          </Label>
          <div className="relative mt-1.5">
            <Input
              id="signup-confirm-password"
              type={showConfirm ? "text" : "password"}
              placeholder="Password"
              autoComplete="new-password"
              aria-invalid={errors.confirmPassword ? true : undefined}
              aria-describedby={errors.confirmPassword ? "signup-confirm-password-error" : undefined}
              {...register("confirmPassword")}
              className={cn(authFieldClass, "pr-12")}
            />
            <AuthPasswordToggle
              visible={showConfirm}
              onToggle={() => setShowConfirm((value) => !value)}
            />
          </div>
          <AuthFieldError id="signup-confirm-password-error" message={errors.confirmPassword?.message} />
        </div>

        <div className="pt-1">
          <div className="flex items-start gap-2.5">
            <input
              id="signup-legal-acceptance"
              type="checkbox"
              aria-invalid={errors.acceptedLegalTerms ? true : undefined}
              aria-describedby={errors.acceptedLegalTerms ? "signup-legal-acceptance-error" : undefined}
              {...register("acceptedLegalTerms")}
              className="mt-0.5 size-4 shrink-0 accent-[#0071e3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]/40"
            />
            <label htmlFor="signup-legal-acceptance" className="text-[12px] leading-[1.5] tracking-[0.005em] text-[#6e6e73] dark:text-[#a1a1a6]">
              I agree to the{" "}
              <Link href="/legal/terms-of-service" className={authLinkClass}>Terms of Service</Link>
              {" "}and{" "}
              <Link href="/legal/privacy-policy" className={authLinkClass}>Privacy Policy</Link>.
            </label>
          </div>
          <AuthFieldError id="signup-legal-acceptance-error" message={errors.acceptedLegalTerms?.message} />
        </div>

        <Button
          id="signup-submit"
          type="submit"
          disabled={isSubmitting || isSuccess}
          className={cn(authPrimaryButtonClass, "mt-1")}
        >
          {isSuccess ? (
            "Account created"
          ) : isSubmitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Creating account…
            </>
          ) : (
            "Create account"
          )}
        </Button>

        <AuthSwitch
          id="signup-goto-signin"
          prompt="Already have an EdgePro account?"
          actionLabel="Sign in"
          onClick={onSwitch}
        />

      </form>
    </div>
  );
}
