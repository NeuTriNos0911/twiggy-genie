"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import panelStyles from "@/app/chat/panels.module.css";
import { useWorkspaceRefresh } from "@/app/chat/WorkspaceContext";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;

interface ProfilePayload {
  user: {
    id: string;
    name: string;
    email: string | null;
    city: string;
    diet: string;
    allergens: string[];
    budget: number | null;
    address: { addressLine: string; lat: number; lng: number } | null;
  };
}

export default function ProfilePage() {
  const refreshWorkspace = useWorkspaceRefresh();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergensText, setAllergensText] = useState("");
  const [budget, setBudget] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/profile")
      .then(async (res) => {
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        const data = (await res.json()) as ProfilePayload;
        if (!active || !data.user) return;
        setName(data.user.name);
        setCity(data.user.city);
        setAddress(data.user.address?.addressLine ?? "");
        setDiet(data.user.diet);
        setAllergensText(data.user.allergens.join(", "));
        setBudget(data.user.budget !== null ? String(data.user.budget) : "");
      })
      .catch(() => {
        if (active) setError("Could not load profile.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    setSaving(true);

    const allergens = allergensText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedBudget = budget.trim() ? Number.parseInt(budget.trim(), 10) : null;

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          city,
          address,
          diet,
          allergens,
          budget: Number.isFinite(parsedBudget) ? parsedBudget : null,
        }),
      });
      const data = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(data.error?.message ?? "Failed to update profile.");
        return;
      }
      setMessage("Profile saved.");
      await refreshWorkspace();
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={`${panelStyles.page} ${panelStyles.narrow}`} aria-label="Profile settings">
      <div className="border-b border-[var(--hairline)] pb-4">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)]">
          Profile &amp; Delivery Settings
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Your delivery address and food preferences.
        </p>
      </div>

      {loading ? (
        <div className="rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
          Loading profile...
        </div>
      ) : (
        <form
          onSubmit={handleSave}
          className="flex flex-col gap-4 rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-6 shadow-xs sm:p-8"
        >
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
            Name
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal focus:border-[var(--accent)] focus:outline-none"
            />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
              City
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal focus:border-[var(--accent)] focus:outline-none"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
              Dietary Preference
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value)}
                className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal focus:border-[var(--accent)] focus:outline-none"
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
              className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal focus:border-[var(--accent)] focus:outline-none"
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
                className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[var(--ink)]">
              Default Budget (INR)
              <input
                type="number"
                min={1}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="rounded-xl border border-[var(--control-border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-normal focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
          </div>

          {message && (
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-[var(--success)]"
            >
              {message}
            </p>
          )}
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
            disabled={saving}
            className="bg-action self-start rounded-full px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--action-hover)] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>
      )}
    </section>
  );
}
