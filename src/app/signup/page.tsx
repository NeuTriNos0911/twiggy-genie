"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { sanitizeNextPath } from "@/lib/navigation";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;

function SignupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get("next"));
  const loginHref = nextPath !== "/chat" ? `/login?next=${encodeURIComponent(nextPath)}` : "/login";
  const isGroupInvite = nextPath.startsWith("/group/");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("MG Road, Bengaluru");
  const [diet, setDiet] = useState<string>("veg");
  const [allergensText, setAllergensText] = useState("");
  const [budget, setBudget] = useState("500");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const allergens = allergensText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedBudget = budget.trim() ? Number.parseInt(budget.trim(), 10) : null;

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          city,
          address,
          diet,
          allergens,
          budget: Number.isFinite(parsedBudget) ? parsedBudget : null,
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to register account.");
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error while creating account.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-full flex-col bg-[var(--canvas)]">
      <AppNav authenticated={false} />
      <main className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 px-6 py-10 lg:grid-cols-[0.88fr_1.12fr] lg:py-12">
        <div className="relative hidden min-h-[600px] flex-col justify-end overflow-hidden rounded-[2rem] border border-[var(--hairline)] bg-[var(--ink)] p-8 text-[var(--canvas)] shadow-md lg:flex">
          <Image
            src="/images/hero-spread.jpg"
            alt="Traditional Indian vegetarian thali served on a fresh banana leaf"
            fill
            priority
            sizes="38vw"
            className="object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#191614] via-[#191614]/55 to-transparent" />
          <div className="relative z-10 space-y-3">
            <h2 className="font-display text-3xl leading-tight font-semibold text-[var(--canvas)]">
              Set your rules once. Genie handles the rest.
            </h2>
            <p className="text-sm leading-6 text-[#D8CFC3]">
              Your diet, allergen exclusions, city, and budget are enforced deterministically on
              every search, cart edit, and order preview.
            </p>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-lg flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold tracking-wide text-[var(--accent)] uppercase">
              Get Started
            </span>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-4xl">
              Create your Twiggy account
            </h1>
            <p className="text-sm text-[var(--ink-muted)]">
              Your diet, allergens, city, and budget are enforced deterministically across chat,
              REST, and /mcp.
            </p>
          </div>

          {isGroupInvite && (
            <div className="rounded-xl border border-amber-200 bg-[var(--warning-surface)] px-4 py-2.5 text-xs font-medium text-[var(--warning-ink)]">
              Create an account to join your invited group order.
            </div>
          )}

          <div className="flex flex-col gap-4 rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-6 shadow-sm">
            <GoogleSignInButton nextPath={nextPath} />
            <div className="flex items-center gap-3 text-xs text-[var(--ink-muted)]">
              <span className="h-px flex-1 bg-[var(--hairline)]" />
              <span>or register with email</span>
              <span className="h-px flex-1 bg-[var(--hairline)]" />
            </div>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  Name
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Asha Verma"
                    className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  Email
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="asha@example.com"
                    className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                Password (min 8 chars)
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  City
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  Diet
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {DIETS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                Delivery Address
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  Allergens (comma separated)
                  <input
                    type="text"
                    value={allergensText}
                    onChange={(e) => setAllergensText(e.target.value)}
                    placeholder="peanut, dairy"
                    className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
                  Default Budget (INR)
                  <input
                    type="number"
                    min={1}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-xl border border-[var(--error-border)] bg-[var(--error-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--error-ink)]"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="bg-action rounded-full px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--action-hover)] disabled:opacity-50"
              >
                {submitting ? "Creating account..." : "Create account"}
              </button>
            </form>
          </div>

          <p className="text-center text-sm text-[var(--ink-muted)]">
            Already registered?{" "}
            <Link href={loginHref} className="font-semibold text-[var(--accent)] underline">
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--canvas)]">
          <div className="h-16 border-b border-[var(--hairline)] bg-[var(--canvas)]" />
        </div>
      }
    >
      <SignupContent />
    </Suspense>
  );
}
