"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";
import { extractGroupInviteCode } from "@/lib/navigation";

interface GroupSummary {
  id: string;
  inviteCode: string;
  title: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  status: string;
  isHost: boolean;
  myApprovalStatus: string;
  participantCount: number;
  itemCount: number;
  totalInr: number;
  expiresAt: string;
  isExpired: boolean;
  placedOrderId: string | null;
}

interface RestaurantOption {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  isOpen: boolean;
}

export default function GroupOrdersIndexPage() {
  const router = useRouter();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("Team Dinner");
  const [restaurantId, setRestaurantId] = useState("");
  const [expiresInMinutes, setExpiresInMinutes] = useState(60);
  const [requireHostApproval, setRequireHostApproval] = useState(true);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/groups"),
      fetch("/api/restaurants?openOnly=true&limit=30&sortBy=rating"),
    ])
      .then(async ([groupsRes, restRes]) => {
        if (!active) return;
        if (groupsRes.status === 401 || restRes.status === 401) {
          router.push("/login");
          return;
        }
        if (groupsRes.ok) {
          const gJson = (await groupsRes.json()) as { groups: GroupSummary[] };
          if (active) setGroups(gJson.groups);
        }
        if (restRes.ok) {
          const rJson = (await restRes.json()) as { results: RestaurantOption[] };
          if (active) {
            setRestaurants(rJson.results);
            if (rJson.results[0]) {
              setRestaurantId((prev) => prev || rJson.results[0]!.id);
            }
          }
        }
      })
      .catch(() => {
        if (active) setError("Unable to load group orders right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurantId || creating) return;
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantId,
          title: title.trim() || "Group Order",
          expiresInMinutes,
          requireHostApproval,
        }),
      });
      const json = (await res.json()) as {
        group?: { inviteCode: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.group) {
        setError(json.error?.message ?? "Could not create group order.");
        return;
      }
      router.push(`/group/${encodeURIComponent(json.group.inviteCode)}`);
    } catch {
      setError("Network error while creating group order.");
    } finally {
      setCreating(false);
    }
  }

  function handleJoinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const extracted = extractGroupInviteCode(joinCode);
    if (!extracted) return;
    router.push(`/group/${encodeURIComponent(extracted)}`);
  }

  return (
    <div className="flex min-h-full flex-col bg-[#FCF9F2]">
      <AppNav authenticated />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-[#1C1917]">Group Orders</h1>
          <p className="text-sm text-[#57534E]">
            Share a secure expiring link so friends can add dishes under their own dietary and
            allergen guardrails. Only the host can confirm and place the order.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
          <form
            onSubmit={handleCreate}
            className="flex flex-col gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-5 shadow-xs"
          >
            <h2 className="text-base font-bold text-[#1C1917]">Start a Group Order</h2>
            <label className="flex flex-col gap-1 text-xs font-semibold text-[#44403C]">
              Group Title
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={80}
                className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-sm font-normal focus:border-[#EA580C] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-[#44403C]">
              Open Restaurant
              <select
                value={restaurantId}
                onChange={(e) => setRestaurantId(e.target.value)}
                required
                className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-sm font-normal"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.city} ({r.cuisine})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-[#44403C]">
                Link Expiry (minutes)
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={expiresInMinutes}
                  onChange={(e) => setExpiresInMinutes(Number(e.target.value) || 60)}
                  className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-sm font-normal"
                />
              </label>

              <label className="mt-5 flex items-center gap-2 text-xs font-medium text-[#292524]">
                <input
                  type="checkbox"
                  checked={requireHostApproval}
                  onChange={(e) => setRequireHostApproval(e.target.checked)}
                  className="h-4 w-4 accent-[#EA580C]"
                />
                Require host approval
              </label>
            </div>

            <button
              type="submit"
              disabled={creating || !restaurantId}
              className="rounded-xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
            >
              {creating ? "Creating..." : "Create Group Link"}
            </button>
          </form>

          <div className="flex flex-col gap-4 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-5 shadow-xs">
            <h2 className="text-base font-bold text-[#1C1917]">Join with Invite Code</h2>
            <form onSubmit={handleJoinSubmit} className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Paste invite link or code..."
                aria-label="Group invite code"
                className="min-w-0 flex-1 rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!joinCode.trim()}
                className="rounded-xl border border-[#D6CBB8] bg-white px-4 py-2 text-sm font-semibold text-[#1C1917] hover:bg-[#F5EFE3] disabled:opacity-50"
              >
                Open
              </button>
            </form>

            <div className="border-t border-[#E6DCCB] pt-4">
              <h3 className="mb-2 text-xs font-bold tracking-wide text-[#57534E] uppercase">
                Your Group Orders
              </h3>
              {loading ? (
                <p className="text-xs text-[#78716C]">Loading group orders...</p>
              ) : groups.length === 0 ? (
                <p className="text-xs text-[#78716C]">You have not joined any group orders yet.</p>
              ) : (
                <ul className="space-y-2">
                  {groups.map((g) => (
                    <li key={g.id}>
                      <Link
                        href={`/group/${encodeURIComponent(g.inviteCode)}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#E6DCCB] bg-white px-3 py-2.5 text-xs hover:bg-[#F5EFE3]"
                      >
                        <div>
                          <div className="font-semibold text-[#1C1917]">
                            {g.title}{" "}
                            <span className="font-mono text-[10px] text-[#78716C]">
                              {g.isHost ? "(Host)" : `(${g.myApprovalStatus})`}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#57534E]">
                            {g.restaurantName} · {g.participantCount} members · {g.itemCount} items
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-bold text-[#1C1917]">₹{g.totalInr}</div>
                          <div className="font-mono text-[10px] text-[#15803D]">{g.status}</div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
