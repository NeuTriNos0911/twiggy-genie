"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ChatDrawer } from "@/components/ChatDrawer";
import {
  RestaurantCarousel,
  type DishResult,
  type RestaurantSearchRow,
} from "@/components/RestaurantCarousel";
import { useWorkspaceRefresh } from "@/app/chat/WorkspaceContext";
import panelStyles from "@/app/chat/panels.module.css";
import { getMealTimeContext, type MealTimeContext } from "@/lib/meal-time";

const CITIES = ["", "Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
const CUISINES = [
  "",
  "South Indian",
  "North Indian",
  "Chinese",
  "Biryani",
  "Desserts",
  "Healthy",
  "Street Food",
  "Seafood",
] as const;

export default function DiscoverPage() {
  const router = useRouter();
  const refreshWorkspace = useWorkspaceRefresh();
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxSpice, setMaxSpice] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const [sortBy, setSortBy] = useState("rating");
  const [searchRevision, setSearchRevision] = useState(0);

  const [restaurants, setRestaurants] = useState<RestaurantSearchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedMenu, setSelectedMenu] = useState<{
    restaurant: RestaurantSearchRow;
    dishes: DishResult[];
  } | null>(null);
  const [conflictDishId, setConflictDishId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [mealContext, setMealContext] = useState<MealTimeContext | null>(null);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      setMealContext(getMealTimeContext(new Date(), tz));
      const urlParams = new URLSearchParams(window.location.search);
      const initialCity = urlParams.get("city");
      const initialCuisine = urlParams.get("cuisine");
      if (initialCity && (CITIES as readonly string[]).includes(initialCity)) {
        setCity(initialCity);
      }
      if (initialCuisine && (CUISINES as readonly string[]).includes(initialCuisine)) {
        setCuisine(initialCuisine);
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (query.trim()) params.set("query", query.trim());
    if (city) params.set("city", city);
    if (cuisine) params.set("cuisine", cuisine);
    if (maxPrice.trim()) params.set("maxPrice", maxPrice.trim());
    if (maxSpice.trim()) params.set("maxSpiceLevel", maxSpice.trim());
    params.set("openOnly", String(openOnly));
    params.set("sortBy", sortBy);
    // Each supplied city has 20 restaurants; the existing API allows up to 50.
    params.set("limit", "50");

    const timer = window.setTimeout(async () => {
      setLoading(true);
      setSearchError(null);
      try {
        const res = await fetch(`/api/restaurants?${params}`, { signal: controller.signal });
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        const data = (await res.json()) as {
          city: string;
          results: RestaurantSearchRow[];
          error?: { message?: string };
        };
        if (!res.ok) throw new Error(data.error?.message ?? "Could not load restaurants.");
        if (controller.signal.aborted) return;
        setRestaurants(data.results);
      } catch (error) {
        if (!controller.signal.aborted)
          setSearchError(error instanceof Error ? error.message : "Could not load restaurants.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, city, cuisine, maxPrice, maxSpice, openOnly, sortBy, router, searchRevision]);

  function handleFilterSubmit(e: FormEvent) {
    e.preventDefault();
    setSearchRevision((value) => value + 1);
  }

  async function openMenu(rest: RestaurantSearchRow) {
    setFeedback(null);
    const res = await fetch(`/api/restaurants/${encodeURIComponent(rest.id)}/menu`);
    if (!res.ok) {
      setFeedback({ type: "err", text: "Could not load menu for this restaurant." });
      return;
    }
    const json = (await res.json()) as { dishes: DishResult[] };
    setSelectedMenu({ restaurant: rest, dishes: json.dishes });
  }

  async function addDishToCart(dishId: string, replaceCart = false) {
    setFeedback(null);
    setConflictDishId(null);
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId, quantity: 1, replaceCart }),
    });
    const json = (await res.json()) as {
      error?: { code?: string; message?: string };
    };
    if (!res.ok) {
      if (json.error?.code === "RESTAURANT_CONFLICT") {
        setConflictDishId(dishId);
      }
      setFeedback({ type: "err", text: json.error?.message ?? "Could not add item to cart." });
      return;
    }
    await refreshWorkspace();
    setFeedback({ type: "ok", text: "Added to your cart." });
  }

  const feedbackPanel = feedback ? (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
        feedback.type === "ok"
          ? "border-emerald-200 bg-[#ECFDF5] text-[#15803D]"
          : "border-red-200 bg-red-50 text-red-800"
      }`}
    >
      <span>{feedback.text}</span>
      {conflictDishId && (
        <button
          type="button"
          onClick={() => addDishToCart(conflictDishId, true)}
          className="rounded-lg bg-[#EA580C] px-3 py-1 text-xs font-semibold text-white"
        >
          Replace cart &amp; add
        </button>
      )}
    </div>
  ) : null;

  return (
    <section className={panelStyles.page} aria-label="Discover meals">
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[#191614]">
          Discover Restaurants &amp; Menus
        </h1>
        <p className="text-sm text-[#5A534C]">
          Filtered automatically by your stored dietary preferences and allergen guardrails.
        </p>
      </div>

      {mealContext && (
        <div
          data-testid="discover-meal-time-strip"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E7DEC9] bg-[#F4EDE0]/70 px-4 py-2.5 text-xs"
        >
          <span className="font-semibold text-[#C74108]">Good for {mealContext.label}:</span>
          {mealContext.recommendedCuisines
            .filter((c) => (CUISINES as readonly string[]).includes(c))
            .map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCuisine(c);
                }}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  cuisine === c
                    ? "bg-[#E8520E] text-white"
                    : "border border-[#D8CCB5] bg-white text-[#191614] hover:bg-[#FAF6EE]"
                }`}
              >
                {c}
              </button>
            ))}
        </div>
      )}

      <form
        onSubmit={handleFilterSubmit}
        className="grid gap-3 rounded-2xl border border-[#E7DEC9] bg-white p-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search dish or restaurant..."
          aria-label="Search dish or restaurant"
          className="rounded-xl border border-[#D8CCB5] bg-white px-3 py-2 text-sm focus:border-[#E8520E] focus:outline-none sm:col-span-2"
        />
        <select
          aria-label="City filter"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded-xl border border-[#D8CCB5] bg-white px-3 py-2 text-sm"
        >
          <option value="">Default profile city</option>
          {CITIES.filter(Boolean).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          aria-label="Cuisine filter"
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="rounded-xl border border-[#D8CCB5] bg-white px-3 py-2 text-sm"
        >
          <option value="">All cuisines</option>
          {CUISINES.filter(Boolean).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <input
          type="number"
          min={1}
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max price (₹)"
          aria-label="Maximum price INR"
          className="rounded-xl border border-[#D8CCB5] bg-white px-3 py-2 text-sm"
        />
        <select
          aria-label="Maximum spice level"
          value={maxSpice}
          onChange={(e) => setMaxSpice(e.target.value)}
          className="rounded-xl border border-[#D8CCB5] bg-white px-3 py-2 text-sm"
        >
          <option value="">Any spice (0–5)</option>
          {[0, 1, 2, 3, 4, 5].map((s) => (
            <option key={s} value={s}>
              Max spice {s}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort by"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="rounded-xl border border-[#D8CCB5] bg-white px-3 py-2 text-sm"
        >
          <option value="rating">Sort: Rating</option>
          <option value="eta">Sort: Fastest ETA</option>
          <option value="price">Sort: Lowest Price</option>
          <option value="name">Sort: Name</option>
        </select>

        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-[#191614]">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="h-4 w-4 accent-[#E8520E]"
            />
            Open only
          </label>
          <button type="submit" className="button-primary">
            Apply
          </button>
        </div>
      </form>

      {!selectedMenu && feedbackPanel}

      {selectedMenu && (
        <ChatDrawer
          label={`${selectedMenu.restaurant.name} menu`}
          title={`${selectedMenu.restaurant.name} menu`}
          closeLabel="Close menu"
          onClose={() => setSelectedMenu(null)}
        >
          <div className="mb-4 flex items-start justify-between gap-2 border-b border-[#E6DCCB] pb-3">
            <div>
              <span className="font-mono text-[11px] text-[#78716C]">
                {selectedMenu.restaurant.cuisine}
              </span>
              <h2 className="text-lg font-bold text-[#1C1917]">
                {selectedMenu.restaurant.name} Menu
              </h2>
            </div>
          </div>
          {feedbackPanel}
          <div className="grid gap-3">
            {selectedMenu.dishes.map((dish) => (
              <div
                key={dish.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[#E6DCCB] bg-white p-3.5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-[#1C1917]">{dish.name}</span>
                    <span className="font-mono text-sm font-bold text-[#1C1917]">
                      ₹{dish.priceInr}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10px]">
                    <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 font-semibold text-[#15803D]">
                      {dish.jainFriendly ? "Jain" : dish.vegType}
                    </span>
                    <span className="rounded bg-[#F5EFE3] px-1.5 py-0.5 text-[#57534E]">
                      Spice {dish.spiceLevel}/5 · ETA {dish.etaMinutes}m
                    </span>
                    {dish.allergens.length > 0 && (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">
                        {dish.allergens.join(", ")}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!dish.safeForUser || !selectedMenu.restaurant.isOpen}
                  onClick={() => addDishToCart(dish.id)}
                  className="rounded-lg bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:bg-stone-300"
                >
                  {!selectedMenu.restaurant.isOpen
                    ? "Restaurant Closed"
                    : dish.safeForUser
                      ? "Add to cart"
                      : "Restricted"}
                </button>
              </div>
            ))}
          </div>
        </ChatDrawer>
      )}

      {searchError ? (
        <div role="alert" className="flex flex-wrap items-center gap-4 py-8 text-sm text-red-800">
          <p>{searchError}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => setSearchRevision((value) => value + 1)}
          >
            Retry search
          </button>
        </div>
      ) : loading ? (
        <div className="rounded-3xl border border-[#E7DEC9] bg-white p-8 text-sm text-[#5A534C]">
          Searching restaurants...
        </div>
      ) : restaurants.length === 0 ? (
        <p role="status" className="py-8 text-sm text-[#5A534C]">
          No matches found.
        </p>
      ) : (
        <RestaurantCarousel
          restaurants={restaurants}
          onOpenMenu={openMenu}
          onAddDish={addDishToCart}
        />
      )}
    </section>
  );
}
