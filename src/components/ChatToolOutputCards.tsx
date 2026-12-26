"use client";

import type { OrderPreviewSnapshot } from "@/components/OrderConfirmationCard";

interface SearchDishPreview {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price_inr: number;
  eta_minutes: number;
  safe_for_user: boolean;
}

interface SearchRestaurantPreview {
  restaurant_id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  estimated_eta_minutes: number;
  is_open: boolean;
  matching_dishes: SearchDishPreview[];
}

export function extractOrderPreviewFromToolOutput(output: unknown): OrderPreviewSnapshot | null {
  if (!output || typeof output !== "object") return null;
  const o = output as Record<string, unknown>;
  if (typeof o.confirmation_id !== "string" || !o.restaurant || !Array.isArray(o.items)) {
    return null;
  }
  const rest = o.restaurant as Record<string, unknown>;
  return {
    confirmationId: o.confirmation_id,
    expiresAt: String(o.expires_at ?? new Date().toISOString()),
    restaurant: {
      id: String(rest.restaurant_id ?? rest.id ?? ""),
      name: String(rest.name ?? "Restaurant"),
      city: String(rest.city ?? ""),
      isOpen: Boolean(rest.is_open ?? true),
    },
    deliveryAddress: String(o.delivery_address ?? "Profile delivery address"),
    items: (o.items as Array<Record<string, unknown>>).map((item) => ({
      dishId: String(item.dish_id ?? ""),
      name: String(item.name ?? "Dish"),
      quantity: Number(item.quantity ?? 1),
      unitPriceInr: Number(item.unit_price_inr ?? 0),
      lineTotalInr: Number(item.line_total_inr ?? 0),
    })),
    subtotalInr: Number(o.subtotal_inr ?? 0),
    totalInr: Number(o.total_inr ?? 0),
    etaMinutes: Number(o.eta_minutes ?? 25),
    defaultBudgetInr: typeof o.default_budget_inr === "number" ? o.default_budget_inr : null,
    requiresDefaultBudgetConfirmation: Boolean(o.requires_default_budget_confirmation),
    requiresHighValueConfirmation: Boolean(o.requires_high_value_confirmation),
    crossContaminationDisclaimer: String(
      o.cross_contamination_disclaimer ??
        "Kitchen cross-contamination cannot be fully excluded from catalogue data.",
    ),
    ...(typeof o.warning === "string" ? { warning: o.warning } : {}),
  };
}

export function summarizeRedactedToolOutput(toolName: string, output: unknown): string | null {
  if (!output || typeof output !== "object") return null;
  const o = output as Record<string, unknown>;
  if (o.isError === true && typeof o.message === "string") {
    return `${String(o.error_code ?? "ERROR")}: ${o.message}`;
  }
  if (toolName === "search_restaurants" && Array.isArray(o.results)) {
    return `Found ${o.results.length} matching restaurant(s) in ${String(o.city ?? "city")}.`;
  }
  if (toolName === "get_menu" && Array.isArray(o.dishes)) {
    const r = o.restaurant as { name?: string } | undefined;
    return `Loaded ${o.dishes.length} menu items for ${r?.name ?? "restaurant"}.`;
  }
  if (
    (toolName === "add_to_cart" ||
      toolName === "update_cart_item" ||
      toolName === "remove_from_cart" ||
      toolName === "replace_cart_item" ||
      toolName === "view_cart") &&
    typeof o.total_quantity === "number"
  ) {
    return `Cart updated: ${o.total_quantity} item(s), total ₹${String(o.total_inr ?? 0)}.`;
  }
  if (toolName === "preview_order" && typeof o.total_inr === "number") {
    return `Preview ready: ₹${o.total_inr} · ETA ${String(o.eta_minutes ?? "-")}m.`;
  }
  if (toolName === "place_order" && typeof o.status === "string") {
    return `Order status: ${o.status} (₹${String(o.total_inr ?? 0)}).`;
  }
  if (toolName === "track_order" && typeof o.status === "string") {
    return `Order ${o.status} · Remaining ${String(o.remaining_minutes ?? 0)}m.`;
  }
  if (toolName === "list_orders" && Array.isArray(o.orders)) {
    const latest = o.orders[0] as { status?: string; total_inr?: number } | undefined;
    if (latest) {
      return `Found ${o.orders.length} recent order(s) (latest: ${latest.status ?? "PLACED"}, ₹${String(latest.total_inr ?? 0)}).`;
    }
    return `Found ${o.orders.length} recent order(s).`;
  }
  if (toolName === "cancel_order" && o.order && typeof o.order === "object") {
    const ord = o.order as { status?: string };
    return `Order status: ${ord.status ?? "CANCELLED"}.`;
  }
  return null;
}

export function ChatRecommendationCards({
  toolName,
  output,
  onAddDish,
  disabled = false,
}: {
  toolName: string;
  output: unknown;
  onAddDish: (dishId: string) => void;
  disabled?: boolean;
}) {
  if (!output || typeof output !== "object") return null;
  const o = output as Record<string, unknown>;
  if (o.isError === true) return null;

  if (toolName === "search_restaurants" && Array.isArray(o.results)) {
    const restaurants = (o.results as SearchRestaurantPreview[]).slice(0, 3);
    if (restaurants.length === 0) return null;
    return (
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {restaurants.map((rest) => (
          <div
            key={rest.restaurant_id}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--ink)]">{rest.name}</div>
                <div className="text-[13px] text-[var(--ink-muted)]">
                  {rest.cuisine} · ★ {rest.rating} · {rest.estimated_eta_minutes}m
                </div>
              </div>
            </div>
            {Array.isArray(rest.matching_dishes) &&
              rest.matching_dishes.filter((d) => d.safe_for_user).length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {rest.matching_dishes
                    .filter((d) => d.safe_for_user)
                    .slice(0, 2)
                    .map((dish) => (
                      <div
                        key={dish.dish_id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold break-words text-[var(--ink)]">
                            {dish.name}
                          </div>
                          <div className="text-[13px] text-[var(--ink-muted)]">
                            {dish.jain_friendly ? "Jain" : dish.veg_type} · ₹{dish.price_inr}
                            {dish.allergens.length > 0 ? ` · ${dish.allergens.join(", ")}` : ""}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={disabled || !rest.is_open || !dish.safe_for_user}
                          onClick={() => onAddDish(dish.dish_id)}
                          className="bg-action hover:bg-action-hover min-h-11 shrink-0 rounded-md px-2 py-1 text-[13px] font-semibold text-white disabled:opacity-40"
                        >
                          + Add
                        </button>
                      </div>
                    ))}
                </div>
              )}
          </div>
        ))}
      </div>
    );
  }

  if (toolName === "get_menu" && Array.isArray(o.dishes)) {
    const dishes = (o.dishes as SearchDishPreview[]).filter((d) => d.safe_for_user).slice(0, 4);
    if (dishes.length === 0) return null;
    return (
      <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {dishes.map((dish) => (
          <div
            key={dish.dish_id}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
          >
            <div className="min-w-0">
              <div className="font-semibold break-words text-[var(--ink)]">{dish.name}</div>
              <div className="text-[13px] text-[var(--ink-muted)]">
                {dish.jain_friendly ? "Jain" : dish.veg_type} · Spice {dish.spice_level}/5 · ₹
                {dish.price_inr}
              </div>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAddDish(dish.dish_id)}
              className="bg-action hover:bg-action-hover min-h-11 shrink-0 rounded-lg px-2.5 py-1 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              + Add
            </button>
          </div>
        ))}
      </div>
    );
  }

  return null;
}
