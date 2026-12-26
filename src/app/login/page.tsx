"use client";

import Image from "next/image";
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
    <div className="flex min-h-full flex-col bg-[var(--canvas)]">
      <AppNav authenticated={false} />
      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 px-6 py-10 lg:grid-cols-[0.95fr_1.05fr] lg:py-14">
        <div className="relative hidden min-h-[520px] flex-col justify-end overflow-hidden rounded-[2rem] border border-[var(--hairline)] bg-[var(--ink)] p-8 text-[var(--canvas)] shadow-md lg:flex">
          <Image
            src="/images/hero-spread.jpg"
            alt="Traditional Indian vegetarian thali served on a fresh banana leaf"
            fill
            priority
            sizes="42vw"
            className="object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#191614] via-[#191614]/55 to-transparent" />
          <div className="relative z-10 space-y-3">
            <h2 className="font-display text-3xl leading-tight font-semibold text-[var(--canvas)]">
              Food ordering that respects every dietary rule.
            </h2>
            <p className="text-sm leading-6 text-[#D8CFC3]">
              Sign in to keep your saved allergens, delivery address, live cart, and order history
              protected across every conversation.
            </p>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold tracking-wide text-[var(--accent)] uppercase">
              Welcome back
            </span>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
              Sign in to Genie
            </h1>
            <p className="text-sm text-[var(--ink-muted)]">
              Access your saved dietary guardrails, live cart, order tracking, and Genie chat.
            </p>
          </div>

          {isGroupInvite && (
            <div className="rounded-xl border border-amber-200 bg-[var(--warning-surface)] px-4 py-2.5 text-xs font-medium text-[var(--warning-ink)]">
              Sign in to open your invited group order.
            </div>
          )}

          <div className="flex flex-col gap-4 rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-6 shadow-sm">
            <GoogleSignInButton nextPath={nextPath} />

            <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)]">
              <span className="h-px flex-1 bg-[var(--hairline)]" />
              <span>or continue with email</span>
              <span className="h-px flex-1 bg-[var(--hairline)]" />
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                Email
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                Password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              {displayedError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[var(--error-border)] bg-[var(--error-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--error-ink)]"
                >
                  {displayedError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="bg-action rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--action-hover)] disabled:opacity-50"
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </form>
          </div>

          <p className="text-center text-sm text-[var(--ink-muted)]">
            New to Twiggy Genie?{" "}
            <Link href={signupHref} className="font-semibold text-[var(--accent)] underline">
              Create an account
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--canvas)]">
          <div className="h-16 border-b border-[var(--hairline)] bg-[var(--canvas)]" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
