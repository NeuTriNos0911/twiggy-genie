"use client";

import { useState } from "react";
import {
  OrderConfirmationCard,
  type OrderPreviewSnapshot,
} from "@/components/OrderConfirmationCard";

export interface CartSidebarItem {
  dishId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
}

export interface CartSidebarData {
  cartId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  } | null;
  items: CartSidebarItem[];
  totalQuantity: number;
  subtotalInr: number;
  totalInr: number;
  etaMinutes: number | null;
  statedAllergens?: string[];
  orderBudgetInr?: number | null;
  defaultBudgetInr: number | null;
  exceedsUserBudget: boolean;
  exceedsHighValueThreshold: boolean;
  hasActiveConfirmation: boolean;
  crossContaminationDisclaimer: string;
}

interface CartSidebarProps {
  cart: CartSidebarData | null;
  onCartUpdated: () => Promise<void> | void;
  onOrderPlaced: (orderId: string) => void;
  staleNotice?: string | null;
}

export function CartSidebar({ cart, onCartUpdated, onOrderPlaced, staleNotice }: CartSidebarProps) {
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<OrderPreviewSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function updateQuantity(dishId: string, nextQty: number) {
    setError(null);
    setBusyDishId(dishId);
    setPreview(null);
    try {
      const res =
        nextQty <= 0
          ? await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: "DELETE" })
          : await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ quantity: nextQty }),
            });
      if (!res.ok) {
        const err = (await res.json()) as { error?: { message?: string } };
        setError(err.error?.message ?? "Failed to update quantity.");
        return;
      }
      await onCartUpdated();
    } catch {
      setError("Network error while updating cart.");
    } finally {
      setBusyDishId(null);
    }
  }

  async function clearEntireCart() {
    setError(null);
    setClearing(true);
    setPreview(null);
    try {
      await fetch("/api/cart", { method: "DELETE" });
      await onCartUpdated();
    } catch {
      setError("Could not clear cart.");
    } finally {
      setClearing(false);
    }
  }

  async function handlePreviewOrder() {
    setError(null);
    setPreviewing(true);
    try {
      const res = await fetch("/api/orders/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        preview?: OrderPreviewSnapshot;
        error?: { message?: string };
      };
      if (!res.ok || !json.preview) {
        setError(json.error?.message ?? "Could not preview order.");
        return;
      }
      setPreview(json.preview);
      await onCartUpdated();
    } catch {
      setError("Network error while generating order preview.");
    } finally {
      setPreviewing(false);
    }
  }

  if (preview) {
    return (
      <OrderConfirmationCard
        preview={preview}
        onSuccess={async (orderId) => {
          setPreview(null);
          await onCartUpdated();
          onOrderPlaced(orderId);
        }}
        onCancel={() => setPreview(null)}
      />
    );
  }

  return (
    <div
      data-testid="live-cart-panel"
      className="flex flex-col gap-3 rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-4 shadow-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-[#1C1917]">Live Cart</h2>
        {cart && cart.items.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[#F5EFE3] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#57534E]">
              {cart.hasActiveConfirmation ? "Preview Ready" : "Cart Active"}
            </span>
            <button
              type="button"
              disabled={clearing}
              onClick={clearEntireCart}
              className="text-xs font-medium text-red-700 hover:underline disabled:opacity-50"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {cart?.orderBudgetInr != null && (
        <p className="text-xs text-[#57534E]">
          Total limit for this cart: ₹{cart.orderBudgetInr}. Change it explicitly in chat.
        </p>
      )}
      {Boolean(cart?.statedAllergens?.length) && (
        <p className="text-xs text-[#57534E]">
          Excluded across checkout: {cart?.statedAllergens?.join(", ")}. Edit your profile to change
          exclusions.
        </p>
      )}
      {staleNotice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {staleNotice}
        </div>
      )}

      {!cart || cart.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#D6CBB8] p-4 text-xs text-[#78716C]">
          Your cart is empty. Ask Genie or browse Discover to add compliant dishes.
        </p>
      ) : (
        <>
          {cart.restaurant && (
            <div className="rounded-xl bg-[#F5EFE3] px-3 py-2">
              <div className="text-xs font-bold text-[#1C1917]">
                {cart.restaurant.name}{" "}
                <span className="font-normal text-[#57534E]">· {cart.restaurant.city}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#57534E]">
                {cart.restaurant.cuisine} · Est. delivery {cart.etaMinutes ?? "-"} min
              </div>
            </div>
          )}

          <ul className="divide-y divide-[#E6DCCB]">
            {cart.items.map((item) => {
              const isBusy = busyDishId === item.dishId;
              return (
                <li key={item.dishId} className="flex flex-col gap-1.5 py-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#1C1917]">
                        {item.quantity}x {item.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px]">
                        <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 font-medium text-[#15803D]">
                          {item.jainFriendly ? "Jain" : item.vegType}
                        </span>
                        {item.allergens.length > 0 && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">
                            Allergens: {item.allergens.join(", ")}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-[#1C1917]">
                      ₹{item.lineTotalInr}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div className="inline-flex items-center rounded-lg border border-[#D6CBB8] bg-white">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${item.name}`}
                        disabled={isBusy}
                        onClick={() => updateQuantity(item.dishId, item.quantity - 1)}
                        className="px-2 py-0.5 text-xs font-bold text-[#292524] hover:bg-[#F5EFE3] disabled:opacity-50"
                      >
                        −
                      </button>
                      <span className="px-2 font-mono text-xs">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${item.name}`}
                        disabled={isBusy}
                        onClick={() => updateQuantity(item.dishId, item.quantity + 1)}
                        className="px-2 py-0.5 text-xs font-bold text-[#292524] hover:bg-[#F5EFE3] disabled:opacity-50"
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => updateQuantity(item.dishId, 0)}
                      className="text-[11px] font-medium text-red-700 hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="space-y-1 border-t border-[#E6DCCB] pt-2 text-xs">
            <div className="flex justify-between font-bold text-[#1C1917]">
              <span>Subtotal ({cart.totalQuantity} items)</span>
              <span className="font-mono">₹{cart.totalInr}</span>
            </div>
            {cart.exceedsHighValueThreshold && (
              <p className="rounded-lg bg-orange-50 px-2.5 py-1.5 text-[11px] font-medium text-[#C2410C]">
                Total exceeds ₹2,000 — additional high-value confirmation required before ordering.
              </p>
            )}
            {cart.exceedsUserBudget && (
              <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                Exceeds saved default budget (₹{cart.defaultBudgetInr}).
              </p>
            )}
            <p className="text-[10px] leading-4 text-[#78716C]">
              {cart.crossContaminationDisclaimer}
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={previewing}
            onClick={handlePreviewOrder}
            className="w-full rounded-xl bg-[#EA580C] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
          >
            {previewing ? "Validating guardrails..." : "Review & Confirm Order"}
          </button>
        </>
      )}
    </div>
  );
}
