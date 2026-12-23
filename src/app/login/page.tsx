"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { sanitizeNextPath } from "@/lib/navigation";

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  google_sso_not_configured:
    "Google Sign-In is not configured yet on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in environment variables, or sign in with email and password below.",
  google_oauth_cancelled: "Google sign-in was cancelled. Please try again or use email login.",
  google_oauth_state_mismatch:
    "Google sign-in session expired or failed security verification. Please try again.",
  google_oauth_failed: "Unable to verify your Google account. Please try again or use email login.",
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const signupHref =
    nextPath !== "/chat" ? `/signup?next=${encodeURIComponent(nextPath)}` : "/signup";
  const isGroupInvite = nextPath.startsWith("/group/");
  const oauthErrorCode = searchParams.get("error");
  const oauthErrorMessage = oauthErrorCode
    ? (OAUTH_ERROR_MESSAGES[oauthErrorCode] ?? "Authentication failed. Please try again.")
    : null;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Invalid email or password.");
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  }

  const displayedError = error ?? oauthErrorMessage;

  return (
    <div className="flex min-h-full flex-col bg-[#FCF9F2]">
      <AppNav authenticated={false} />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-6 py-14">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
            Welcome back
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-[#1C1917]">Sign in to Genie</h1>
          <p className="text-sm text-[#57534E]">
            Access your saved dietary guardrails, live cart, order tracking, and Genie chat.
          </p>
        </div>

        {isGroupInvite && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
            Sign in to open your invited group order.
          </div>
        )}

        <div className="flex flex-col gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-6 shadow-xs">
          <GoogleSignInButton nextPath={nextPath} />

          <div className="flex items-center gap-3 text-xs text-[#78716C]">
            <span className="h-px flex-1 bg-[#E6DCCB]" />
            <span>or continue with email</span>
            <span className="h-px flex-1 bg-[#E6DCCB]" />
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
              Email
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2.5 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2.5 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            {displayedError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                {displayedError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
            >
              {submitting ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </div>

        <p className="text-center text-sm text-[#57534E]">
          New to Twiggy Genie?{" "}
          <Link href={signupHref} className="font-semibold text-[#EA580C] underline">
            Create an account
          </Link>
        </p>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FCF9F2]">
          <div className="h-16 border-b border-[#E6DCCB] bg-[#FFFDF9]" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
