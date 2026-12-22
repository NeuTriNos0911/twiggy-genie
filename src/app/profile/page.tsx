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
    <div className="flex min-h-full flex-col bg-[#FCF9F2]">
      <AppNav authenticated />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div className="border-b border-[#E6DCCB] pb-4">
          <h1 className="text-2xl font-bold text-[#1C1917]">Profile &amp; Delivery Settings</h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Dietary restrictions, allergens, budget, and delivery location are strictly enforced
            across Genie, REST APIs, and /mcp.
          </p>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-8 text-sm text-[#78716C]">
            Loading profile...
          </div>
        ) : (
          <form
            onSubmit={handleSave}
            className="flex flex-col gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-6 shadow-xs"
          >
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
              Name
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                City
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Dietary Preference
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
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
                className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Latitude (optional)
                <input
                  type="text"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 font-mono text-xs font-normal focus:border-[#EA580C] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Longitude (optional)
                <input
                  type="text"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 font-mono text-xs font-normal focus:border-[#EA580C] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Allergens (comma separated)
                <input
                  type="text"
                  value={allergensText}
                  onChange={(e) => setAllergensText(e.target.value)}
                  placeholder="peanut, dairy"
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-[#292524]">
                Default Budget (INR)
                <input
                  type="number"
                  min={1}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
                />
              </label>
            </div>

            {message && (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#15803D]"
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
              className="self-start rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
