"use client";

import Link from "next/link";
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
  onNavigate: () => void;
  staleNotice?: string | null;
}

export function CartSidebar({
  cart,
  onCartUpdated,
  onOrderPlaced,
  onNavigate,
  staleNotice,
}: CartSidebarProps) {
  const [updating, setUpdating] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<OrderPreviewSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cartBusy = updating || clearing || previewing;

  async function updateQuantity(dishId: string, nextQty: number) {
    setError(null);
    setUpdating(true);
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
      setUpdating(false);
    }
  }

  async function clearEntireCart() {
    setError(null);
    setClearing(true);
    setPreview(null);
    try {
      const res = await fetch("/api/cart", { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json()) as { error?: { message?: string } };
        setError(body.error?.message ?? "Could not clear cart. Please try again.");
        return;
      }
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
        key={preview.confirmationId}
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
    <section
      data-testid="live-cart-panel"
      aria-label="Your cart"
      className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] p-5"
    >
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold text-[var(--ink)]">Your cart</h2>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            disabled={cartBusy}
            onClick={clearEntireCart}
            className="min-h-11 px-2 text-sm font-medium text-[var(--error-ink)] underline-offset-4 hover:underline disabled:opacity-50"
          >
            {clearing ? "Clearing…" : "Clear"}
          </button>
        )}
      </div>
      {cart?.orderBudgetInr != null && (
        <p className="mb-3 text-sm text-[var(--ink-muted)]">
          Total limit: <strong>₹{cart.orderBudgetInr}</strong> · change in chat
        </p>
      )}
      {Boolean(cart?.statedAllergens?.length) && (
        <p className="mb-3 text-sm text-[var(--ink-muted)]">
          Excluding {cart?.statedAllergens?.join(", ")}.{" "}
          <Link
            href="/profile"
            onClick={onNavigate}
            className="text-action font-medium underline underline-offset-4"
          >
            Edit profile
          </Link>
        </p>
      )}
      {staleNotice && (
        <p
          role="status"
          className="mb-4 rounded-xl bg-[var(--warning-surface)] p-3 text-sm text-[var(--warning-ink)]"
        >
          {staleNotice}
        </p>
      )}
      {!cart ? (
        <p className="py-5 text-sm text-[var(--ink-muted)]">Loading your cart…</p>
      ) : cart.items.length === 0 ? (
        <div className="py-5">
          <p className="font-medium text-[var(--ink)]">Something good starts here.</p>
          <p className="mt-2 text-sm leading-6 text-[var(--ink-muted)]">
            Ask Genie for a meal or{" "}
            <Link
              href="/discover"
              onClick={onNavigate}
              className="text-action font-medium underline underline-offset-4"
            >
              browse menus
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          {cart.restaurant && (
            <div className="mb-3 rounded-xl bg-[var(--canvas)] p-3">
              <h3 className="font-semibold text-[var(--ink)]">{cart.restaurant.name}</h3>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">
                {cart.restaurant.cuisine} · {cart.restaurant.city}
              </p>
              <p className="mt-1 text-sm font-medium text-[var(--success)]">
                {cart.etaMinutes === null
                  ? "Delivery estimate at review"
                  : `Arrives in about ${cart.etaMinutes} min`}
              </p>
            </div>
          )}
          <ul className="divide-y divide-[var(--hairline)]">
            {cart.items.map((item) => {
              return (
                // ui-slop-ignore crowded-row-actions: Quantity and Remove are the core cart editing controls.
                <li key={item.dishId} className="py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-semibold break-words text-[var(--ink)]">
                        {item.quantity}x {item.name}
                      </p>
                      <p className="mt-1 text-[13px] text-[var(--success)]">
                        {item.jainFriendly
                          ? "Jain"
                          : item.vegType === "veg"
                            ? "Vegetarian"
                            : item.vegType}
                      </p>
                      {item.allergens.length > 0 && (
                        <p className="mt-1 text-[13px] text-[var(--warning-ink)]">
                          Contains {item.allergens.join(", ")}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-base font-semibold text-[var(--ink)] tabular-nums">
                      ₹{item.lineTotalInr}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center overflow-hidden rounded-xl border border-[var(--control-border)] bg-[var(--surface)]">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${item.name}`}
                        disabled={cartBusy}
                        onClick={() => updateQuantity(item.dishId, item.quantity - 1)}
                        className="h-11 w-11 text-lg font-medium hover:bg-[var(--surface-warm)] focus-visible:-outline-offset-4 disabled:opacity-50"
                      >
                        −
                      </button>
                      <span
                        aria-live="polite"
                        className="min-w-8 text-center text-sm font-semibold tabular-nums"
                      >
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${item.name}`}
                        disabled={cartBusy}
                        onClick={() => updateQuantity(item.dishId, item.quantity + 1)}
                        className="h-11 w-11 text-lg font-medium hover:bg-[var(--surface-warm)] focus-visible:-outline-offset-4 disabled:opacity-50"
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={cartBusy}
                      onClick={() => updateQuantity(item.dishId, 0)}
                      className="min-h-11 px-2 text-sm font-medium text-[var(--error-ink)] hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          <dl className="space-y-2 border-t border-[var(--hairline)] pt-4 text-sm text-[var(--ink-muted)]">
            <div className="flex justify-between gap-3">
              <dt>
                Subtotal · {cart.totalQuantity} {cart.totalQuantity === 1 ? "item" : "items"}
              </dt>
              <dd className="tabular-nums">₹{cart.subtotalInr}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt>Delivery & fees</dt>
              <dd className="tabular-nums">
                ₹{Math.max(0, Math.round((cart.totalInr - cart.subtotalInr) * 100) / 100)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 pt-2 text-lg font-semibold text-[var(--ink)]">
              <dt>Total</dt>
              <dd className="tabular-nums">₹{cart.totalInr}</dd>
            </div>
          </dl>
          {cart.exceedsHighValueThreshold && (
            <p className="mt-3 rounded-xl bg-[var(--warning-surface)] p-3 text-sm text-[var(--warning-ink)]">
              Orders above ₹2,000 need an extra confirmation.
            </p>
          )}
          {cart.exceedsUserBudget && (
            <p className="mt-3 rounded-xl bg-[var(--warning-surface)] p-3 text-sm text-[var(--warning-ink)]">
              Above your saved budget of ₹{cart.defaultBudgetInr}. You’ll be asked to confirm.
            </p>
          )}
          <button
            type="button"
            disabled={cartBusy}
            onClick={handlePreviewOrder}
            className="button-primary mt-5 w-full"
          >
            {previewing ? "Preparing review…" : "Review order"}
          </button>
          <p className="mt-3 text-[13px] leading-5 text-[var(--ink-muted)]">
            {cart.crossContaminationDisclaimer}
          </p>
        </>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-[var(--error-border)] bg-[var(--error-surface)] p-3 text-sm text-[var(--error-ink)]"
        >
          {error}
        </p>
      )}
    </section>
  );
}
