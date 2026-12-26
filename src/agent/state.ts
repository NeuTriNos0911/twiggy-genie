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
  catalogueDishes: z
    .array(
      z.object({
        dish_id: z.string(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        name: z.string(),
        price_inr: z.number(),
      }),
    )
    .max(60)
    .default([]),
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

/** Remember exact catalogue references across turns; merchant names remain untrusted data. */
export function rememberCatalogueDishes(
  payload: ConversationStatePayload,
  output: Record<string, unknown>,
) {
  const restaurants = Array.isArray(output.results)
    ? output.results
    : output.restaurant && Array.isArray(output.dishes)
      ? [{ ...output.restaurant, matching_dishes: output.dishes }]
      : [];
  const remembered = new Map(payload.catalogueDishes.map((dish) => [dish.dish_id, dish]));
  for (const restaurant of restaurants) {
    if (!restaurant || typeof restaurant !== "object") continue;
    const rest = restaurant as Record<string, unknown>;
    if (typeof rest.name !== "string" || !Array.isArray(rest.matching_dishes)) continue;
    for (const candidate of rest.matching_dishes) {
      const parsed = z
        .object({
          dish_id: z.string().regex(/^D\d{4}$/),
          restaurant_id: z.string().regex(/^R\d{3}$/),
          name: z.string().min(1).max(500),
          price_inr: z.number().nonnegative(),
          safe_for_user: z.literal(true),
        })
        .safeParse(candidate);
      if (!parsed.success) continue;
      const { dish_id, restaurant_id, name, price_inr } = parsed.data;
      const dish = { dish_id, restaurant_id, name, price_inr };
      remembered.delete(dish.dish_id);
      remembered.set(dish.dish_id, { ...dish, restaurant_name: rest.name.slice(0, 500) });
    }
  }
  payload.catalogueDishes = [...remembered.values()].slice(-60);
}

const DECLINE_PATTERNS = [
  /\b(no|nope|nah|nahi|nahin|don't|do not|dont|cancel|stop|never\s*mind|not yet|hold on|wait|rehne\s*do|mat\s*karo|band\s*karo|nahi\s*chahiye)\b|(?:नहीं|रहने\s*दो|मत\s*करो|कैंसल)/iu,
  /\b(change|swap|replace|remove|delete|add|instead|actually|make it|modify|different|badal\s*do|badlo|hatao|dusra|kam\s*karo|zyada\s*karo|ek\s*aur|do\s*plate|(?:isko|ise|usko|ek|do|teen|chaar|paanch|\d+)\s+kar\s*do)\b/i,
];

const AFFIRM_PATTERNS = [
  /^\s*(?:yes[,!\s]*)?i\s+(?:explicitly\s+)?confirm(?:\s+placing)?(?:\s+(?:the|this|my))?(?:\s+high[- ]?value)?\s+order(?:\s+over\s*₹?\s*2,?000)?[!.,\s]*$/i,
  /^\s*(?:haan|haanji)[,!\s]*(?:please\s+)?(?:order\s+)?kar\s*do(?:\s+please)?[!.,\s]*$/i,
  /^\s*(?:yes|yeah|yep|yup|sure|ok|okay|confirm|proceed|go ahead|approved?|haan|haanji|kar\s*do|order\s*kar\s*do|theek\s*hai\s*kar\s*do|pakka|do it|place(?: (?:the|this))?(?: order)?|place it|order it|confirm it|book it|order(?: it)? now)[!.,\s]*(?:please|place(?: (?:the|this))?(?: order)?|place it|order\s*kar\s*do|confirm(?: high[- ]?value)?|go ahead|kar\s*do|now)?[!.,\s]*$/i,
  /^\s*(?:(?:yes[,!\s]*)?(?:please\s+)?(?:place|confirm|approve|book)(?:\s+(?:the|this|my))?\s+(?:high[- ]?value\s+)?order|i\s+confirm(?:\s+(?:placing|the|this|my))?(?:\s+(?:high[- ]?value\s+)?order)?(?:\s+over\s*₹?\s*2,?000)?|go ahead and place(?:\s+(?:it|this|the order))?)[!.,\s]*$/i,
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

const ALLERGEN_ALIAS_MAP: Record<string, string> = {
  moongfali: "peanut",
  mungfali: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  badam: "tree_nut",
  kaju: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  "tree-nut": "tree_nut",
  "tree-nuts": "tree_nut",
  doodh: "dairy",
  paneer: "dairy",
  anda: "egg",
  ande: "egg",
  jhinga: "shellfish",
  gehun: "gluten",
  maida: "gluten",
  chawal: "rice",
  bhat: "rice",
  til: "sesame",
  sarson: "mustard",
  nariyal: "coconut",
  machli: "fish",
};

const KNOWN_EXCLUSION_ALLERGENS = [
  "tree nuts",
  "tree nut",
  "tree-nuts",
  "tree-nut",
  "tree_nut",
  "peanuts",
  "peanut",
  "groundnuts",
  "groundnut",
  "shellfish",
  "soybeans",
  "soybean",
  "soyabeans",
  "soyabean",
  "mustard",
  "coconut",
  "sulfites",
  "sulphites",
  "sesame",
  "celery",
  "lupin",
  "dairy",
  "milk",
  "lactose",
  "gluten",
  "wheat",
  "shrimp",
  "prawns",
  "prawn",
  "soya",
  "soy",
  "eggs",
  "egg",
  "nuts",
  "nut",
  "rice",
  "fish",
  ...Object.keys(ALLERGEN_ALIAS_MAP).filter((k) => !k.includes(" ") && !k.includes("-")),
].sort((a, b) => b.length - a.length);

const KNOWN_EXCLUSION_REGEX = new RegExp(
  `\\b(${KNOWN_EXCLUSION_ALLERGENS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`,
  "gi",
);

const DECLARATION_STOP_WORDS_REGEX =
  /\b(?:so|please|pls|suggest|recommend|find|show|get|give|order|want|need|looking|search|under|below|above|within|in|from|at|for|with|but|however|that|which|i\s+(?:want|need|am|would|have)|can\s+you|could\s+you|what\s+can)\b/i;

const FILLER_EDGE_WORDS = new Set([
  "any",
  "all",
  "both",
  "the",
  "a",
  "an",
  "some",
  "my",
  "severe",
  "mild",
  "bad",
  "strong",
  "serious",
  "known",
  "stored",
  "profile",
  "food",
  "foods",
  "dish",
  "dishes",
  "item",
  "items",
  "product",
  "products",
  "ingredient",
  "ingredients",
  "stuff",
  "things",
  "really",
  "very",
  "severely",
  "mildly",
  "highly",
  "extremely",
  "bhai",
  "yaar",
  "mujhe",
  "merko",
  "mereko",
  "hume",
  "humko",
  "also",
  "too",
  "only",
  "just",
  "even",
  "se",
  "ko",
  "ka",
  "ki",
  "ke",
]);

const PURE_STOPWORDS = new Set([
  "no",
  "not",
  "none",
  "nothing",
  "any",
  "my",
  "food",
  "dietary",
  "without",
  "if",
  "is",
  "am",
  "are",
  "i",
  "me",
  "it",
  "this",
  "that",
  "hai",
  "hain",
  "ko",
  "se",
]);

const CANNOT_EAT_IGNORED_TERMS = new Set([
  "spicy",
  "spice",
  "chili",
  "chilli",
  "hot",
  "mild",
  "sweet",
  "oily",
  "heavy",
  "junk",
  "meat",
  "nonveg",
  "non veg",
  "non-veg",
  "fast",
  "much",
  "more",
  "anything",
  "everything",
  "outside",
  "late",
  "cold",
]);

const CLAUSE_COMMA_REGEX =
  /,\s*(?:i\s+|we\s+|you\s+|they\s+|please\b|pls\b|no\s+|without\s+|avoid\s+|also\b|under\b|below\b|above\b|within\b|what\b|can\b|could\b|suggest\b|recommend\b|find\b|show\b|order\b|want\b|need\b)/i;

function truncateDeclarationSegment(rawSegment: string): string {
  const beforePunct = rawSegment.split(/[.;!?]/)[0] ?? rawSegment;
  const commaClauseMatch = beforePunct.match(CLAUSE_COMMA_REGEX);
  const beforeCommaClause =
    commaClauseMatch && commaClauseMatch.index !== undefined
      ? beforePunct.slice(0, commaClauseMatch.index)
      : beforePunct;
  const stopMatch = beforeCommaClause.match(DECLARATION_STOP_WORDS_REGEX);
  const sliced =
    stopMatch && stopMatch.index !== undefined
      ? beforeCommaClause.slice(0, stopMatch.index)
      : beforeCommaClause;
  return sliced.trim();
}

function stripFillerWords(rawToken: string): string {
  const words = rawToken.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let start = 0;
  let end = words.length;
  while (start < end && FILLER_EDGE_WORDS.has(words[start]!)) {
    start += 1;
  }
  while (end > start && FILLER_EDGE_WORDS.has(words[end - 1]!)) {
    end -= 1;
  }
  return words.slice(start, end).join(" ").trim();
}

function normalizeExtractedAllergenToken(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return ALLERGEN_ALIAS_MAP[cleaned] ?? cleaned;
}

/**
 * Extracts both supported and unsupported allergens declared in natural language
 * (English, Hindi, and Hinglish) while avoiding false positives on taste/spice terms.
 */
export function extractStatedAllergensFromText(userText: string): string[] {
  const found: string[] = [];
  const pushUnique = (token: string) => {
    const normalized = normalizeExtractedAllergenToken(token);
    if (!normalized || PURE_STOPWORDS.has(normalized)) {
      return;
    }
    if (!found.includes(normalized)) {
      found.push(normalized);
    }
  };

  // Pass 1: Explicit allergy / intolerance / cannot-eat declarations (captures both tracked and untracked allergens like "rice")
  const addDeclarationItems = (segment: string, isCannotEat: boolean) => {
    const truncated = truncateDeclarationSegment(segment);
    if (!truncated) return;
    const parts = truncated.split(
      /\s*(?:,|\/|&|\band\b|\bor\b|\baur\b|\bplus\b|\bas\s+well\s+as\b|\balso\b)\s*/i,
    );
    for (const part of parts) {
      const stripped = stripFillerWords(part);
      if (!stripped || PURE_STOPWORDS.has(stripped)) continue;
      if (isCannotEat && CANNOT_EAT_IGNORED_TERMS.has(stripped)) continue;
      // Ignore single-letter artifacts or runaway multi-word verb phrases (> 3 words)
      const wordCount = stripped.split(/\s+/).length;
      if (stripped.length < 2 || wordCount > 3) continue;
      pushUnique(stripped);
    }
  };

  const prefixDeclRegex =
    /\b(al{1,2}er?gic\s+to|al{1,2}er?gy\s+to|intolerant\s+to|can't\s+eat|cannot\s+eat|cant\s+eat)\s+([a-z][a-z\s,&/-]{1,80})/gi;
  for (const match of userText.matchAll(prefixDeclRegex)) {
    const trigger = (match[1] ?? "").toLowerCase();
    const isCannotEat = trigger.includes("eat");
    if (match[2]) {
      addDeclarationItems(match[2], isCannotEat);
    }
  }

  const suffixDeclRegex = /\b([a-z][a-z\s,&/-]{1,60}?)\s+(?:al{1,2}er?g(?:y|ies)|intolerance)\b/gi;
  for (const match of userText.matchAll(suffixDeclRegex)) {
    let clause = (match[1] ?? "").trim();
    if (!clause) continue;
    // Strip leading intro phrases like "I have a severe" or "suffering from"
    clause = clause.replace(
      /^.*?\b(?:have|has|got|had|with|am|suffering\s+from|develop(?:ed)?)\s+/i,
      "",
    );
    addDeclarationItems(clause, false);
  }

  const hinglishSuffixDeclRegex = /\b([a-z][a-z\s,&/-]{1,50}?)\s+se\s+al{1,2}er?g(?:y|ic)\b/gi;
  for (const match of userText.matchAll(hinglishSuffixDeclRegex)) {
    let clause = (match[1] ?? "").trim();
    if (!clause) continue;
    clause = clause.replace(/^.*?\b(?:mujhe|merko|mereko|hume|humko|am|have|got|with)\s+/i, "");
    addDeclarationItems(clause, false);
  }

  // Pass 2: Explicit "-free" allergen labels (e.g., "gluten free", "dairy-free", "peanut-free")
  const freeFormRegex =
    /\b(gluten|dairy|lactose|milk|peanut|peanuts|tree[\s_-]?nuts?|nuts?|soy|soya|egg|eggs|shellfish|wheat|sesame|mustard|rice|chawal)[\s-]+free\b/gi;
  for (const match of userText.matchAll(freeFormRegex)) {
    if (match[1]) {
      pushUnique(match[1]);
    }
  }

  // Pass 3: General exclusion clauses (only matches known allergen lexicon using longest-first span matching)
  const extractKnownExclusions = (segment: string) => {
    const truncated = truncateDeclarationSegment(segment);
    if (!truncated) return;
    KNOWN_EXCLUSION_REGEX.lastIndex = 0;
    for (const match of truncated.matchAll(KNOWN_EXCLUSION_REGEX)) {
      if (match[1]) {
        pushUnique(match[1]);
      }
    }
  };

  const exclusionPrefixRegex = /\b(?:no|without|avoid|bina)\s+([a-z][a-z\s,&/_-]{1,60})/gi;
  for (const match of userText.matchAll(exclusionPrefixRegex)) {
    if (match[1]) {
      extractKnownExclusions(match[1]);
    }
  }

  const exclusionSuffixRegex =
    /\b([a-z][a-z\s,&/_-]{1,40}?)\s+(?:nahi|nahin|mat)\s+(?:hone\s+chahiye|chahiye|daalna|dalna|rakhna)\b/gi;
  for (const match of userText.matchAll(exclusionSuffixRegex)) {
    if (match[1]) {
      extractKnownExclusions(match[1]);
    }
  }

  return found;
}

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
    if (!/\b(?:each|per dish|per item|per person)\b/i.test(userText)) {
      next.orderBudgetInr = next.maxPrice;
    }
  }

  const budgetMatch = userText.match(/\bbudget\s*(?:of|is|:|under|below)?\s*₹?\s*(\d{2,5})/i);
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

  for (const allergen of extractStatedAllergensFromText(userText)) {
    if (!next.statedAllergens.includes(allergen)) {
      next.statedAllergens.push(allergen);
    }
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
    catalogueDishes: [...payload.catalogueDishes],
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
