"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

interface CartPanelState {
  cartId: string | null;
  restaurant: { id: string; name: string; city: string } | null;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    lineTotalInr: number;
  }>;
  totalInr: number;
  etaMinutes: number | null;
  exceedsHighValueThreshold: boolean;
}

interface OrderPanelItem {
  orderId: string;
  status: string;
  totalInr: number;
  etaMinutes: number;
  restaurant: { name: string };
}

interface ObservabilitySnapshot {
  requestId: string;
  conversationId: string;
  provider: string;
  model: string;
  stateAfter: string;
  latencyMs: number;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  estimatedCostUsd: number | null;
}

export default function ChatPage() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [conversationState, setConversationState] = useState<string>("DISCOVERY");
  const [observability, setObservability] = useState<ObservabilitySnapshot | null>(null);
  const [cart, setCart] = useState<CartPanelState | null>(null);
  const [orders, setOrders] = useState<OrderPanelItem[]>([]);
  const [input, setInput] = useState("");
  const [authChecked, setAuthChecked] = useState(false);

  const refreshSidebar = useCallback(async () => {
    try {
      const [cartRes, ordersRes] = await Promise.all([
        fetch("/api/cart"),
        fetch("/api/orders?limit=5"),
      ]);
      if (cartRes.status === 401 || ordersRes.status === 401) {
        router.push("/login");
        return;
      }
      if (cartRes.ok) {
        const c = (await cartRes.json()) as { cart: CartPanelState };
        setCart(c.cart);
      }
      if (ordersRes.ok) {
        const o = (await ordersRes.json()) as { orders: OrderPanelItem[] };
        setOrders(o.orders);
      }
    } catch {
      // Non-fatal sidebar refresh failure
    } finally {
      setAuthChecked(true);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/cart"), fetch("/api/orders?limit=5")])
      .then(async ([cartRes, ordersRes]) => {
        if (!active) return;
        if (cartRes.status === 401 || ordersRes.status === 401) {
          router.push("/login");
          return;
        }
        if (cartRes.ok) {
          const c = (await cartRes.json()) as { cart: CartPanelState };
          if (active) setCart(c.cart);
        }
        if (ordersRes.ok) {
          const o = (await ordersRes.json()) as { orders: OrderPanelItem[] };
          if (active) setOrders(o.orders);
        }
      })
      .catch(() => {
        // Non-fatal initial sidebar fetch error
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
      }),
    [],
  );

  const { messages, sendMessage, status, error, stop, setMessages } = useChat({
    transport,
    onData: (part) => {
      if (part.type === "data-session" && part.data && typeof part.data === "object") {
        const d = part.data as { conversationId?: string; state?: string };
        if (d.conversationId) {
          setSessionId(d.conversationId);
        }
        if (d.state) {
          setConversationState(d.state);
        }
      } else if (part.type === "data-observability" && part.data && typeof part.data === "object") {
        const obs = part.data as ObservabilitySnapshot;
        setObservability(obs);
        if (obs.stateAfter) {
          setConversationState(obs.stateAfter);
        }
        void refreshSidebar();
      }
    },
  });

  const isBusy = status === "submitted" || status === "streaming";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    await sendMessage({ text: trimmed }, { body: sessionId ? { sessionId } : {} });
  }

  function startNewConversation() {
    setSessionId(undefined);
    setConversationState("DISCOVERY");
    setObservability(null);
    setMessages([]);
  }

  if (!authChecked) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-6 py-16 text-sm text-zinc-500">
        Verifying session...
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            Twiggy Genie
          </Link>
          <span
            data-testid="conversation-state"
            className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300"
          >
            {conversationState}
          </span>
        </div>

        <nav className="flex items-center gap-3 text-xs font-medium">
          <button
            type="button"
            onClick={startNewConversation}
            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            New Chat
          </button>
          <Link
            href="/profile"
            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Profile
          </Link>
        </nav>
      </header>

      <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_340px]">
        <section className="flex flex-col rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex-1 space-y-4 overflow-y-auto p-5" style={{ minHeight: "420px" }}>
            {messages.length === 0 && (
              <div className="rounded-lg border border-dashed border-zinc-300 p-6 text-sm text-zinc-500 dark:border-zinc-700">
                Try:{" "}
                <span className="font-mono">&quot;Find me something spicy under ₹300&quot;</span> or{" "}
                <span className="font-mono">
                  &quot;Order masala dosa from Vidyarthi Bhavan&quot;
                </span>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 rounded-xl px-4 py-3 text-sm ${
                  msg.role === "user"
                    ? "ml-auto max-w-[85%] bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "mr-auto max-w-[92%] border border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
                }`}
              >
                <div className="text-[11px] font-semibold uppercase opacity-60">{msg.role}</div>
                {msg.parts.map((part, idx) => {
                  if (part.type === "text") {
                    return (
                      <div key={idx} className="leading-6 whitespace-pre-wrap">
                        {part.text}
                      </div>
                    );
                  }
                  if (isToolUIPart(part)) {
                    const toolName = part.type.replace(/^tool-/, "");
                    const toolState = "state" in part ? part.state : "called";
                    return (
                      <div
                        key={idx}
                        data-testid="tool-trace-item"
                        className="rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{toolName}</span>
                          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] uppercase dark:bg-zinc-800">
                            {toolState}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            ))}

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                {error.message || "Chat request failed."}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex gap-2 border-t border-zinc-200 p-4 dark:border-zinc-800"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie to find dishes, edit your cart, or confirm an order..."
              className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            {isBusy ? (
              <button
                type="button"
                onClick={stop}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-800 dark:border-zinc-700 dark:text-zinc-200"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                Send
              </button>
            )}
          </form>
        </section>

        <aside className="flex flex-col gap-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
            <h2 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Live Cart
            </h2>
            {!cart || cart.items.length === 0 ? (
              <p className="text-xs text-zinc-500">Your cart is currently empty.</p>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="font-medium text-zinc-800 dark:text-zinc-200">
                  {cart.restaurant?.name} ({cart.restaurant?.city})
                </div>
                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {cart.items.map((item) => (
                    <li key={item.dishId} className="flex justify-between py-1.5">
                      <span>
                        {item.quantity}x {item.name}
                      </span>
                      <span className="font-mono">₹{item.lineTotalInr}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-between border-t border-zinc-200 pt-2 font-semibold dark:border-zinc-800">
                  <span>Total ({cart.etaMinutes ?? "-"} min)</span>
                  <span>₹{cart.totalInr}</span>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
            <h2 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Recent Orders
            </h2>
            {orders.length === 0 ? (
              <p className="text-xs text-zinc-500">No orders placed yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {orders.map((order) => (
                  <li
                    key={order.orderId}
                    className="flex items-center justify-between rounded-lg border border-zinc-200 px-2.5 py-2 dark:border-zinc-800"
                  >
                    <div>
                      <div className="font-medium">{order.restaurant.name}</div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {order.status} · ETA {order.etaMinutes}m
                      </div>
                    </div>
                    <span className="font-mono font-semibold">₹{order.totalInr}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {observability && (
            <div className="rounded-xl border border-zinc-200 bg-white p-4 text-xs dark:border-zinc-800 dark:bg-zinc-900/60">
              <h2 className="mb-2 font-semibold text-zinc-950 dark:text-zinc-50">Turn Telemetry</h2>
              <div className="space-y-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                <div>
                  {observability.provider} / {observability.model}
                </div>
                <div>
                  Latency: {observability.latencyMs}ms · Tokens: {observability.usage.totalTokens}
                </div>
                <div>
                  Est. Cost:{" "}
                  {observability.estimatedCostUsd !== null
                    ? `$${observability.estimatedCostUsd.toFixed(6)}`
                    : "n/a"}
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
