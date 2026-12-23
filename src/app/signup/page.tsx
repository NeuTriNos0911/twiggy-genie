"use client";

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
    <div className="flex min-h-full flex-col bg-[#FCF9F2]">
      <AppNav authenticated={false} />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-6 px-6 py-12">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold tracking-wide text-[#EA580C] uppercase">
            Get Started
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-[#1C1917]">
            Create your Twiggy account
          </h1>
          <p className="text-sm text-[#57534E]">
            Your diet, allergens, city, and budget are enforced deterministically across chat, REST,
            and /mcp.
          </p>
        </div>

        {isGroupInvite && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
            Create an account to join your invited group order.
          </div>
        )}

        <div className="flex flex-col gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-6 shadow-xs">
          <GoogleSignInButton nextPath={nextPath} />
          <div className="flex items-center gap-3 text-xs text-[#78716C]">
            <span className="h-px flex-1 bg-[#E6DCCB]" />
            <span>or register with email</span>
            <span className="h-px flex-1 bg-[#E6DCCB]" />
          </div>
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Name
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Asha Verma"
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Email
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="asha@example.com"
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
              Password (min 8 chars)
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                City
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Diet
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                >
                  {DIETS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
              Delivery Address
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Allergens (comma separated)
                <input
                  type="text"
                  value={allergensText}
                  onChange={(e) => setAllergensText(e.target.value)}
                  placeholder="peanut, dairy"
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Default Budget (INR)
                <input
                  type="number"
                  min={1}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                />
              </label>
            </div>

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
              {submitting ? "Creating account..." : "Create account"}
            </button>
          </form>
        </div>

        <p className="text-center text-sm text-[#57534E]">
          Already registered?{" "}
          <Link href={loginHref} className="font-semibold text-[#EA580C] underline">
            Sign in
          </Link>
        </p>
      </main>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FCF9F2]">
          <div className="h-16 border-b border-[#E6DCCB] bg-[#FFFDF9]" />
        </div>
      }
    >
      <SignupContent />
    </Suspense>
  );
}
