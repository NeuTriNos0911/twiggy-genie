import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db";
import { conversationMessages, conversationSessions, type ConversationState } from "@/db/schema";
import type { AgentObservabilityRecord } from "@/agent/observability";
import { SUPPORTED_CITIES } from "@/lib/cities";
import type { AuthenticatedContext } from "@/services/auth";

export const activeConstraintsSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  maxPrice: z.number().positive().optional(),
  spiceLevelMin: z.number().int().min(0).max(5).optional(),
  spiceLevelMax: z.number().int().min(0).max(5).optional(),
  maxEtaMinutes: z.number().int().positive().optional(),
  orderBudgetInr: z.number().int().positive().optional(),
  statedAllergens: z.array(z.string()).default([]),
});

export const cartRevisionSchema = z.object({
  cartId: z.string().nullable().default(null),
  cartHash: z.string().nullable().default(null),
  restaurantId: z.string().nullable().default(null),
  totalQuantity: z.number().int().nonnegative().default(0),
  totalInr: z.number().nonnegative().default(0),
});

export const pendingPreviewSchema = z.object({
  confirmationId: z.string(),
  cartHash: z.string(),
  totalInr: z.number().nonnegative(),
  expiresAt: z.string(),
  requiresHighValueConfirmation: z.boolean().default(false),
  requiresDefaultBudgetConfirmation: z.boolean().default(false),
  highValueWarningShown: z.boolean().default(false),
});

export const conversationStatePayloadSchema = z.object({
  activeConstraints: activeConstraintsSchema.default({ statedAllergens: [] }),
  cartRevision: cartRevisionSchema.default({
    cartId: null,
    cartHash: null,
    restaurantId: null,
    totalQuantity: 0,
    totalInr: 0,
  }),
  pendingPreview: pendingPreviewSchema.nullable().default(null),
  lastOrderId: z.string().nullable().default(null),
});

export type ActiveConstraints = z.infer<typeof activeConstraintsSchema>;
export type CartRevisionSnapshot = z.infer<typeof cartRevisionSchema>;
export type PendingPreviewSnapshot = z.infer<typeof pendingPreviewSchema>;
export type ConversationStatePayload = z.infer<typeof conversationStatePayloadSchema>;

export interface LoadedConversationSession {
  id: string;
  userId: string;
  title: string;
  state: ConversationState;
  payload: ConversationStatePayload;
  history: Array<{
    role: "system" | "user" | "assistant" | "tool";
    content: string;
  }>;
}

export type UserConfirmationIntent = "affirm" | "decline" | "neutral";

const DECLINE_PATTERNS = [
  /\b(no|nope|nah|nahi|nahin|don't|do not|dont|cancel|stop|never\s*mind|not yet|hold on|wait|rehne\s*do|mat\s*karo|band\s*karo|nahi\s*chahiye)\b|(?:नहीं|रहने\s*दो|मत\s*करो|कैंसल)/iu,
  /\b(change|swap|replace|remove|delete|add|instead|actually|make it|modify|different|badal\s*do|badlo|hatao|dusra|kam\s*karo|zyada\s*karo|ek\s*aur|do\s*plate|(?:isko|ise|usko|ek|do|teen|chaar|paanch|\d+)\s+kar\s*do)\b/i,
];

const AFFIRM_PATTERNS = [
  /^\s*(?:yes|yeah|yep|yup|sure|ok|okay|confirm|proceed|go ahead|approved?|haan|haanji|kar\s*do|order\s*kar\s*do|theek\s*hai\s*kar\s*do|pakka|do it|place(?: the)? order|order(?: it)? now)[!.,\s]*(?:please|place(?: the)? order|order\s*kar\s*do|confirm(?: high[- ]?value)?|go ahead|kar\s*do|now)?[!.,\s]*$/i,
  /\b(?:yes,?\s*(?:please\s+)?(?:place|confirm|proceed|go ahead|approve)|i confirm|confirm (?:the )?(?:high[- ]?value|order|preview)|(?:haan|haanji),?\s*(?:please\s+)?(?:order\s+)?kar\s*do)\b/i,
  /^\s*(?:हाँ|हां|जी\s*हाँ)[!.,\s]*(?:ऑर्डर\s*कर\s*दो|कर\s*दो|कन्फर्म)?[!.,\s]*$/u,
];

export function classifyUserConfirmationIntent(rawText: string): UserConfirmationIntent {
  const text = rawText.trim();
  if (!text) {
    return "neutral";
  }
  if (DECLINE_PATTERNS.some((pattern) => pattern.test(text))) {
    if (
      /\b(?:no|nope|nah|nahi|nahin|don't|do not|dont|cancel|stop|never\s*mind|rehne\s*do|mat\s*karo|band\s*karo|nahi\s*chahiye)\b|(?:नहीं|रहने\s*दो|मत\s*करो|कैंसल)/iu.test(
        text,
      )
    ) {
      return "decline";
    }
    // Mutating / editing intent ("yes swap it", "make it two instead", "Isko do kar do.") must NOT confirm placement.
    return "neutral";
  }
  if (AFFIRM_PATTERNS.some((pattern) => pattern.test(text))) {
    return "affirm";
  }
  return "neutral";
}

const KNOWN_CUISINES = [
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
];

const NEW_TOPIC_RESET_REGEX =
  /\b(actually|forget that|instead|something else|different dish|new search|chhodo|kuch alag)\b/i;

export function updateConstraintsFromUserText(
  previous: ActiveConstraints,
  userText: string,
): ActiveConstraints {
  const next: ActiveConstraints = {
    ...previous,
    statedAllergens: [...previous.statedAllergens],
  };

  if (NEW_TOPIC_RESET_REGEX.test(userText)) {
    delete next.cuisine;
    delete next.maxPrice;
    delete next.spiceLevelMin;
    delete next.spiceLevelMax;
    delete next.maxEtaMinutes;
  }

  for (const city of SUPPORTED_CITIES) {
    if (new RegExp(`\\b${city}\\b`, "i").test(userText)) {
      next.city = city;
      break;
    }
  }

  for (const cuisine of KNOWN_CUISINES) {
    if (new RegExp(`\\b${cuisine}\\b`, "i").test(userText)) {
      next.cuisine = cuisine;
      break;
    }
  }

  const priceMatch =
    userText.match(
      /(?:under|below|max(?:imum)?|up to|within|<=)\s*₹?\s*(\d{2,5})(?!\s*(?:min|mins|minutes)\b)/i,
    ) ??
    userText.match(
      /₹?\s*(\d{2,5})\s*(?:rupaye?|rs\.?)?\s*(?:ke\s+andar|ke\s+neeche|se\s+kam|tak|के\s*अंदर|के\s*नीचे|से\s*कम)/iu,
    );
  if (priceMatch?.[1]) {
    next.maxPrice = Number.parseInt(priceMatch[1], 10);
  }

  const budgetMatch = userText.match(/\bbudget\s*(?:of|is|:)?\s*₹?\s*(\d{2,5})/i);
  if (budgetMatch?.[1]) {
    next.orderBudgetInr = Number.parseInt(budgetMatch[1], 10);
  }

  const etaMatch = userText.match(
    /(?:within|under|in|less than)\s*(\d{1,3})\s*(?:min|mins|minutes)/i,
  );
  if (etaMatch?.[1]) {
    next.maxEtaMinutes = Number.parseInt(etaMatch[1], 10);
  } else if (/\b(?:jaldi|fatafat|quick(?:ly)?)\b/i.test(userText) && !next.maxEtaMinutes) {
    next.maxEtaMinutes = 30;
  }

  if (
    /\b(?:less spicy|not spicy|mild|low spice|non[- ]?spicy|kam teekha|halka|feeka)\b|(?:कम\s*तीखा|हल्का)/iu.test(
      userText,
    )
  ) {
    delete next.spiceLevelMin;
    next.spiceLevelMax = 2;
  } else if (
    /\b(?:extra spicy|very spicy|super spicy|fiery|bahut teekha|tez mirchi)\b/i.test(userText)
  ) {
    delete next.spiceLevelMax;
    next.spiceLevelMin = 4;
  } else if (/\b(?:spicy|teekha|chatpata|masaledar)\b|(?:तीखा|मसालेदार)/iu.test(userText)) {
    delete next.spiceLevelMax;
    next.spiceLevelMin = 3;
  }

  const allergenAliasMap: Record<string, string> = {
    moongfali: "peanut",
    mungfali: "peanut",
    badam: "tree_nut",
    kaju: "tree_nut",
    doodh: "dairy",
    paneer: "dairy",
    anda: "egg",
    ande: "egg",
    jhinga: "shellfish",
    gehun: "gluten",
    maida: "gluten",
  };
  const commonAllergenTokens = [
    "peanut",
    "peanuts",
    "dairy",
    "milk",
    "gluten",
    "wheat",
    "soy",
    "soya",
    "egg",
    "eggs",
    "tree_nut",
    "tree nut",
    "tree nuts",
    "nuts",
    "shellfish",
    "shrimp",
    "prawns",
    "sesame",
    "mustard",
    ...Object.keys(allergenAliasMap),
  ];

  const extractAllergensFromSegment = (segment: string) => {
    const candidate = segment
      .trim()
      .toLowerCase()
      .replace(/\b(?:please|dishes|food|items|bhai)\b/g, "")
      .trim();
    for (const token of commonAllergenTokens) {
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(candidate)) {
        const normalizedToken = allergenAliasMap[token] ?? token;
        if (!next.statedAllergens.includes(normalizedToken)) {
          next.statedAllergens.push(normalizedToken);
        }
      }
    }
  };

  const prefixAllergyMatch = userText.match(
    /(?:allergic to|allergy to|no|without|avoid|bina)\s+([a-z][a-z\s_-]{1,30})(?:[.,;]|$)/i,
  );
  if (prefixAllergyMatch?.[1]) {
    extractAllergensFromSegment(prefixAllergyMatch[1]);
  }

  const suffixAllergyMatch = userText.match(
    /([a-z][a-z\s_-]{1,30}?)\s+(?:nahi|nahin|mat)\s+(?:hone\s+chahiye|chahiye|daalna|dalna|rakhna)\b/i,
  );
  if (suffixAllergyMatch?.[1]) {
    extractAllergensFromSegment(suffixAllergyMatch[1]);
  }

  return next;
}

export interface PlaceOrderGateEvaluation {
  allowed: boolean;
  errorCode?: string;
  reason?: string;
  confirmHighValue?: boolean;
  confirmDefaultBudgetExceeded?: boolean;
}

export interface PlaceOrderGateContext {
  state: ConversationState;
  payload: ConversationStatePayload;
  userIntent: UserConfirmationIntent;
  previewCreatedInCurrentTurn: boolean;
  cartMutatedInCurrentTurn: boolean;
  requestedConfirmationId?: string;
  now: Date;
}

export function evaluatePlaceOrderGate(ctx: PlaceOrderGateContext): PlaceOrderGateEvaluation {
  const { state, payload, userIntent, previewCreatedInCurrentTurn, cartMutatedInCurrentTurn, now } =
    ctx;

  if (cartMutatedInCurrentTurn) {
    return {
      allowed: false,
      errorCode: "CONFIRMATION_GATE_BLOCKED",
      reason:
        "Cart was modified in this turn. You must generate a fresh preview_order and wait for explicit user confirmation before calling place_order.",
    };
  }

  if (previewCreatedInCurrentTurn) {
    return {
      allowed: false,
      errorCode: "CONFIRMATION_GATE_BLOCKED",
      reason:
        "Preview was just created in this turn. Present the preview to the user and wait for their explicit confirmation in the next turn before calling place_order.",
    };
  }

  if (state !== "AWAITING_CONFIRMATION" && state !== "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT") {
    return {
      allowed: false,
      errorCode: "CONFIRMATION_GATE_BLOCKED",
      reason: `Cannot place order from conversation state "${state}". Run preview_order and await explicit user confirmation first.`,
    };
  }

  const pending = payload.pendingPreview;
  if (!pending) {
    return {
      allowed: false,
      errorCode: "INVALID_CONFIRMATION",
      reason: "No active pending preview exists for this conversation.",
    };
  }

  if (new Date(pending.expiresAt).getTime() <= now.getTime()) {
    return {
      allowed: false,
      errorCode: "CONFIRMATION_EXPIRED",
      reason:
        "Pending order preview has expired. Run preview_order again and ask the user to confirm.",
    };
  }

  if (payload.cartRevision.cartHash && payload.cartRevision.cartHash !== pending.cartHash) {
    return {
      allowed: false,
      errorCode: "CART_CHANGED_SINCE_PREVIEW",
      reason: "Cart contents changed since preview_order was created. Re-preview before placing.",
    };
  }

  if (ctx.requestedConfirmationId && ctx.requestedConfirmationId !== pending.confirmationId) {
    return {
      allowed: false,
      errorCode: "INVALID_CONFIRMATION",
      reason: "Confirmation ID does not match the active pending preview presented to the user.",
    };
  }

  if (userIntent !== "affirm") {
    return {
      allowed: false,
      errorCode: "CONFIRMATION_GATE_BLOCKED",
      reason:
        "Explicit user confirmation of the active pending preview is required before calling place_order.",
    };
  }

  if (pending.requiresHighValueConfirmation) {
    if (state !== "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT" || !pending.highValueWarningShown) {
      return {
        allowed: false,
        errorCode: "HIGH_VALUE_CONFIRMATION_REQUIRED",
        reason:
          "High-value order (> ₹2,000) requires presenting the high-value warning and receiving explicit acknowledgement first.",
      };
    }
  }

  return {
    allowed: true,
    confirmHighValue: pending.requiresHighValueConfirmation ? true : undefined,
    confirmDefaultBudgetExceeded: pending.requiresDefaultBudgetConfirmation ? true : undefined,
  };
}

export function parseStatePayload(raw: unknown): ConversationStatePayload {
  const parsed = conversationStatePayloadSchema.safeParse(raw ?? {});
  if (parsed.success) {
    return parsed.data;
  }
  return conversationStatePayloadSchema.parse({});
}

export function reconcileStateOnTurnStart(
  state: ConversationState,
  payload: ConversationStatePayload,
  userText: string,
  now: Date,
): {
  state: ConversationState;
  payload: ConversationStatePayload;
  userIntent: UserConfirmationIntent;
  statusNote?: string;
} {
  const nextPayload: ConversationStatePayload = {
    activeConstraints: updateConstraintsFromUserText(payload.activeConstraints, userText),
    cartRevision: { ...payload.cartRevision },
    pendingPreview: payload.pendingPreview ? { ...payload.pendingPreview } : null,
    lastOrderId: payload.lastOrderId,
  };
  let nextState: ConversationState = state;
  let statusNote: string | undefined;
  const userIntent = classifyUserConfirmationIntent(userText);

  if (nextPayload.pendingPreview) {
    const expired = new Date(nextPayload.pendingPreview.expiresAt).getTime() <= now.getTime();
    if (expired) {
      nextPayload.pendingPreview = null;
      nextState = nextPayload.cartRevision.totalQuantity > 0 ? "CART_READY" : "DISCOVERY";
      statusNote =
        "Previous pending order preview expired; require fresh preview_order if user still wants to order.";
    } else if (userIntent === "decline") {
      nextPayload.pendingPreview = null;
      nextState = nextPayload.cartRevision.totalQuantity > 0 ? "CART_READY" : "DISCOVERY";
      statusNote =
        "User declined pending order preview; cancelled pending confirmation without placing an order.";
    }
  }

  return { state: nextState, payload: nextPayload, userIntent, statusNote };
}

export async function loadOrCreateConversationSession(
  auth: Pick<AuthenticatedContext, "userId">,
  options: { sessionId?: string; db?: AppDatabase; firstMessageText?: string },
): Promise<LoadedConversationSession> {
  const db = options.db ?? getDb();

  if (options.sessionId) {
    const [existing] = await db
      .select()
      .from(conversationSessions)
      .where(
        and(
          eq(conversationSessions.id, options.sessionId),
          eq(conversationSessions.userId, auth.userId),
        ),
      )
      .limit(1);

    if (existing) {
      const msgRows = await db
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.sessionId, existing.id))
        .orderBy(conversationMessages.createdAt);

      return {
        id: existing.id,
        userId: existing.userId,
        title: existing.title,
        state: existing.state,
        payload: parseStatePayload(existing.stateJson),
        history: msgRows.map((row) => ({
          role: row.role,
          content: row.content,
        })),
      };
    }
  }

  const titleSource = options.firstMessageText?.trim() || "New Genie order";
  const title = titleSource.length > 60 ? `${titleSource.slice(0, 57)}...` : titleSource;
  const initialPayload = conversationStatePayloadSchema.parse({});

  const [created] = await db
    .insert(conversationSessions)
    .values({
      userId: auth.userId,
      title,
      state: "DISCOVERY",
      stateJson: initialPayload,
    })
    .returning();

  if (!created) {
    throw new Error("Failed to create conversation session.");
  }

  return {
    id: created.id,
    userId: created.userId,
    title: created.title,
    state: created.state,
    payload: initialPayload,
    history: [],
  };
}

export async function saveConversationTurn(options: {
  sessionId: string;
  userId: string;
  userText: string;
  assistantText: string;
  state: ConversationState;
  payload: ConversationStatePayload;
  observability: AgentObservabilityRecord;
  db?: AppDatabase;
  now?: Date;
}): Promise<void> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  // Mark high-value preview warning shown once this assistant reply finishes so the next turn may accept confirmation.
  const finalPayload: ConversationStatePayload = {
    ...options.payload,
    pendingPreview: options.payload.pendingPreview
      ? {
          ...options.payload.pendingPreview,
          highValueWarningShown:
            options.state === "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT" ||
            options.payload.pendingPreview.highValueWarningShown,
        }
      : null,
  };

  await db
    .update(conversationSessions)
    .set({
      state: options.state,
      stateJson: finalPayload,
      updatedAt: now,
    })
    .where(
      and(
        eq(conversationSessions.id, options.sessionId),
        eq(conversationSessions.userId, options.userId),
      ),
    );

  await db.insert(conversationMessages).values([
    {
      sessionId: options.sessionId,
      role: "user",
      content: options.userText,
      createdAt: now,
    },
    {
      sessionId: options.sessionId,
      role: "assistant",
      content: options.assistantText || "(completed tool action)",
      toolCallsJson: options.observability.toolTraces,
      metadataJson: options.observability,
      createdAt: new Date(now.getTime() + 1),
    },
  ]);
}

export async function listUserConversationSessions(
  auth: Pick<AuthenticatedContext, "userId">,
  options: { db?: AppDatabase; limit?: number } = {},
) {
  const db = options.db ?? getDb();
  const rows = await db
    .select()
    .from(conversationSessions)
    .where(eq(conversationSessions.userId, auth.userId))
    .orderBy(desc(conversationSessions.updatedAt))
    .limit(options.limit ?? 20);

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    state: row.state,
    stateSummary: parseStatePayload(row.stateJson),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export async function getUserConversationSession(
  auth: Pick<AuthenticatedContext, "userId">,
  sessionId: string,
  options: { db?: AppDatabase } = {},
) {
  if (!z.uuid().safeParse(sessionId).success) {
    return null;
  }
  const db = options.db ?? getDb();
  const [session] = await db
    .select()
    .from(conversationSessions)
    .where(
      and(eq(conversationSessions.id, sessionId), eq(conversationSessions.userId, auth.userId)),
    )
    .limit(1);

  if (!session) {
    return null;
  }

  const messages = await db
    .select()
    .from(conversationMessages)
    .where(eq(conversationMessages.sessionId, session.id))
    .orderBy(conversationMessages.createdAt);

  return {
    id: session.id,
    title: session.title,
    state: session.state,
    stateSummary: parseStatePayload(session.stateJson),
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      toolCalls: m.toolCallsJson ?? null,
      observability: m.metadataJson ?? null,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}
