"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, isToolUIPart } from "ai";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { ConversationSidebar, type SessionSummary } from "./ConversationSidebar";
import { WorkspaceRefreshContext } from "./WorkspaceContext";
import styles from "./chat.module.css";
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
import { VoiceControls, stripMarkdownForSpeech } from "@/components/VoiceControls";
import { ThemeToggle } from "@/components/ThemeToggle";
import { replySpeechLanguage } from "@/lib/voice";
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

interface ProfileSummary {
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
}

const MEAL_COPY = {
  breakfast: { heading: "What’s for breakfast?", label: "Breakfast ideas" },
  lunch: { heading: "What sounds good for lunch?", label: "Lunch ideas" },
  evening_snack: { heading: "A little something to snack on?", label: "Snack ideas" },
  dinner: { heading: "What sounds good for dinner?", label: "Dinner ideas" },
  late_night: { heading: "A late-night craving?", label: "Late-night bites" },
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

export default function ChatWorkspace({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const isChat = pathname === "/chat";
  const panelTitle = pathname.startsWith("/discover")
    ? "Discover meals"
    : pathname.startsWith("/group")
      ? "Group orders"
      : pathname.startsWith("/orders")
        ? "Orders"
        : "Profile & preferences";
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [cart, setCart] = useState<CartSidebarData | null>(null);
  const [orders, setOrders] = useState<OrderPanelItem[]>([]);
  const [favoriteDishes, setFavoriteDishes] = useState<FavoriteDishShortcut[]>([]);
  const [activePreview, setActivePreview] = useState<OrderPreviewSnapshot | null>(null);
  const [addingDish, setAddingDish] = useState(false);
  const addingDishRef = useRef(false);
  const previewRef = useRef(activePreview);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [speechLanguage, setSpeechLanguage] = useState("en-IN");
  const [voiceSessionKey, setVoiceSessionKey] = useState(0);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [mealContext, setMealContext] = useState<MealTimeContext | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const conversationRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const followLatestRef = useRef(true);
  const scrollSizeRef = useRef({ height: 0, viewport: 0 });
  const lastSubmittedTextRef = useRef("");
  const lastSpokenMessageIdRef = useRef<string | null>(null);
  const previousPathRef = useRef(pathname);

  useLayoutEffect(() => {
    previewRef.current = activePreview;
  }, [activePreview]);

  useLayoutEffect(() => {
    const textarea = composerRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
    }
  }, [input, authChecked, isChat]);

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
    const previewAtRequest = previewRef.current;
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
          setActivePreview((current) => (current === previewAtRequest ? null : current));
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
    if (previousPathRef.current !== pathname) {
      previousPathRef.current = pathname;
      void refreshSidebar();
    }
  }, [pathname, refreshSidebar]);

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
        }
      },
      onFinish: ({ message, isAbort }) => {
        let preview: OrderPreviewSnapshot | null = null;
        let cartChanged = false;
        let previewFailed = false;
        let placed = false;
        for (const part of message.parts) {
          if (isToolUIPart(part)) {
            const toolName = part.type.replace(/^tool-/, "");
            if (part.state !== "output-available") continue;
            const outputError = "output" in part && (part.output as { isError?: boolean })?.isError;
            if (toolName === "preview_order" && "output" in part) {
              preview = extractOrderPreviewFromToolOutput(part.output);
              previewFailed = !preview;
            } else if (
              ["add_to_cart", "update_cart_item", "remove_from_cart", "replace_cart_item"].includes(
                toolName,
              )
            ) {
              if (outputError) continue;
              cartChanged = true;
              preview = null;
              previewFailed = false;
            } else if (toolName === "place_order" && !outputError) {
              placed = true;
              preview = null;
            }
          }
        }
        if (preview) {
          setActivePreview(preview);
          setStaleNotice(null);
        } else if (cartChanged) {
          setActivePreview(null);
          // A provider interruption after a successful cart edit must not strand checkout.
          if (!isAbort && !previewFailed && !placed) {
            void reviewCart();
            return;
          }
        }
        void refreshSidebar();
      },
    });

  const isBusy = status === "submitted" || status === "streaming";

  const scrollToLatest = useCallback(() => {
    const panel = conversationRef.current;
    if (!panel) return;
    followLatestRef.current = true;
    scrollSizeRef.current = { height: panel.scrollHeight, viewport: panel.clientHeight };
    panel.scrollTop = panel.scrollHeight;
    setShowJumpToLatest(false);
  }, []);

  useLayoutEffect(() => {
    if (isChat && followLatestRef.current) scrollToLatest();
  }, [messages, activePreview, isBusy, isChat, scrollToLatest]);

  useLayoutEffect(() => {
    const panel = conversationRef.current;
    const content = messagesRef.current;
    if (!isChat || !panel || !content) return;
    const observer = new ResizeObserver(() => {
      if (followLatestRef.current) scrollToLatest();
      scrollSizeRef.current = { height: panel.scrollHeight, viewport: panel.clientHeight };
    });
    observer.observe(content);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [isChat, authChecked, scrollToLatest]);

  useEffect(() => {
    if (isChat) return;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    const reset = requestAnimationFrame(() => setSpeaking(false));
    return () => cancelAnimationFrame(reset);
  }, [isChat]);

  useEffect(() => {
    if (!isChat || !autoSpeak || status !== "ready" || messages.length === 0) {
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
    utterance.lang = replySpeechLanguage(cleaned, speechLanguage);
    const voices = window.speechSynthesis.getVoices();
    const voice =
      voices.find((voice) => voice.lang === utterance.lang) ??
      voices.find((voice) => voice.lang.split("-")[0] === utterance.lang.split("-")[0]);
    if (voice) utterance.voice = voice;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, [autoSpeak, status, messages, speechLanguage, isChat]);

  function changeVoiceReplies(enabled: boolean) {
    stopSpeaking();
    lastSpokenMessageIdRef.current =
      [...messages].reverse().find((message) => message.role === "assistant")?.id ?? null;
    setAutoSpeak(enabled);
  }

  const mealCopy = mealContext ? MEAL_COPY[mealContext.period] : null;
  const displayedStarterPrompts = [
    { label: "Under ₹300", prompt: "Find me something spicy under ₹300 within 30 min" },
    {
      label: mealCopy?.label ?? "Meal ideas",
      prompt: mealContext?.starterPrompts[0] ?? "Show safe meal options in my city",
    },
    { label: "Track an order", prompt: "Track my latest order" },
  ];

  async function submitPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed || isBusy || addingDishRef.current) return;
    lastSubmittedTextRef.current = trimmed;
    followLatestRef.current = true;
    setShowJumpToLatest(false);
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
    if (addingDishRef.current || isBusy) return;
    addingDishRef.current = true;
    setAddingDish(true);
    setActionFeedback(null);
    try {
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
      setActivePreview(null);
      await reviewCart();
    } catch {
      setActionFeedback("Could not finish updating your cart. Check your cart before retrying.");
      await refreshSidebar();
    } finally {
      addingDishRef.current = false;
      setAddingDish(false);
    }
  }

  async function reviewCart() {
    try {
      const previewRes = await fetch("/api/orders/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const previewJson = (await previewRes.json()) as {
        preview?: OrderPreviewSnapshot;
        error?: { message?: string };
      };
      await refreshSidebar();
      if (previewRes.ok && previewJson.preview) {
        setStaleNotice(null);
        setActivePreview(previewJson.preview);
      } else {
        setActionFeedback(
          previewJson.error?.message ?? "Added to your cart. Open the cart to review your order.",
        );
      }
    } catch {
      setActionFeedback("Your meal is in the cart. Open the cart to try reviewing it again.");
      await refreshSidebar();
    }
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
    clearError();
    stopSpeaking();
    lastSpokenMessageIdRef.current =
      [...json.session.messages].reverse().find((message) => message.role === "assistant")?.id ??
      null;
    setVoiceSessionKey((key) => key + 1);
    setSessionId(json.session.id);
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
    if (!isChat) router.push("/chat");
  }

  function startNewConversation() {
    clearError();
    stopSpeaking();
    setAutoSpeak(false);
    setVoiceSessionKey((key) => key + 1);
    lastSpokenMessageIdRef.current = null;
    setInput("");
    setActionFeedback(null);
    followLatestRef.current = true;
    setSessionId(undefined);
    setActivePreview(null);
    setStaleNotice(null);
    setMessages([]);
    setMobileHistoryOpen(false);
    if (!isChat) router.push("/chat");
  }

  if (!authChecked) {
    return (
      <main
        className={`${styles.shell} items-center justify-center text-sm text-[var(--workspace-muted)]`}
      >
        Opening Genie…
      </main>
    );
  }

  const sidebar = (
    <ConversationSidebar
      sessions={sessions}
      activeSessionId={isChat ? sessionId : undefined}
      onSelectSession={loadSession}
      onNewConversation={startNewConversation}
      busy={isBusy}
      onNavigate={() => setMobileHistoryOpen(false)}
    />
  );

  return (
    <WorkspaceRefreshContext.Provider value={refreshSidebar}>
      <div className={styles.shell} data-testid="workspace-shell">
        <aside
          id="conversation-sidebar"
          aria-label="Conversation history"
          className={`${styles.sidebar} ${sidebarCollapsed ? styles.collapsed : ""}`}
        >
          {sidebar}
        </aside>
        <main className={styles.main}>
          <header className={styles.header}>
            <div className={styles.headerGroup}>
              <button
                type="button"
                aria-label="Toggle sidebar"
                aria-controls="conversation-sidebar"
                aria-expanded={!sidebarCollapsed}
                onClick={() => setSidebarCollapsed((value) => !value)}
                className={`${styles.iconButton} ${styles.desktopToggle}`}
                title="Toggle sidebar"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M9 4v16" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="History"
                aria-expanded={mobileHistoryOpen}
                aria-haspopup="dialog"
                onClick={() => setMobileHistoryOpen(true)}
                className={`${styles.iconButton} ${styles.mobileToggle}`}
                title="Open sidebar"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <path d="M9 4v16" />
                </svg>
              </button>
              {isChat ? (
                <h1 className={styles.headerTitle}>Genie</h1>
              ) : (
                <Link
                  href="/chat"
                  className={styles.panelLink}
                  aria-label="Back to chat"
                  title="Back to chat"
                >
                  <span className={styles.backToChat} aria-hidden="true">
                    ←
                  </span>
                  <span className={styles.headerTitle} title={panelTitle}>
                    {panelTitle}
                  </span>
                </Link>
              )}
              <span role="status" className="sr-only">
                {isBusy ? "Genie is replying" : ""}
              </span>
            </div>
            <div className={`${styles.headerGroup} ${styles.headerActions}`}>
              <ThemeToggle />
              {profile && (
                <Link
                  href="/profile"
                  className={styles.location}
                  title="Change delivery city"
                  aria-label={`Delivery city: ${profile.city}`}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  >
                    <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 0 1 16 0Z" />
                    <circle cx="12" cy="10" r="2.5" />
                  </svg>
                  <span>{profile.city}</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                aria-haspopup="dialog"
                className={styles.cartButton}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <path d="M5 8h14l1 13H4L5 8ZM8 8V6a4 4 0 0 1 8 0v2" />
                </svg>
                {cart ? `Cart (${cart.totalQuantity})` : "Cart"}
              </button>
            </div>
          </header>
          {isChat && activeOrder && (
            <div data-testid="chat-live-order-banner" className={styles.orderStrip}>
              <Link
                href={`/orders/${activeOrder.orderId}`}
                className={styles.orderLink}
                title={`Track ${activeOrder.restaurant.name}`}
              >
                <span className={styles.orderName}>{activeOrder.restaurant.name}</span>
                <span className={styles.orderState}>
                  {activeOrder.status.toLowerCase().replaceAll("_", " ")}
                </span>
                <span className="shrink-0 tabular-nums">
                  {activeOrder.remainingMinutes ?? activeOrder.etaMinutes} min
                </span>
                <span aria-hidden="true">›</span>
              </Link>
            </div>
          )}
          <section
            hidden={!isChat}
            aria-label="Genie chat workspace"
            className={`${styles.body} ${messages.length === 0 ? styles.emptyBody : ""}`}
          >
            <div
              ref={conversationRef}
              role="log"
              aria-label="Conversation"
              aria-live="polite"
              aria-relevant="additions"
              onScroll={(event) => {
                const panel = event.currentTarget;
                const atBottom = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 40;
                const size = scrollSizeRef.current;
                if (atBottom) {
                  followLatestRef.current = true;
                  setShowJumpToLatest(false);
                } else if (
                  panel.scrollHeight === size.height &&
                  panel.clientHeight === size.viewport
                ) {
                  followLatestRef.current = false;
                  setShowJumpToLatest(true);
                }
                scrollSizeRef.current = {
                  height: panel.scrollHeight,
                  viewport: panel.clientHeight,
                };
              }}
              onWheel={(event) => {
                if (event.deltaY < 0) followLatestRef.current = false;
              }}
              onKeyDown={(event) => {
                if (["ArrowUp", "PageUp", "Home"].includes(event.key))
                  followLatestRef.current = false;
              }}
              className={styles.transcript}
            >
              <div ref={messagesRef} className={styles.messages}>
                {messages.length === 0 && (
                  <div className={styles.welcome}>
                    <h2 data-testid="meal-time-greeting" className="font-display">
                      {mealCopy?.heading ?? "What are you craving?"}
                    </h2>
                    <p>Find a meal that fits your mood.</p>
                  </div>
                )}
                {messages.map((msg) => (
                  <article
                    key={msg.id}
                    aria-label={msg.role === "user" ? "Your message" : "Genie response"}
                    data-testid={msg.role === "assistant" ? "assistant-message" : "user-message"}
                    className={`${styles.message} ${msg.role === "user" ? styles.user : styles.assistant}`}
                  >
                    {msg.parts.map((part, index) => {
                      if (part.type === "text")
                        return msg.role === "assistant" ? (
                          <SafeChatMarkdown key={index} content={part.text} />
                        ) : (
                          <p key={index} className="whitespace-pre-wrap">
                            {part.text}
                          </p>
                        );
                      if (!isToolUIPart(part)) return null;
                      const toolName = part.type.replace(/^tool-/, "");
                      const toolState = "state" in part ? part.state : "called";
                      const summary =
                        "output" in part
                          ? summarizeRedactedToolOutput(toolName, part.output)
                          : null;
                      return (
                        <div key={index} data-testid="tool-trace-item" className={styles.tool}>
                          <details>
                            <summary>
                              {TOOL_LABELS[toolName] ?? "Updating your request"} ·{" "}
                              {toolState === "output-available"
                                ? "Done"
                                : toolState === "output-error"
                                  ? "Needs attention"
                                  : "In progress"}
                            </summary>
                            <code>
                              {toolName} · {toolState}
                            </code>
                            {summary && <p>{summary}</p>}
                          </details>
                          {"output" in part && (
                            <ChatRecommendationCards
                              toolName={toolName}
                              output={part.output}
                              onAddDish={handleAddDishFromCard}
                              disabled={isBusy || addingDish}
                            />
                          )}
                        </div>
                      );
                    })}
                  </article>
                ))}
                {actionFeedback && (
                  <p role="status" className={styles.feedback}>
                    {actionFeedback}
                  </p>
                )}
                {error && (
                  <div role="alert" className={styles.error}>
                    <span>Genie couldn’t respond. Your message is saved below.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setInput((current) =>
                          current === lastSubmittedTextRef.current ? "" : current,
                        );
                        void regenerate({ body: sessionId ? { sessionId } : {} });
                      }}
                      className={styles.retry}
                    >
                      Retry
                    </button>
                  </div>
                )}
              </div>
            </div>
            {showJumpToLatest && (
              <div className={styles.jumpDock}>
                <button
                  type="button"
                  className={styles.jumpButton}
                  onClick={scrollToLatest}
                  aria-label="Jump to latest"
                  title="Jump to latest"
                >
                  <span aria-hidden="true">↓</span> Latest
                </button>
              </div>
            )}
            {messages.length === 0 && (
              <>
                {favoriteDishes.length > 0 && (
                  <div data-testid="your-usual-section" className={styles.usual}>
                    Your usual:
                    {favoriteDishes.slice(0, 2).map((dish) => (
                      <button
                        type="button"
                        key={dish.dishId}
                        disabled={isBusy}
                        onClick={() => handleAddDishFromCard(dish.dishId)}
                      >
                        {dish.name} · ₹{dish.priceInr}
                        {dish.priceChanged && dish.lastPaidPriceInr !== undefined
                          ? ` (was ₹${dish.lastPaidPriceInr})`
                          : ""}
                      </button>
                    ))}
                  </div>
                )}
                <div className={styles.starters} role="group" aria-label="Meal suggestions">
                  {displayedStarterPrompts.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={isBusy}
                      onClick={() => submitPrompt(item.prompt)}
                      className={styles.starter}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <form onSubmit={handleSubmit} className={styles.composerDock}>
              <div className={styles.composer}>
                <label htmlFor="genie-message" className="sr-only">
                  Message Genie
                </label>
                <textarea
                  ref={composerRef}
                  id="genie-message"
                  value={input}
                  rows={1}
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
                  placeholder="Ask Genie anything about your next meal…"
                  className={styles.textarea}
                />
                <div className={styles.composerToolbar}>
                  {isChat && (
                    <VoiceControls
                      key={voiceSessionKey}
                      onVoiceStart={() => changeVoiceReplies(true)}
                      onTranscript={(text, language) => {
                        setSpeechLanguage(language);
                        setInput((previous) =>
                          previous.trim() ? `${previous.trim()} ${text}` : text,
                        );
                      }}
                      autoSpeak={autoSpeak}
                      onAutoSpeakChange={changeVoiceReplies}
                      speaking={speaking}
                      onStopSpeaking={stopSpeaking}
                      disabled={isBusy}
                    />
                  )}
                  <button
                    type={isBusy ? "button" : "submit"}
                    onClick={isBusy ? () => stop() : undefined}
                    disabled={!isBusy && !input.trim()}
                    className={styles.send}
                    aria-label={isBusy ? "Stop" : "Send"}
                    title={isBusy ? "Stop response" : "Send message"}
                  >
                    {isBusy ? (
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="6" width="12" height="12" rx="2" />
                      </svg>
                    ) : (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 19V5m-6 6 6-6 6 6" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </section>
          {!isChat && (
            <div className={styles.panel} data-testid="workspace-content">
              {children}
            </div>
          )}
        </main>
        {mobileHistoryOpen && (
          <ChatDrawer
            side="left"
            label="Conversation history drawer"
            title="Conversations"
            onClose={() => setMobileHistoryOpen(false)}
          >
            {sidebar}
          </ChatDrawer>
        )}
        {activePreview && (
          <ChatDrawer
            side="center"
            label="Review your order"
            title="Review your order"
            onClose={() => setActivePreview(null)}
          >
            <OrderConfirmationCard
              key={activePreview.confirmationId}
              preview={activePreview}
              onSuccess={async (orderId) => {
                setActivePreview(null);
                await refreshSidebar();
                router.push(`/orders/${orderId}`);
              }}
              onCancel={() => {
                setActivePreview(null);
                setCartOpen(true);
              }}
            />
          </ChatDrawer>
        )}
        {cartOpen && !activePreview && (
          <ChatDrawer label="Your cart" title="Your cart" onClose={() => setCartOpen(false)}>
            <CartSidebar
              cart={cart}
              onNavigate={() => setCartOpen(false)}
              staleNotice={staleNotice}
              onCartUpdated={async () => {
                setStaleNotice(null);
                await refreshSidebar();
              }}
              onOrderPlaced={(orderId) => {
                setCartOpen(false);
                router.push(`/orders/${orderId}`);
              }}
            />
          </ChatDrawer>
        )}
      </div>
    </WorkspaceRefreshContext.Provider>
  );
}
