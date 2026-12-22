"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";

export default function LoginPage() {
  const router = useRouter();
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
      router.push("/chat");
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  }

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

        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-6 shadow-xs"
        >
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

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
            >
              {error}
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

        <p className="text-center text-sm text-[#57534E]">
          New to Twiggy Genie?{" "}
          <Link href="/signup" className="font-semibold text-[#EA580C] underline">
            Create an account
          </Link>
        </p>
      </main>
    </div>
  );
}
