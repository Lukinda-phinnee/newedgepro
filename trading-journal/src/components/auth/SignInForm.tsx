"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { signInWithEmail } from "@/app/(auth)/sign-in/actions";
import { signInSchema, type SignInInput } from "@/lib/validations/auth";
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

export default function SignInForm({ onSwitch }: Props) {
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
  });

  const onSubmit = async (data: SignInInput) => {
    setServerError(null);
    try {
      const { error } = await signInWithEmail({
        email: data.email,
        password: data.password,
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
          Sign in
        </h1>
        <p className={cn("mt-2", authBodyClass)}>Welcome back to EdgePro.</p>
      </header>

      <form id="sign-in-form" onSubmit={handleSubmit(onSubmit)} noValidate className="mt-7 space-y-4">
        <AuthAlert message={serverError} />

        <div>
          <Label htmlFor="signin-email" className={authLabelClass}>
            Email
          </Label>
          <Input
            id="signin-email"
            type="email"
            placeholder="name@example.com"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "signin-email-error" : undefined}
            {...register("email")}
            className={cn(authFieldClass, "mt-1.5")}
          />
          <AuthFieldError id="signin-email-error" message={errors.email?.message} />
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-3">
            <Label htmlFor="signin-password" className={authLabelClass}>
              Password
            </Label>
            <button
              type="button"
              id="signin-forgot-password"
              className={cn("text-[13px] leading-none tracking-[-0.005em]", authLinkClass)}
            >
              Forgot password?
            </button>
          </div>
          <div className="relative mt-1.5">
            <Input
              id="signin-password"
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              autoComplete="current-password"
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? "signin-password-error" : undefined}
              {...register("password")}
              className={cn(authFieldClass, "pr-11")}
            />
            <AuthPasswordToggle
              visible={showPassword}
              onToggle={() => setShowPassword((value) => !value)}
            />
          </div>
          <AuthFieldError id="signin-password-error" message={errors.password?.message} />
        </div>

        <Button
          id="signin-submit"
          type="submit"
          disabled={isSubmitting || isSuccess}
          className={cn(authPrimaryButtonClass, "mt-1")}
        >
          {isSuccess ? (
            "Signed in"
          ) : isSubmitting ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Signing in…
            </>
          ) : (
            "Sign in"
          )}
        </Button>

        <AuthSwitch
          id="signin-goto-signup"
          prompt="Don’t have an EdgePro account?"
          actionLabel="Create one"
          onClick={onSwitch}
        />
      </form>
    </div>
  );
}
