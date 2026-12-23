"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";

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
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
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
        setLat(data.user.address ? String(data.user.address.lat) : "");
        setLng(data.user.address ? String(data.user.address.lng) : "");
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
    const parsedLat = lat.trim() ? Number.parseFloat(lat.trim()) : undefined;
    const parsedLng = lng.trim() ? Number.parseFloat(lng.trim()) : undefined;

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          city,
          address,
          ...(parsedLat !== undefined && parsedLng !== undefined
            ? { lat: parsedLat, lng: parsedLng }
            : {}),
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
      setMessage("Profile saved. Any stale pending order confirmation was reset safely.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-full flex-col bg-[#FAF6EE]">
      <AppNav authenticated />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div className="border-b border-[#E7DEC9] pb-4">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#191614]">
            Profile &amp; Delivery Settings
          </h1>
          <p className="mt-1 text-sm text-[#5A534C]">
            Dietary restrictions, allergens, budget, and delivery location are strictly enforced
            across Genie, REST APIs, and /mcp.
          </p>
        </div>

        {loading ? (
          <div className="rounded-3xl border border-[#E7DEC9] bg-white p-8 text-sm text-[#5A534C]">
            Loading profile...
          </div>
        ) : (
          <form
            onSubmit={handleSave}
            className="flex flex-col gap-4 rounded-3xl border border-[#E7DEC9] bg-white p-6 shadow-xs sm:p-8"
          >
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
              Name
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#E8520E] focus:outline-none"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                City
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#E8520E] focus:outline-none"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Dietary Preference
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#E8520E] focus:outline-none"
                >
                  {DIETS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
              Delivery Address
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#E8520E] focus:outline-none"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Latitude (optional)
                <input
                  type="text"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 font-mono text-xs font-normal focus:border-[#E8520E] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Longitude (optional)
                <input
                  type="text"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 font-mono text-xs font-normal focus:border-[#E8520E] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Allergens (comma separated)
                <input
                  type="text"
                  value={allergensText}
                  onChange={(e) => setAllergensText(e.target.value)}
                  placeholder="peanut, dairy"
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#E8520E] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#191614]">
                Default Budget (INR)
                <input
                  type="number"
                  min={1}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="rounded-xl border border-[#D8CCB5] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#E8520E] focus:outline-none"
                />
              </label>
            </div>

            {message && (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-[#157347]"
              >
                {message}
              </p>
            )}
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
              disabled={saving}
              className="self-start rounded-full bg-[#E8520E] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C74108] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
