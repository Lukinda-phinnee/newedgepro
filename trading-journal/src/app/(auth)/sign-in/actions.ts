"use server";

import { auth } from "@/lib/auth/server";
import { mirrorAuthCookiesForLocalHttp } from "@/lib/auth/local-cookie-compat";
import { signInSchema, signUpSchema } from "@/lib/validations/auth";
import { sql } from "@/lib/db";

const TERMS_VERSION = "2026-12-11";
const PRIVACY_VERSION = "2026-12-11";

export async function signInWithEmail(input: { email: string; password: string }) {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "Please enter a valid email and password." };
  }

  try {
    const { error } = await auth.signIn.email({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (!error) await mirrorAuthCookiesForLocalHttp();
    return { error: error?.message ?? null };
  } catch (cause) {
    console.error("[auth] Email sign-in action failed", cause);
    return { error: "Unable to sign in right now. Please try again." };
  }

}

export async function signUpWithEmail(input: {
  name: string;
  email: string;
  password: string;
  acceptedLegalTerms: boolean;
}) {
  const parsed = signUpSchema.omit({ confirmPassword: true }).safeParse(input);
  if (!parsed.success) {
    return { error: "Please check your name, email, and password." };
  }

  let accountCreated = false;
  try {
    if (!parsed.data.acceptedLegalTerms) {
      return { error: "Please agree to the Terms of Service and acknowledge the Privacy Policy to create an account." };
    }

    const { data: signUpData, error } = await auth.signUp.email({
      name: parsed.data.name,
      email: parsed.data.email,
      password: parsed.data.password,
    });

    if (!error) {
      accountCreated = true;
      await sql`INSERT INTO legal_acceptances (user_id, terms_version, privacy_version)
        VALUES (${signUpData.user.id}, ${TERMS_VERSION}, ${PRIVACY_VERSION})
        ON CONFLICT (user_id, terms_version, privacy_version) DO NOTHING`;
      await mirrorAuthCookiesForLocalHttp();
    }
    return { error: error?.message ?? null };
  } catch (cause) {
    console.error("[auth] Email sign-up action failed", cause);
    if (accountCreated) {
      return { error: "Your account was created, but we couldn’t save the acceptance record. Please contact support before trying to sign up again." };
    }
    return { error: "Unable to create your account right now. Please try again." };
  }
}
