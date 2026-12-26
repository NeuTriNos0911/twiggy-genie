"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import panelStyles from "@/app/chat/panels.module.css";
import { ChatDrawer } from "@/components/ChatDrawer";
import { RestaurantCarousel, type RestaurantCardData } from "@/components/RestaurantCarousel";
import { extractGroupInviteCode } from "@/lib/navigation";
import styles from "./group.module.css";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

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

type RestaurantOption = RestaurantCardData;

export default function GroupOrdersIndexPage() {
  const router = useRouter();
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [restaurants, setRestaurants] = useState<RestaurantOption[]>([]);
  const [cityFilter, setCityFilter] = useState<string>("Bengaluru");
  const [restaurantSearch, setRestaurantSearch] = useState("");
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("Team Dinner");
  const [restaurantId, setRestaurantId] = useState("");
  const [expiresInMinutes, setExpiresInMinutes] = useState(60);
  const [requireHostApproval, setRequireHostApproval] = useState(true);
  const [creating, setCreating] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const loadRestaurantsForCity = useCallback(async (selectedCity: string) => {
    setLoadingRestaurants(true);
    try {
      const targetCities = selectedCity === "ALL" ? [...CITIES] : [selectedCity];
      const responses = await Promise.all(
        targetCities.map((city) =>
          fetch(
            `/api/restaurants?city=${encodeURIComponent(city)}&openOnly=true&limit=50&sortBy=rating`,
          ),
        ),
      );
      const merged: RestaurantOption[] = [];
      const seenIds = new Set<string>();
      for (const res of responses) {
        if (!res.ok) continue;
        const json = (await res.json()) as { results?: RestaurantOption[] };
        for (const r of json.results ?? []) {
          if (!seenIds.has(r.id)) {
            seenIds.add(r.id);
            merged.push(r);
          }
        }
      }
      merged.sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
      setRestaurants(merged);
      setRestaurantId((prev) => (merged.some((r) => r.id === prev) ? prev : (merged[0]?.id ?? "")));
    } catch {
      setError("Unable to load open restaurants right now.");
    } finally {
      setLoadingRestaurants(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/groups"), fetch("/api/profile")])
      .then(async ([groupsRes, profileRes]) => {
        if (!active) return;
        if (groupsRes.status === 401 || profileRes.status === 401) {
          router.push("/login");
          return;
        }
        if (groupsRes.ok) {
          const gJson = (await groupsRes.json()) as { groups: GroupSummary[] };
          if (active) setGroups(gJson.groups);
        }
        let initialCity = "Bengaluru";
        if (profileRes.ok) {
          const pJson = (await profileRes.json()) as { user?: { city?: string } };
          if (pJson.user?.city && CITIES.includes(pJson.user.city as (typeof CITIES)[number])) {
            initialCity = pJson.user.city;
          }
        }
        if (active) {
          setCityFilter(initialCity);
          await loadRestaurantsForCity(initialCity);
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
  }, [loadRestaurantsForCity, router]);

  const filteredRestaurants = useMemo(() => {
    const q = restaurantSearch.trim().toLowerCase();
    if (!q) return restaurants;
    return restaurants.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q),
    );
  }, [restaurantSearch, restaurants]);

  async function handleCityChange(nextCity: string) {
    setCityFilter(nextCity);
    await loadRestaurantsForCity(nextCity);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const chosenId = filteredRestaurants.some((r) => r.id === restaurantId)
      ? restaurantId
      : (filteredRestaurants[0]?.id ?? restaurantId);
    if (!chosenId || creating) return;
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantId: chosenId,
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

  const selectedRestaurant =
    filteredRestaurants.find((restaurant) => restaurant.id === restaurantId) ??
    filteredRestaurants[0];

  return (
    <section className={panelStyles.page} aria-label="Group orders">
      <div className={styles.heading}>
        <div>
          <h1 className="font-display font-semibold">Group Orders</h1>
          <p className={styles.subtitle}>
            Good food is better together. Pick a place and invite your people.
          </p>
        </div>
        <form onSubmit={handleJoinSubmit} className={styles.join}>
          <input
            type="text"
            value={joinCode}
            onChange={(event) => setJoinCode(event.target.value)}
            placeholder="Have an invite link?"
            aria-label="Group invite code"
            spellCheck={false}
          />
          <button type="submit" disabled={!joinCode.trim()} className={styles.button}>
            Open
          </button>
        </form>
      </div>

      {!setupOpen && error && (
        <p role="alert" className={styles.notice} data-error="true">
          {error}
        </p>
      )}

      <div>
        <div className={styles.filters}>
          <select
            aria-label="Filter restaurants by city"
            value={cityFilter}
            onChange={(event) => void handleCityChange(event.target.value)}
          >
            <option value="ALL">All cities</option>
            {CITIES.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
          <input
            type="search"
            value={restaurantSearch}
            onChange={(event) => setRestaurantSearch(event.target.value)}
            placeholder="Search restaurants or cuisine"
            aria-label="Search open restaurants"
          />
        </div>
        {loadingRestaurants ? (
          <p className={styles.notice}>Finding open restaurants…</p>
        ) : filteredRestaurants.length === 0 ? (
          <p className={styles.notice}>No matching open restaurants. Try another city or search.</p>
        ) : (
          <RestaurantCarousel
            restaurants={filteredRestaurants}
            heading="Where are we eating?"
            selectedRestaurantId={selectedRestaurant?.id}
            onSelectRestaurant={(restaurant) => setRestaurantId(restaurant.id)}
          />
        )}
      </div>

      <div className={styles.selectedSummary}>
        <div>
          <strong>{selectedRestaurant?.name ?? "Choose a restaurant"}</strong>
          {selectedRestaurant && (
            <p className={styles.subtitle}>
              {selectedRestaurant.cuisine} · {selectedRestaurant.city}
            </p>
          )}
        </div>
        <button
          type="button"
          className={styles.primary}
          disabled={loadingRestaurants || !selectedRestaurant}
          onClick={() => setSetupOpen(true)}
        >
          Create Group Link
        </button>
      </div>

      <section aria-label="Your groups">
        <div className={styles.sectionHeading}>
          <h2>Your group orders</h2>
          {!loading && <span className={styles.subtitle}>{groups.length} groups</span>}
        </div>
        {loading ? (
          <p className={styles.notice}>Loading group orders…</p>
        ) : groups.length === 0 ? (
          <p className={styles.notice}>Your shared meals will appear here.</p>
        ) : (
          <ul
            className={`${panelStyles.groupHistory} ${styles.history}`}
            role="region"
            aria-label="Group order history"
            tabIndex={0}
          >
            {groups.map((group) => (
              <li key={group.id}>
                <Link href={`/group/${encodeURIComponent(group.inviteCode)}`}>
                  <div className="min-w-0">
                    <strong>{group.title}</strong>
                    <p>
                      {group.restaurantName} · {group.participantCount} members · {group.itemCount}{" "}
                      items
                    </p>
                  </div>
                  <div className={styles.historyAmount}>
                    <strong>₹{group.totalInr}</strong>
                    <small>{group.status.toLowerCase().replaceAll("_", " ")}</small>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {setupOpen && selectedRestaurant && (
        <ChatDrawer
          title="Start a group order"
          label="Start a group order"
          onClose={() => setSetupOpen(false)}
        >
          <form onSubmit={handleCreate} className={styles.form}>
            <div>
              <h3 className="text-xl font-semibold">{selectedRestaurant.name}</h3>
              <p className={styles.subtitle}>
                {selectedRestaurant.cuisine} · {selectedRestaurant.city}
              </p>
            </div>
            {error && (
              <p role="alert" className={styles.notice} data-error="true">
                {error}
              </p>
            )}
            <label>
              Group Title
              <input
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                maxLength={80}
              />
            </label>
            <label>
              Link Expiry (minutes)
              <input
                type="number"
                min={5}
                max={240}
                value={expiresInMinutes}
                onChange={(event) => setExpiresInMinutes(Number(event.target.value) || 60)}
              />
            </label>
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={requireHostApproval}
                onChange={(event) => setRequireHostApproval(event.target.checked)}
              />
              Require host approval
            </label>
            <button type="submit" disabled={creating} className={styles.primary}>
              {creating ? "Creating…" : "Create Group Link"}
            </button>
          </form>
        </ChatDrawer>
      )}
    </section>
  );
}
