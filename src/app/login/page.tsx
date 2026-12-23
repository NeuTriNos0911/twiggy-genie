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
    <div className="flex min-h-full flex-col bg-[#FAF6EE]">
      <AppNav authenticated={false} />
      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 px-6 py-10 lg:grid-cols-[0.95fr_1.05fr] lg:py-14">
        <div className="relative hidden min-h-[520px] flex-col justify-end overflow-hidden rounded-[2rem] border border-[#E7DEC9] bg-[#191614] p-8 text-[#FAF6EE] shadow-md lg:flex">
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
            <h2 className="font-display text-3xl leading-tight font-semibold text-[#FAF6EE]">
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
            <span className="text-xs font-semibold tracking-wide text-[#E8520E] uppercase">
              Welcome back
            </span>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#191614] sm:text-4xl">
              Sign in to Genie
            </h1>
            <p className="text-sm text-[#5A534C]">
              Access your saved dietary guardrails, live cart, order tracking, and Genie chat.
            </p>
          </div>

          {isGroupInvite && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
              Sign in to open your invited group order.
            </div>
          )}

          <div className="flex flex-col gap-4 rounded-3xl border border-[#E7DEC9] bg-white p-6 shadow-sm">
            <GoogleSignInButton nextPath={nextPath} />

            <div className="flex items-center gap-3 text-xs text-[#5A534C]">
              <span className="h-px flex-1 bg-[#E7DEC9]" />
              <span>or continue with email</span>
              <span className="h-px flex-1 bg-[#E7DEC9]" />
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Email
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2.5 text-sm font-normal text-[#191614] focus:border-[#E8520E] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2.5 text-sm font-normal text-[#191614] focus:border-[#E8520E] focus:outline-none"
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
                className="rounded-full bg-[#E8520E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C74108] disabled:opacity-50"
              >
                {submitting ? "Signing in..." : "Sign in"}
              </button>
            </form>
          </div>

          <p className="text-center text-sm text-[#5A534C]">
            New to Twiggy Genie?{" "}
            <Link href={signupHref} className="font-semibold text-[#E8520E] underline">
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
        <div className="min-h-screen bg-[#FAF6EE]">
          <div className="h-16 border-b border-[#E7DEC9] bg-[#FAF6EE]" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
