"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";
import { CartSidebar, type CartSidebarData } from "@/components/CartSidebar";
import { getMealTimeContext, type MealTimeContext } from "@/lib/meal-time";

interface DishResult {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  priceInr: number;
  etaMinutes: number;
  rating: number;
  safeForUser: boolean;
  blockedReasons: string[];
}

interface RestaurantSearchRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  merchantSummary: string;
  rating: number;
  priceBand: number;
  openHours: string;
  isOpen: boolean;
  estimatedEtaMinutes: number;
  matchingDishCount: number;
  minMatchingPriceInr: number;
  matchingDishes: DishResult[];
}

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
  "Fast Food",
  "Cafe",
  "Continental",
] as const;

export default function DiscoverPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [maxSpice, setMaxSpice] = useState("");
  const [openOnly, setOpenOnly] = useState(true);
  const [sortBy, setSortBy] = useState("rating");
  const [offset, setOffset] = useState(0);

  const [restaurants, setRestaurants] = useState<RestaurantSearchRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<CartSidebarData | null>(null);
  const [selectedMenu, setSelectedMenu] = useState<{
    restaurant: RestaurantSearchRow;
    dishes: DishResult[];
  } | null>(null);
  const [conflictDishId, setConflictDishId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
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

  const fetchCart = useCallback(async () => {
    const res = await fetch("/api/cart");
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    if (res.ok) {
      const data = (await res.json()) as { cart: CartSidebarData };
      setCart(data.cart);
    }
  }, [router]);

  const runSearch = useCallback(
    async (nextOffset: number) => {
      setLoading(true);
      const params = new URLSearchParams();
      if (query.trim()) params.set("query", query.trim());
      if (city) params.set("city", city);
      if (cuisine) params.set("cuisine", cuisine);
      if (maxPrice.trim()) params.set("maxPrice", maxPrice.trim());
      if (maxSpice.trim()) params.set("maxSpiceLevel", maxSpice.trim());
      params.set("openOnly", String(openOnly));
      params.set("sortBy", sortBy);
      params.set("limit", "10");
      params.set("offset", String(nextOffset));

      try {
        const res = await fetch(`/api/restaurants?${params.toString()}`);
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            results: RestaurantSearchRow[];
            pagination: { total: number };
          };
          setRestaurants(data.results);
          setTotal(data.pagination.total);
        }
      } finally {
        setLoading(false);
      }
    },
    [query, city, cuisine, maxPrice, maxSpice, openOnly, sortBy, router],
  );

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (query.trim()) params.set("query", query.trim());
    if (city) params.set("city", city);
    if (cuisine) params.set("cuisine", cuisine);
    if (maxPrice.trim()) params.set("maxPrice", maxPrice.trim());
    if (maxSpice.trim()) params.set("maxSpiceLevel", maxSpice.trim());
    params.set("openOnly", String(openOnly));
    params.set("sortBy", sortBy);
    params.set("limit", "10");
    params.set("offset", "0");

    fetch("/api/cart")
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { cart: CartSidebarData };
          if (active) setCart(data.cart);
        }
      })
      .catch(() => {});

    fetch(`/api/restaurants?${params.toString()}`)
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            results: RestaurantSearchRow[];
            pagination: { total: number };
          };
          if (active) {
            setRestaurants(data.results);
            setTotal(data.pagination.total);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, city, cuisine, maxPrice, maxSpice, openOnly, sortBy, router]);

  async function handleFilterSubmit(e: FormEvent) {
    e.preventDefault();
    setOffset(0);
    await runSearch(0);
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
      cart?: CartSidebarData;
      error?: { code?: string; message?: string };
    };
    if (!res.ok) {
      if (json.error?.code === "RESTAURANT_CONFLICT") {
        setConflictDishId(dishId);
      }
      setFeedback({ type: "err", text: json.error?.message ?? "Could not add item to cart." });
      return;
    }
    if (json.cart) setCart(json.cart);
    setFeedback({ type: "ok", text: `Added ${dishId} to cart.` });
  }

  return (
    <div className="flex min-h-full flex-col bg-[#FAF6EE]">
      <AppNav
        authenticated
        rightSlot={
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#E8520E] px-3 py-1.5 text-xs font-semibold text-white lg:hidden"
          >
            Cart ({cart?.totalQuantity ?? 0})
          </button>
        }
      />

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-6">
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
              {mealContext.recommendedCuisines.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setCuisine(c);
                    setOffset(0);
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
            className="grid gap-3 rounded-3xl border border-[#E7DEC9] bg-white p-4 shadow-xs sm:grid-cols-2 md:grid-cols-4"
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
              <button
                type="submit"
                className="rounded-full bg-[#E8520E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74108]"
              >
                Apply
              </button>
            </div>
          </form>

          {feedback && (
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
          )}

          {selectedMenu && (
            <section className="rounded-2xl border-2 border-[#EA580C]/40 bg-[#FFFDF9] p-5 shadow-xs">
              <div className="mb-4 flex items-start justify-between gap-2 border-b border-[#E6DCCB] pb-3">
                <div>
                  <span className="font-mono text-[11px] text-[#78716C]">
                    {selectedMenu.restaurant.id} · {selectedMenu.restaurant.cuisine}
                  </span>
                  <h2 className="text-lg font-bold text-[#1C1917]">
                    {selectedMenu.restaurant.name} Menu
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMenu(null)}
                  className="rounded-lg border border-[#D6CBB8] px-3 py-1 text-xs font-semibold"
                >
                  Close menu
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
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
            </section>
          )}

          {loading ? (
            <div className="rounded-3xl border border-[#E7DEC9] bg-white p-8 text-sm text-[#5A534C]">
              Searching restaurants...
            </div>
          ) : restaurants.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D8CCB5] bg-white p-8 text-center text-sm text-[#5A534C]">
              No restaurants matched your current dietary, allergen, and price filters.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {restaurants.map((rest) => (
                <article
                  key={rest.id}
                  className="flex flex-col justify-between gap-3 rounded-3xl border border-[#E7DEC9] bg-white p-5 shadow-xs transition hover:border-[#D8CCB5] hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[11px] text-[#5A534C]">
                          {rest.id} · {rest.cuisine}
                        </span>
                        <h3 className="font-display text-lg font-semibold text-[#191614]">
                          {rest.name}
                        </h3>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          rest.isOpen ? "bg-[#157347] text-white" : "bg-red-50 text-red-700"
                        }`}
                      >
                        {rest.isOpen ? "Open" : "Closed"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5A534C]">
                      <span className="font-semibold text-[#157347]">★ {rest.rating}</span> · ETA ~
                      {rest.estimatedEtaMinutes} min · {rest.matchingDishCount} eligible dishes
                      (from ₹{rest.minMatchingPriceInr})
                    </p>
                  </div>

                  {rest.matchingDishes.slice(0, 2).map((dish) => (
                    <div
                      key={dish.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#E7DEC9] bg-[#FAF6EE]/60 px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium text-[#191614]">
                        {dish.name} (₹{dish.priceInr})
                      </span>
                      <button
                        type="button"
                        disabled={!rest.isOpen || !dish.safeForUser}
                        onClick={() => addDishToCart(dish.id)}
                        className="shrink-0 rounded-full bg-white px-2.5 py-1 font-semibold text-[#191614] ring-1 ring-[#D8CCB5] transition hover:bg-[#E8520E] hover:text-white hover:ring-[#E8520E] disabled:opacity-40"
                      >
                        + Add
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() => openMenu(rest)}
                    className="w-full rounded-full border border-[#D8CCB5] bg-white px-3 py-2 text-xs font-semibold text-[#191614] transition hover:bg-[#191614] hover:text-white"
                  >
                    View Full Menu ({rest.id})
                  </button>
                </article>
              ))}
            </div>
          )}

          {total > 10 && (
            <div className="flex items-center justify-between text-xs text-[#57534E]">
              <span>
                Showing {offset + 1}–{Math.min(offset + 10, total)} of {total}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => {
                    const prev = Math.max(0, offset - 10);
                    setOffset(prev);
                    void runSearch(prev);
                  }}
                  className="rounded-lg border border-[#D6CBB8] bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={offset + 10 >= total}
                  onClick={() => {
                    const next = offset + 10;
                    setOffset(next);
                    void runSearch(next);
                  }}
                  className="rounded-lg border border-[#D6CBB8] bg-white px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-20">
            <CartSidebar
              cart={cart}
              onCartUpdated={fetchCart}
              onOrderPlaced={(orderId) => router.push(`/orders/${orderId}`)}
            />
          </div>
        </aside>
      </main>

      {mobileCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Cart Drawer"
          className="fixed inset-0 z-50 flex justify-end bg-black/40 lg:hidden"
        >
          <div className="flex h-full w-full max-w-sm flex-col gap-3 overflow-y-auto bg-[#FCF9F2] p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#1C1917]">Your Cart</span>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="rounded-lg border border-[#D6CBB8] bg-white px-3 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <CartSidebar
              cart={cart}
              onCartUpdated={fetchCart}
              onOrderPlaced={(orderId) => {
                setMobileCartOpen(false);
                router.push(`/orders/${orderId}`);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
