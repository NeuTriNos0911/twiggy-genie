"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import panelStyles from "@/app/chat/panels.module.css";

interface OrderListItem {
  orderId: string;
  status: string;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  totalInr: number;
  etaMinutes: number;
  remainingMinutes: number;
  placedAt: string;
  items: Array<{ dishId: string; name: string; quantity: number }>;
}

const CANCELLABLE_STAGES = new Set(["PLACED", "ACCEPTED"]);

export default function OrdersHistoryPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/orders?limit=20");
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as { orders: OrderListItem[] };
        setOrders(json.orders);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    fetch("/api/orders?limit=20")
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (res.ok) {
          const json = (await res.json()) as { orders: OrderListItem[] };
          if (active) setOrders(json.orders);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  async function handleCancel(orderId: string) {
    setCancellingId(orderId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled by customer from order history" }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setFeedback(json.error?.message ?? "Could not cancel order.");
        return;
      }
      setFeedback("Order cancelled and refund initiated.");
      await loadOrders();
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <section className={`${panelStyles.page} ${panelStyles.historyPage}`} aria-label="Orders">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] pb-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)]">
            Order History
          </h1>
          <p className="text-sm text-[var(--ink-muted)]">Your recent meals and delivery updates.</p>
        </div>
        <Link
          href="/chat"
          className="bg-action rounded-full px-5 py-2 text-xs font-semibold text-white transition hover:bg-[var(--action-hover)]"
        >
          New Order via Genie
        </Link>
      </div>

      {feedback && (
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] px-4 py-3 text-xs font-medium text-[var(--ink)]">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-8 text-sm text-[var(--ink-muted)]">
          Loading orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[var(--control-border)] bg-[var(--surface)] p-10 text-center">
          <p className="text-sm text-[var(--ink-muted)]">You have not placed any orders yet.</p>
          <div className="mt-4 flex justify-center gap-3">
            <Link
              href="/chat"
              className="bg-action rounded-full px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--action-hover)]"
            >
              Ask Genie
            </Link>
            <Link
              href="/discover"
              className="rounded-full border border-[var(--control-border)] bg-[var(--surface)] px-5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-warm)]"
            >
              Browse Menus
            </Link>
          </div>
        </div>
      ) : (
        <div
          className={`${panelStyles.historyScroll} space-y-4`}
          role="region"
          aria-label="Order history"
          tabIndex={0}
        >
          {orders.map((order) => (
            <article
              key={order.orderId}
              className="flex flex-col justify-between gap-4 rounded-3xl border border-[var(--hairline)] bg-[var(--surface)] p-5 shadow-xs sm:flex-row sm:items-center"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold break-words text-[var(--ink)]">
                    {order.restaurant.name}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                      order.status === "CANCELLED"
                        ? "bg-[var(--error-surface)] text-[var(--error-ink)]"
                        : order.status === "DELIVERED"
                          ? "bg-[var(--leaf)] text-white"
                          : "bg-[var(--warning-surface)] text-[var(--accent)]"
                    }`}
                  >
                    {order.status}
                  </span>
                </div>
                <p className="text-sm text-[var(--ink-muted)]">
                  {order.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")}
                </p>
                <p className="text-[13px] leading-6 text-[var(--ink-muted)] tabular-nums">
                  ₹{order.totalInr} · Placed {new Date(order.placedAt).toLocaleString()} · ETA{" "}
                  {order.etaMinutes} min
                </p>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Link
                  href={`/orders/${order.orderId}`}
                  className="inline-flex min-h-11 items-center rounded-full bg-[var(--send-bg)] px-4 py-2 text-[13px] font-semibold text-[var(--send-ink)] transition hover:bg-[var(--send-bg)]"
                >
                  {order.status === "DELIVERED" || order.status === "CANCELLED"
                    ? "View order"
                    : "Track Live"}
                </Link>
                {CANCELLABLE_STAGES.has(order.status) && (
                  <button
                    type="button"
                    disabled={cancellingId === order.orderId}
                    onClick={() => handleCancel(order.orderId)}
                    className="min-h-11 rounded-full border border-[var(--error-border)] bg-[var(--surface)] px-4 py-2 text-[13px] font-semibold text-[var(--error-ink)] hover:bg-[var(--error-surface)] disabled:opacity-50"
                  >
                    {cancellingId === order.orderId ? "Cancelling..." : "Cancel"}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
