"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";
import { CartSidebar, type CartSidebarData } from "@/components/CartSidebar";
import {
  ChatRecommendationCards,
  extractOrderPreviewFromToolOutput,
  summarizeRedactedToolOutput,
} from "@/components/ChatToolOutputCards";
import {
  OrderConfirmationCard,
  type OrderPreviewSnapshot,
} from "@/components/OrderConfirmationCard";
import { SafeChatMarkdown } from "@/components/SafeChatMarkdown";
import {
  VoiceControls,
  stripMarkdownForSpeech,
  type VoiceLanguage,
} from "@/components/VoiceControls";
import { getMealTimeContext, type MealTimeContext } from "@/lib/meal-time";

interface OrderPanelItem {
  orderId: string;
  status: string;
  totalInr: number;
  etaMinutes: number;
  remainingMinutes?: number;
  restaurant: { name: string };
}

interface FavoriteDishShortcut {
  dishId: string;
  name: string;
  restaurantName: string;
  priceInr: number;
  lastPaidPriceInr?: number;
  priceChanged?: boolean;
  orderCount: number;
  safeForUser: boolean;
  restaurantIsOpen: boolean;
}

interface SessionSummary {
  id: string;
  title: string;
  state: string;
  updatedAt: string;
}

interface ProfileSummary {
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
}

const STARTER_PROMPTS = [
  "Find me something spicy under ₹300 within 30 min",
  "Show South Indian veg dishes from Vidyarthi Bhavan",
  "Order masala dosa and preview my cart",
  "Track my latest order",
];

export default function ChatPage() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [conversationState, setConversationState] = useState<string>("DISCOVERY");
  const [cart, setCart] = useState<CartSidebarData | null>(null);
  const [orders, setOrders] = useState<OrderPanelItem[]>([]);
  const [favoriteDishes, setFavoriteDishes] = useState<FavoriteDishShortcut[]>([]);
  const [activePreview, setActivePreview] = useState<OrderPreviewSnapshot | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>("en-IN");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [mealContext, setMealContext] = useState<MealTimeContext | null>(null);
  const lastSpokenMessageIdRef = useRef<string | null>(null);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      setMealContext(getMealTimeContext(new Date(), tz));
      const initialPrompt = new URLSearchParams(window.location.search).get("prompt");
      if (initialPrompt && initialPrompt.trim()) {
        setInput(initialPrompt.trim());
      }
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }, []);

  const refreshSidebar = useCallback(async () => {
    try {
      const [cartRes, ordersRes, sessionsRes, profileRes, prefsRes] = await Promise.all([
        fetch("/api/cart"),
        fetch("/api/orders?limit=5"),
        fetch("/api/chat/sessions"),
        fetch("/api/profile"),
        fetch("/api/profile/preferences"),
      ]);
      if (cartRes.status === 401 || ordersRes.status === 401) {
        router.push("/login");
        return;
      }
      if (cartRes.ok) {
        const c = (await cartRes.json()) as { cart: CartSidebarData };
        setCart(c.cart);
        if (!c.cart.hasActiveConfirmation) {
          setActivePreview(null);
        }
      }
      if (ordersRes.ok) {
        const o = (await ordersRes.json()) as { orders: OrderPanelItem[] };
        setOrders(o.orders);
      }
      if (sessionsRes.ok) {
        const s = (await sessionsRes.json()) as { sessions: SessionSummary[] };
        setSessions(s.sessions);
      }
      if (profileRes.ok) {
        const p = (await profileRes.json()) as { user: ProfileSummary };
        setProfile(p.user);
      }
      if (prefsRes.ok) {
        const prefJson = (await prefsRes.json()) as {
          preferences?: { favoriteDishes?: FavoriteDishShortcut[] };
        };
        setFavoriteDishes(
          (prefJson.preferences?.favoriteDishes ?? []).filter(
            (d) => d.safeForUser && d.restaurantIsOpen,
          ),
        );
      }
    } catch {
      // Non-fatal sidebar refresh error
    } finally {
      setAuthChecked(true);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/cart"),
      fetch("/api/orders?limit=5"),
      fetch("/api/chat/sessions"),
      fetch("/api/profile"),
      fetch("/api/profile/preferences").catch(() => null),
    ])
      .then(async ([cartRes, ordersRes, sessionsRes, profileRes, prefsRes]) => {
        if (!active) return;
        if (cartRes.status === 401 || ordersRes.status === 401) {
          router.push("/login");
          return;
        }
        if (cartRes.ok) {
          const c = (await cartRes.json()) as { cart: CartSidebarData };
          if (active) setCart(c.cart);
        }
        if (ordersRes.ok) {
          const o = (await ordersRes.json()) as { orders: OrderPanelItem[] };
          if (active) setOrders(o.orders);
        }
        if (sessionsRes.ok) {
          const s = (await sessionsRes.json()) as { sessions: SessionSummary[] };
          if (active) setSessions(s.sessions);
        }
        if (profileRes.ok) {
          const p = (await profileRes.json()) as { user: ProfileSummary };
          if (active) setProfile(p.user);
        }
        if (prefsRes && prefsRes.ok) {
          const prefJson = (await prefsRes.json()) as {
            preferences?: { favoriteDishes?: FavoriteDishShortcut[] };
          };
          if (active) {
            setFavoriteDishes(
              (prefJson.preferences?.favoriteDishes ?? []).filter(
                (d) => d.safeForUser && d.restaurantIsOpen,
              ),
            );
          }
        }
      })
      .catch(() => {
        // Non-fatal initial load error
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const activeOrder = useMemo(
    () => orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED") ?? null,
    [orders],
  );
  const activeOrderId = activeOrder?.orderId ?? null;

  useEffect(() => {
    if (!activeOrderId || typeof EventSource === "undefined") {
      return;
    }

    let active = true;
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const reconnect = () => {
      if (!active) return;
      source?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 1500);
    };
    const connect = () => {
      if (!active) return;
      source = new EventSource(`/api/orders/${encodeURIComponent(activeOrderId)}/stream`);
      source.addEventListener("order", (evt) => {
        if (!active) return;
        const parsed = JSON.parse((evt as MessageEvent).data) as { order?: OrderPanelItem };
        const updated = parsed.order;
        if (!updated) return;
        setOrders((prev) => prev.map((o) => (o.orderId === updated.orderId ? updated : o)));
        if (updated.status === "DELIVERED" || updated.status === "CANCELLED") {
          source?.close();
        }
      });
      source.addEventListener("heartbeat", (evt) => {
        if (!active) return;
        const heartbeat = JSON.parse((evt as MessageEvent).data) as { remainingMinutes?: number };
        setOrders((prev) => {
          const current = prev.find((order) => order.orderId === activeOrderId);
          if (!current || current.remainingMinutes === heartbeat.remainingMinutes) return prev;
          return prev.map((order) =>
            order.orderId === activeOrderId
              ? { ...order, remainingMinutes: heartbeat.remainingMinutes }
              : order,
          );
        });
      });
      source.addEventListener("reconnect", reconnect);
      source.onerror = reconnect;
    };

    connect();
    return () => {
      active = false;
      source?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [activeOrderId]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
      }),
    [],
  );

  const { messages, sendMessage, regenerate, status, error, stop, clearError, setMessages } =
    useChat({
      transport,
      onData: (part) => {
        if (part.type === "data-session" && part.data && typeof part.data === "object") {
          const d = part.data as { conversationId?: string; state?: string };
          if (d.conversationId) setSessionId(d.conversationId);
          if (d.state) setConversationState(d.state);
        } else if (
          part.type === "data-observability" &&
          part.data &&
          typeof part.data === "object"
        ) {
          const obs = part.data as { stateAfter?: string };
          if (obs.stateAfter) setConversationState(obs.stateAfter);
          void refreshSidebar();
        }
      },
      onFinish: ({ message }) => {
        for (const part of message.parts) {
          if (isToolUIPart(part)) {
            const toolName = part.type.replace(/^tool-/, "");
            if (toolName === "preview_order" && "output" in part) {
              const extracted = extractOrderPreviewFromToolOutput(part.output);
              if (extracted) {
                setActivePreview(extracted);
                setStaleNotice(null);
              }
            } else if (
              ["add_to_cart", "update_cart_item", "remove_from_cart", "replace_cart_item"].includes(
                toolName,
              )
            ) {
              setActivePreview(null);
            }
          }
        }
      },
    });

  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (!autoSpeak || status !== "ready" || messages.length === 0) {
      return;
    }
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");
    if (!latestAssistant || lastSpokenMessageIdRef.current === latestAssistant.id) {
      return;
    }
    const text = latestAssistant.parts
      .filter((p): p is { type: "text"; text: string } => p.type === "text" && Boolean(p.text))
      .map((p) => p.text)
      .join(" ");
    const cleaned = stripMarkdownForSpeech(text);
    if (!cleaned) {
      return;
    }
    lastSpokenMessageIdRef.current = latestAssistant.id;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = /[\u0900-\u097F]/.test(cleaned) ? "hi-IN" : voiceLanguage;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, [autoSpeak, status, messages, voiceLanguage]);

  const displayedStarterPrompts = useMemo(() => {
    if (!mealContext) {
      return STARTER_PROMPTS;
    }
    return [...new Set([...mealContext.starterPrompts, ...STARTER_PROMPTS])].slice(0, 4);
  }, [mealContext]);

  async function submitPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isBusy) return;
    clearError();
    setActionFeedback(null);
    await sendMessage({ text: trimmed }, { body: sessionId ? { sessionId } : {} });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    setInput("");
    await submitPrompt(trimmed);
  }

  async function handleAddDishFromCard(dishId: string) {
    setActionFeedback(null);
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId, quantity: 1 }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setActionFeedback(json.error?.message ?? "Could not add dish to cart.");
      return;
    }
    if (activePreview) {
      setStaleNotice("Cart updated — previous order preview was invalidated.");
      setActivePreview(null);
    }
    setActionFeedback(`Added dish ${dishId} to cart.`);
    await refreshSidebar();
  }

  async function loadSession(id: string) {
    const res = await fetch(`/api/chat/sessions/${encodeURIComponent(id)}`);
    if (!res.ok) return;
    const json = (await res.json()) as {
      session: {
        id: string;
        state: string;
        messages: Array<{ id: string; role: "user" | "assistant"; content: string }>;
      };
    };
    setSessionId(json.session.id);
    setConversationState(json.session.state);
    setActivePreview(null);
    setMessages(
      json.session.messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          id: m.id,
          role: m.role,
          parts: [{ type: "text" as const, text: m.content }],
        })),
    );
    setMobileHistoryOpen(false);
  }

  function startNewConversation() {
    setSessionId(undefined);
    setConversationState("DISCOVERY");
    setActivePreview(null);
    setStaleNotice(null);
    setMessages([]);
    setMobileHistoryOpen(false);
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-full flex-col bg-[#FCF9F2]">
        <AppNav authenticated />
        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-6 py-16 text-sm text-[#78716C]">
          Verifying session...
        </main>
      </div>
    );
  }

  const historyRailContent = (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-bold tracking-wide text-[#57534E] uppercase">Conversations</h2>
        <button
          type="button"
          onClick={startNewConversation}
          className="rounded-lg bg-[#EA580C] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#C2410C]"
        >
          + New
        </button>
      </div>

      {sessions.length === 0 ? (
        <p className="text-xs text-[#78716C]">No saved sessions yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {sessions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => loadSession(s.id)}
                className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition ${
                  sessionId === s.id
                    ? "border-[#EA580C] bg-orange-50 text-[#1C1917]"
                    : "border-[#E6DCCB] bg-[#FFFDF9] text-[#44403C] hover:bg-[#F5EFE3]"
                }`}
              >
                <div className="truncate font-semibold">{s.title}</div>
                <div className="mt-0.5 font-mono text-[10px] text-[#78716C]">{s.state}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="flex min-h-full flex-col bg-[#FAF6EE]">
      <AppNav
        authenticated
        rightSlot={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              className="rounded-full border border-[#D8CCB5] bg-white px-3 py-1.5 text-xs font-semibold text-[#191614] xl:hidden"
            >
              History
            </button>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="rounded-full bg-[#E8520E] px-3 py-1.5 text-xs font-semibold text-white lg:hidden"
            >
              Cart ({cart?.totalQuantity ?? 0})
            </button>
          </div>
        }
      />

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_340px] xl:grid-cols-[240px_1fr_340px]">
        <aside
          aria-label="Conversation history"
          className="hidden rounded-3xl border border-[#E7DEC9] bg-white p-4 xl:block"
        >
          {historyRailContent}
        </aside>

        <section
          aria-label="Genie chat workspace"
          className="flex flex-col overflow-hidden rounded-3xl border border-[#E7DEC9] bg-white shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DEC9] bg-[#F4EDE0]/60 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-base font-semibold text-[#191614]">
                Genie Assistant
              </span>
              <span
                data-testid="conversation-state"
                className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#157347]"
              >
                {conversationState}
              </span>
            </div>
            {profile && (
              <span className="font-mono text-[11px] text-[#5A534C]">
                {profile.city} · {profile.diet}
                {profile.allergens.length > 0 ? ` · no ${profile.allergens.join(",")}` : ""}
              </span>
            )}
          </div>

          {mealContext && (
            <div
              data-testid="meal-time-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DEC9] bg-[#FAF6EE] px-4 py-1.5 text-[11px] text-[#5A534C]"
            >
              <span>
                <strong className="text-[#C74108]">{mealContext.label}</strong> ·{" "}
                {mealContext.suggestionHint}
              </span>
              <span className="font-mono text-[10px] text-[#5A534C]/80">Local time</span>
            </div>
          )}

          {activeOrder && (
            <div
              data-testid="chat-live-order-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DEC9] bg-[#F4EDE0]/70 px-4 py-2 text-xs"
            >
              <span className="font-medium text-[#191614]">
                Live Order · <strong>{activeOrder.restaurant.name}</strong> ·{" "}
                <span className="font-mono font-bold text-[#157347]">{activeOrder.status}</span> ·
                ETA {activeOrder.remainingMinutes ?? activeOrder.etaMinutes}m
              </span>
              <Link
                href={`/orders/${activeOrder.orderId}`}
                className="font-semibold text-[#E8520E] hover:underline"
              >
                Track Live →
              </Link>
            </div>
          )}

          <div
            className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5"
            style={{ minHeight: "440px" }}
          >
            {messages.length === 0 && (
              <div className="space-y-4 rounded-3xl border border-dashed border-[#D8CCB5] bg-[#FAF6EE] p-5">
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#191614]">
                    What are you craving today?
                  </h1>
                  <p className="mt-1 text-xs leading-5 text-[#5A534C]">
                    Genie searches restaurants via /mcp, checks your dietary and allergen limits,
                    edits quantities cleanly, and always asks before placing an order.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {displayedStarterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitPrompt(prompt)}
                      className="rounded-2xl border border-[#E7DEC9] bg-white px-3.5 py-2.5 text-left text-xs font-medium text-[#191614] transition hover:border-[#E8520E] hover:bg-orange-50/40"
                    >
                      “{prompt}”
                    </button>
                  ))}
                </div>

                {favoriteDishes.length > 0 && (
                  <div
                    data-testid="your-usual-section"
                    className="space-y-2 border-t border-[#E6DCCB] pt-3"
                  >
                    <div className="text-[11px] font-bold tracking-wide text-[#57534E] uppercase">
                      Your Usual (From Past Orders)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {favoriteDishes.slice(0, 3).map((fav) => (
                        <button
                          key={fav.dishId}
                          type="button"
                          onClick={() => handleAddDishFromCard(fav.dishId)}
                          className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-[#C2410C] transition hover:bg-orange-100"
                        >
                          + {fav.name} · ₹{fav.priceInr}
                          {fav.priceChanged && fav.lastPaidPriceInr !== undefined
                            ? ` (was ₹${fav.lastPaidPriceInr})`
                            : ""}{" "}
                          ({fav.orderCount}x)
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 rounded-2xl px-4 py-3 text-sm ${
                  msg.role === "user"
                    ? "ml-auto max-w-[85%] bg-[#1C1917] text-white shadow-2xs"
                    : "mr-auto max-w-[94%] border border-[#E6DCCB] bg-white text-[#1C1917] shadow-2xs"
                }`}
              >
                <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase">
                  {msg.role === "assistant" && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EA580C]" aria-hidden="true" />
                  )}
                  <span className={msg.role === "user" ? "text-white/70" : "text-[#C2410C]"}>
                    {msg.role === "user" ? "You" : "Genie"}
                  </span>
                </div>
                {msg.parts.map((part, idx) => {
                  if (part.type === "text") {
                    if (msg.role === "assistant") {
                      return <SafeChatMarkdown key={idx} content={part.text} />;
                    }
                    return (
                      <div key={idx} className="leading-6 whitespace-pre-wrap">
                        {part.text}
                      </div>
                    );
                  }
                  if (isToolUIPart(part)) {
                    const toolName = part.type.replace(/^tool-/, "");
                    const toolState = "state" in part ? part.state : "called";
                    const summary =
                      "output" in part ? summarizeRedactedToolOutput(toolName, part.output) : null;
                    return (
                      <div
                        key={idx}
                        data-testid="tool-trace-item"
                        className="rounded-xl border border-[#E6DCCB] bg-white px-3 py-2 text-xs text-[#292524]"
                      >
                        <div className="flex items-center justify-between gap-2 font-mono">
                          <span className="font-bold text-[#EA580C]">MCP · {toolName}</span>
                          <span className="rounded bg-[#F5EFE3] px-1.5 py-0.5 text-[10px] text-[#57534E] uppercase">
                            {toolState}
                          </span>
                        </div>
                        {summary && <p className="mt-1 text-[11px] text-[#57534E]">{summary}</p>}
                        {"output" in part && (
                          <ChatRecommendationCards
                            toolName={toolName}
                            output={part.output}
                            onAddDish={handleAddDishFromCard}
                          />
                        )}
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            ))}

            {activePreview && (
              <OrderConfirmationCard
                preview={activePreview}
                onSuccess={async (orderId) => {
                  setActivePreview(null);
                  setConversationState("ORDER_PLACED");
                  await refreshSidebar();
                  router.push(`/orders/${orderId}`);
                }}
                onCancel={() => {
                  setActivePreview(null);
                  setConversationState("CART_READY");
                }}
              />
            )}

            {actionFeedback && (
              <div className="rounded-xl border border-[#E6DCCB] bg-[#F5EFE3] px-3 py-2 text-xs text-[#292524]">
                {actionFeedback}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
              >
                <span>{error.message || "Chat request failed. Provider may be unavailable."}</span>
                <button
                  type="button"
                  onClick={() => regenerate({ body: sessionId ? { sessionId } : {} })}
                  className="rounded-lg bg-red-700 px-3 py-1 font-semibold text-white hover:bg-red-800"
                >
                  Retry
                </button>
              </div>
            )}
          </div>

          <VoiceControls
            language={voiceLanguage}
            onLanguageChange={setVoiceLanguage}
            onTranscript={(text) =>
              setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text))
            }
            autoSpeak={autoSpeak}
            onAutoSpeakChange={setAutoSpeak}
            speaking={speaking}
            onStopSpeaking={stopSpeaking}
            disabled={isBusy}
          />

          <form
            onSubmit={handleSubmit}
            className="flex flex-wrap gap-2 border-t border-[#E6DCCB] bg-[#FFFDF9] p-4"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Message Genie"
              placeholder="Ask Genie to find dishes, edit your cart, or confirm an order..."
              className="min-w-0 flex-1 rounded-xl border border-[#D6CBB8] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
            />
            {isBusy ? (
              <button
                type="button"
                onClick={stop}
                className="rounded-xl border border-[#D6CBB8] bg-white px-4 py-2 text-sm font-semibold text-[#1C1917] hover:bg-[#F5EFE3]"
              >
                Stop
              </button>
            ) : (
              <div className="flex gap-2">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => regenerate({ body: sessionId ? { sessionId } : {} })}
                    className="rounded-xl border border-[#D6CBB8] bg-white px-3 py-2 text-xs font-semibold text-[#44403C] hover:bg-[#F5EFE3]"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="rounded-xl bg-[#EA580C] px-5 py-2 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            )}
          </form>
        </section>

        <aside className="hidden flex-col gap-4 lg:flex">
          <CartSidebar
            cart={cart}
            staleNotice={staleNotice}
            onCartUpdated={async () => {
              setStaleNotice(null);
              await refreshSidebar();
            }}
            onOrderPlaced={(orderId) => router.push(`/orders/${orderId}`)}
          />

          <div className="rounded-2xl border border-[#E6DCCB] bg-[#FFFDF9] p-4 shadow-xs">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#1C1917]">Recent Orders</h2>
              <Link href="/orders" className="text-xs font-semibold text-[#EA580C] hover:underline">
                View all
              </Link>
            </div>
            {orders.length === 0 ? (
              <p className="text-xs text-[#78716C]">No orders placed yet.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {orders.map((order) => (
                  <li key={order.orderId}>
                    <Link
                      href={`/orders/${order.orderId}`}
                      className="flex items-center justify-between rounded-xl border border-[#E6DCCB] bg-white px-3 py-2 hover:bg-[#F5EFE3]"
                    >
                      <div>
                        <div className="font-semibold text-[#1C1917]">{order.restaurant.name}</div>
                        <div className="font-mono text-[10px] text-[#78716C]">
                          {order.status} · ETA {order.etaMinutes}m
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#1C1917]">₹{order.totalInr}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </main>

      {mobileHistoryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Conversation history drawer"
          className="fixed inset-0 z-50 flex justify-start bg-black/40 xl:hidden"
        >
          <div className="flex h-full w-full max-w-xs flex-col gap-4 overflow-y-auto bg-[#FCF9F2] p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">History</span>
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(false)}
                className="rounded-lg border border-[#D6CBB8] bg-white px-3 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            {historyRailContent}
          </div>
        </div>
      )}

      {mobileCartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile cart drawer"
          className="fixed inset-0 z-50 flex justify-end bg-black/40 lg:hidden"
        >
          <div className="flex h-full w-full max-w-sm flex-col gap-3 overflow-y-auto bg-[#FCF9F2] p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Your Cart</span>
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
              staleNotice={staleNotice}
              onCartUpdated={async () => {
                setStaleNotice(null);
                await refreshSidebar();
              }}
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
