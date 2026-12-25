"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart } from "ai";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AppNav } from "@/components/AppNav";
import { ChatDrawer } from "@/components/ChatDrawer";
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

const STATE_LABELS: Record<string, string> = {
  DISCOVERY: "Ready to help",
  CART_READY: "Cart ready",
  AWAITING_CONFIRMATION: "Ready for review",
  AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT: "Extra confirmation needed",
  ORDER_PLACED: "Order placed",
};
const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Finding restaurants",
  get_menu: "Checking the menu",
  add_to_cart: "Adding your meal",
  view_cart: "Checking your cart",
  update_cart_item: "Updating quantity",
  remove_from_cart: "Removing an item",
  replace_cart_item: "Swapping your dish",
  preview_order: "Reviewing your order",
  place_order: "Placing your order",
  track_order: "Checking delivery",
  list_orders: "Finding your orders",
  cancel_order: "Cancelling your order",
};
function signInPath() {
  const next = window.location.pathname + window.location.search;
  return next === "/chat" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
}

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
  const conversationRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);
  const lastSubmittedTextRef = useRef("");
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
        router.push(signInPath());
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
          router.push(signInPath());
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
      onError: () => setInput((current) => current || lastSubmittedTextRef.current),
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
    const panel = conversationRef.current;
    if (panel && followLatestRef.current) panel.scrollTop = panel.scrollHeight;
  }, [messages, activePreview, isBusy]);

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
    lastSubmittedTextRef.current = trimmed;
    followLatestRef.current = true;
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
    setActionFeedback("Added to your cart.");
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
        <h2 className="text-sm font-semibold text-[#5A534C]">Conversations</h2>
        <button type="button" onClick={startNewConversation} className="button-primary px-3">
          + New
        </button>
      </div>

      {sessions.length === 0 ? (
        <p className="text-sm text-[#78716C]">No saved sessions yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {sessions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => loadSession(s.id)}
                className={`w-full rounded-xl border px-3 py-3 text-left text-sm transition-colors ${
                  sessionId === s.id
                    ? "border-[#EA580C] bg-orange-50 text-[#1C1917]"
                    : "border-[#E6DCCB] bg-[#FFFDF9] text-[#44403C] hover:bg-[#F5EFE3]"
                }`}
              >
                <div className="truncate font-semibold">{s.title}</div>
                <div className="mt-1 text-[13px] text-[#5A534C]">
                  {STATE_LABELS[s.state] ?? "Conversation"}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-[#FAF6EE]">
      <AppNav
        authenticated
        rightSlot={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileHistoryOpen(true)}
              className="button-secondary h-11 w-11 p-0 xl:hidden"
              aria-label="History"
              title="Conversation history"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                className="h-5 w-5"
              >
                <path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="button-primary px-3 lg:hidden"
            >
              {cart ? `Cart (${cart.totalQuantity})` : "Cart"}
            </button>
          </div>
        }
      />

      <main className="mx-auto grid min-h-0 w-full max-w-[1440px] flex-1 gap-4 px-3 py-3 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:py-5 xl:grid-cols-[200px_minmax(0,1fr)_340px]">
        <aside
          aria-label="Conversation history"
          className="hidden min-h-0 overflow-y-auto overscroll-contain rounded-2xl border border-[#E7DEC9] bg-white p-4 xl:block"
        >
          {historyRailContent}
        </aside>

        <section
          aria-label="Genie chat workspace"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E7DEC9] bg-white"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DEC9] bg-white px-4 py-4 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-xl font-semibold text-[#191614]">Genie</span>
              <span
                data-testid="conversation-state"
                className="text-[13px] font-medium text-[#157347]"
              >
                {isBusy
                  ? "Working on your request…"
                  : (STATE_LABELS[conversationState] ?? "Ready to help")}
              </span>
            </div>
            {profile && (
              <span className="text-[13px] text-[#5A534C]">
                {profile.city} · {profile.diet === "veg" ? "Vegetarian" : profile.diet}
                {profile.allergens.length > 0 ? ` · no ${profile.allergens.join(",")}` : ""}
              </span>
            )}
          </div>

          {mealContext && (
            <div
              data-testid="meal-time-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DEC9] bg-[#FAF6EE] px-4 py-2 text-[13px] leading-5 text-[#5A534C] sm:px-6"
            >
              <span>
                <strong className="text-[#C74108]">{mealContext.label}</strong> ·{" "}
                {mealContext.suggestionHint}
              </span>
            </div>
          )}

          {activeOrder && (
            <div
              data-testid="chat-live-order-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DEC9] bg-[#F4EDE0]/70 px-4 py-2 text-sm"
            >
              <span className="font-medium text-[#191614]">
                Live Order · <strong>{activeOrder.restaurant.name}</strong> ·{" "}
                <span className="font-semibold text-[#157347]">
                  {activeOrder.status.toLowerCase().replaceAll("_", " ")}
                </span>{" "}
                · ETA {activeOrder.remainingMinutes ?? activeOrder.etaMinutes}m
              </span>
              <Link
                href={`/orders/${activeOrder.orderId}`}
                className="text-action font-semibold hover:underline"
              >
                Track order
              </Link>
            </div>
          )}

          <div
            ref={conversationRef}
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            aria-relevant="additions"
            onScroll={(event) => {
              const panel = event.currentTarget;
              followLatestRef.current =
                panel.scrollHeight - panel.scrollTop - panel.clientHeight < 80;
            }}
            className="relative min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-6"
          >
            {messages.length === 0 && (
              <div className="space-y-5 py-3 sm:py-6">
                <div>
                  <h1 className="font-display text-3xl leading-tight font-semibold text-[#191614]">
                    What are you craving today?
                  </h1>
                  <p className="mt-3 text-base leading-7 text-[#5A534C]">
                    Tell me what sounds good. We’ll find your meal and review it together.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {displayedStarterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => submitPrompt(prompt)}
                      className="hover:border-action min-h-14 rounded-xl border border-[#E7DEC9] bg-[#FAF6EE] px-4 py-3 text-left text-sm leading-6 font-medium text-[#191614] transition-colors hover:bg-[#F4EDE0]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>

                {favoriteDishes.length > 0 && (
                  <div
                    data-testid="your-usual-section"
                    className="space-y-2 border-t border-[#E6DCCB] pt-3"
                  >
                    <div className="text-sm font-semibold text-[#5A534C]">Your usual</div>
                    <div className="flex flex-wrap gap-2">
                      {favoriteDishes.slice(0, 3).map((fav) => (
                        <button
                          key={fav.dishId}
                          type="button"
                          onClick={() => handleAddDishFromCard(fav.dishId)}
                          className="min-h-11 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-semibold text-[#C2410C] transition hover:bg-orange-100"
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
                className={`flex min-w-0 flex-col gap-2 rounded-2xl px-4 py-4 text-base break-words ${
                  msg.role === "user"
                    ? "ml-auto max-w-[92%] bg-[#1C1917] text-white shadow-2xs"
                    : "mr-auto max-w-full border border-[#E6DCCB] bg-white text-[#1C1917] shadow-2xs"
                }`}
              >
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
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
                        className="rounded-xl border border-[#E6DCCB] bg-white px-3 py-2 text-sm text-[#292524]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="font-semibold text-[#5A534C]">
                            {TOOL_LABELS[toolName] ?? "Updating your request"}
                          </span>
                          <span className="text-[13px] text-[#157347]">
                            {toolState === "output-available"
                              ? "Done"
                              : toolState === "output-error"
                                ? "Needs attention"
                                : "In progress"}
                          </span>
                        </div>
                        {summary && (
                          <p className="mt-2 text-sm leading-6 text-[#5A534C]">{summary}</p>
                        )}
                        <details className="mt-2 text-[13px] text-[#5A534C]">
                          <summary>Tool details</summary>
                          <code className="mt-1 block break-all">
                            {toolName} · {toolState}
                          </code>
                        </details>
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
                key={activePreview.confirmationId}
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
              <div className="rounded-xl border border-[#E6DCCB] bg-[#F5EFE3] px-3 py-2 text-sm text-[#292524]">
                {actionFeedback}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                <span>Genie couldn’t respond. Your message is saved below.</span>
                <button
                  type="button"
                  onClick={() => {
                    setInput((current) =>
                      current === lastSubmittedTextRef.current ? "" : current,
                    );
                    void regenerate({ body: sessionId ? { sessionId } : {} });
                  }}
                  className="button-primary bg-red-700 hover:bg-red-800"
                >
                  Retry
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-t border-[#E7DEC9] bg-white px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5"
          >
            <div className="focus-within:border-action focus-within:ring-action rounded-2xl border border-[#8A7F6D] bg-white focus-within:ring-1">
              <label htmlFor="genie-message" className="sr-only">
                Message Genie
              </label>
              <textarea
                id="genie-message"
                value={input}
                rows={2}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key !== "Enter" ||
                    event.shiftKey ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  if (
                    event.nativeEvent.isComposing ||
                    event.nativeEvent.keyCode === 229 ||
                    event.repeat
                  )
                    return;
                  event.currentTarget.form?.requestSubmit();
                }}
                placeholder="What would you like to eat?"
                className="block w-full resize-none rounded-t-2xl bg-transparent px-4 pt-3 text-base leading-6 text-[#191614] outline-none"
              />
              <div className="flex items-center justify-between gap-3 px-3 pt-2 pb-3">
                <span className="text-[13px] text-[#5A534C]">
                  {isBusy ? "Genie is on it…" : "Review before you order"}
                </span>
                <button
                  type={isBusy ? "button" : "submit"}
                  onClick={isBusy ? () => stop() : undefined}
                  disabled={!isBusy && !input.trim()}
                  className={isBusy ? "button-secondary" : "button-primary"}
                >
                  {isBusy ? "Stop" : "Send"}
                </button>
              </div>
              <VoiceControls
                language={voiceLanguage}
                onLanguageChange={setVoiceLanguage}
                onTranscript={(text) =>
                  setInput((previous) => (previous.trim() ? `${previous.trim()} ${text}` : text))
                }
                autoSpeak={autoSpeak}
                onAutoSpeakChange={setAutoSpeak}
                speaking={speaking}
                onStopSpeaking={stopSpeaking}
                disabled={isBusy}
              />
            </div>
          </form>
        </section>

        <aside className="hidden min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain lg:flex">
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
              <h2 className="text-sm font-bold text-[#1C1917]">Recent orders</h2>
              <Link href="/orders" className="text-action text-sm font-semibold hover:underline">
                View all
              </Link>
            </div>
            {orders.length === 0 ? (
              <p className="text-sm text-[#78716C]">No orders placed yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {orders.map((order) => (
                  <li key={order.orderId}>
                    <Link
                      href={`/orders/${order.orderId}`}
                      className="flex items-center justify-between rounded-xl border border-[#E6DCCB] bg-white px-3 py-2 hover:bg-[#F5EFE3]"
                    >
                      <div>
                        <div className="font-semibold text-[#1C1917]">{order.restaurant.name}</div>
                        <div className="text-[13px] text-[#5A534C]">
                          {order.status.toLowerCase().replaceAll("_", " ")} · ETA {order.etaMinutes}
                          m
                        </div>
                      </div>
                      <span className="font-semibold text-[#191614] tabular-nums">
                        ₹{order.totalInr}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </main>

      {mobileHistoryOpen && (
        <ChatDrawer
          label="Conversation history drawer"
          title="Conversations"
          onClose={() => setMobileHistoryOpen(false)}
        >
          {historyRailContent}
        </ChatDrawer>
      )}
      {mobileCartOpen && (
        <ChatDrawer
          label="Mobile cart drawer"
          title="Your cart"
          onClose={() => setMobileCartOpen(false)}
        >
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
        </ChatDrawer>
      )}
    </div>
  );
}
