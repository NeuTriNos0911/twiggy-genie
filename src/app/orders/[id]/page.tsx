"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { AppNav } from "@/components/AppNav";

interface TrackedOrderDetail {
  orderId: string;
  status: string;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  deliveryAddress: string;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPriceInr: number;
    lineTotalInr: number;
  }>;
  totalInr: number;
  etaMinutes: number;
  remainingMinutes: number;
  placedAt: string;
  cancelledAt: string | null;
  cancellationReason: string | null;
  timeline: Array<{ status: string; reached: boolean; timestamp: string | null }>;
}

const CANCELLABLE_STAGES = new Set(["PLACED", "ACCEPTED"]);

function TrackOrderContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orderId = params.id;

  const [order, setOrder] = useState<TrackedOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [streamMode, setStreamMode] = useState<"sse" | "polling" | "closed">("sse");
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSnapshot = useCallback(async () => {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`);
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    if (!res.ok) {
      const err = (await res.json()) as { error?: { message?: string } };
      setError(err.error?.message ?? "Order not found.");
      setLoading(false);
      return;
    }
    const json = (await res.json()) as { order: TrackedOrderDetail };
    setOrder(json.order);
    setLoading(false);
  }, [orderId, router]);

  useEffect(() => {
    let active = true;
    let eventSource: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const startPollingFallback = () => {
      if (!active || pollTimer) return;
      setStreamMode("polling");
      pollTimer = setInterval(() => {
        void fetchSnapshot();
      }, 4_000);
    };

    const connectSse = () => {
      if (!active) return;
      if (typeof EventSource === "undefined") {
        startPollingFallback();
        return;
      }

      queueMicrotask(() => {
        if (active) setStreamMode("sse");
      });
      eventSource = new EventSource(`/api/orders/${encodeURIComponent(orderId)}/stream`);

      eventSource.addEventListener("order", (evt) => {
        if (!active) return;
        const parsed = JSON.parse((evt as MessageEvent).data) as { order: TrackedOrderDetail };
        setOrder(parsed.order);
        setLoading(false);
        if (parsed.order.status === "DELIVERED" || parsed.order.status === "CANCELLED") {
          setStreamMode("closed");
          eventSource?.close();
        }
      });

      eventSource.addEventListener("reconnect", () => {
        if (!active) return;
        eventSource?.close();
        reconnectTimer = setTimeout(connectSse, 1500);
      });

      eventSource.onerror = () => {
        eventSource?.close();
        startPollingFallback();
      };
    };

    fetch(`/api/orders/${encodeURIComponent(orderId)}`)
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (!res.ok) {
          const err = (await res.json()) as { error?: { message?: string } };
          if (active) {
            setError(err.error?.message ?? "Order not found.");
            setLoading(false);
          }
          return;
        }
        const json = (await res.json()) as { order: TrackedOrderDetail };
        if (active) {
          setOrder(json.order);
          setLoading(false);
          connectSse();
        }
      })
      .catch(() => {
        if (active) {
          setError("Unable to load order.");
          setLoading(false);
        }
      });

    return () => {
      active = false;
      eventSource?.close();
      if (pollTimer) clearInterval(pollTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [orderId, fetchSnapshot, router]);

  async function handleCancel() {
    if (!order || cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.orderId)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from live tracking page" }),
      });
      const json = (await res.json()) as {
        order?: TrackedOrderDetail;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Unable to cancel at current stage.");
        return;
      }
      if (json.order) setOrder(json.order);
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="flex min-h-full flex-col bg-[#FAF6EE]">
      <AppNav authenticated />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-10 sm:px-6">
        <div className="flex items-center justify-between gap-2">
          <Link href="/orders" className="text-xs font-semibold text-[#5A534C] hover:underline">
            ← Back to Orders
          </Link>
          <span className="rounded-full bg-[#F4EDE0] px-3 py-0.5 font-mono text-[11px] text-[#5A534C]">
            Live sync: {streamMode}
          </span>
        </div>

        {loading ? (
          <div className="rounded-3xl border border-[#E7DEC9] bg-white p-8 text-sm text-[#5A534C]">
            Loading order telemetry...
          </div>
        ) : !order ? (
          <div className="rounded-3xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            {error ?? "Order not found."}
          </div>
        ) : (
          <div className="space-y-6 rounded-3xl border border-[#E7DEC9] bg-white p-6 shadow-xs sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E7DEC9] pb-4">
              <div>
                <h1 className="font-display text-3xl font-semibold text-[#191614]">
                  {order.restaurant.name}
                </h1>
                <p className="mt-0.5 font-mono text-xs text-[#5A534C]">
                  Order {order.orderId} · {order.restaurant.city}
                </p>
              </div>
              <div className="text-right">
                <span
                  data-testid="tracked-order-status"
                  className={`inline-block rounded-full px-3 py-1 font-mono text-xs font-bold ${
                    order.status === "CANCELLED"
                      ? "bg-red-100 text-red-800"
                      : order.status === "DELIVERED"
                        ? "bg-[#157347] text-white"
                        : "bg-orange-100 text-[#C74108]"
                  }`}
                >
                  {order.status}
                </span>
                <div className="mt-1 text-xs text-[#5A534C]">
                  Remaining ETA: {order.remainingMinutes} min
                </div>
              </div>
            </div>

            {order.status === "CANCELLED" && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                Order cancelled at{" "}
                {order.cancelledAt ? new Date(order.cancelledAt).toLocaleString() : "N/A"}.
                {order.cancellationReason ? ` Reason: ${order.cancellationReason}` : ""}
              </div>
            )}

            <section aria-label="Order Lifecycle Timeline" className="space-y-3">
              <h2 className="text-sm font-bold text-[#1C1917]">Lifecycle Stages</h2>
              <ol className="space-y-2.5">
                {order.timeline.map((stage) => (
                  <li
                    key={stage.status}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${
                      stage.reached
                        ? "border-emerald-200 bg-[#ECFDF5] text-[#15803D]"
                        : "border-[#E6DCCB] bg-white text-[#78716C]"
                    }`}
                  >
                    <span className="font-mono font-semibold">{stage.status}</span>
                    <span className="font-mono text-[11px]">
                      {stage.timestamp ? new Date(stage.timestamp).toLocaleTimeString() : "Pending"}
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="space-y-2 border-t border-[#E6DCCB] pt-4 text-xs">
              <div className="text-[#44403C]">
                <span className="font-semibold">Delivery Address:</span> {order.deliveryAddress}
              </div>
              <ul className="divide-y divide-[#E6DCCB] pt-2">
                {order.items.map((item) => (
                  <li key={item.dishId} className="flex justify-between py-1.5">
                    <span>
                      {item.quantity}x {item.name}
                    </span>
                    <span className="font-mono font-semibold">₹{item.lineTotalInr}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between border-t border-[#E6DCCB] pt-2 text-sm font-bold">
                <span>Total Paid</span>
                <span>₹{order.totalInr}</span>
              </div>
            </section>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={fetchSnapshot}
                className="rounded-full border border-[#D8CCB5] bg-white px-5 py-2 text-xs font-semibold text-[#191614] hover:bg-[#F4EDE0]"
              >
                Refresh Status
              </button>
              {CANCELLABLE_STAGES.has(order.status) && (
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancel}
                  className="rounded-full bg-red-600 px-5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {cancelling ? "Cancelling..." : "Cancel Order"}
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF6EE] text-[#191614]">
          <div className="h-16 border-b border-[#E7DEC9] bg-[#FAF6EE]" />
          <main className="mx-auto max-w-4xl px-4 py-8">
            <div className="rounded-3xl border border-[#E7DEC9] bg-white p-8 text-sm text-[#5A534C]">
              Loading live order timeline…
            </div>
          </main>
        </div>
      }
    >
      <TrackOrderContent />
    </Suspense>
  );
}
