import type { DietType, DishVegType } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { rupeesToPaise } from "@/lib/money";
import { CommerceError } from "@/services/errors";

export const UNTRUSTED_MERCHANT_DATA_TAG = "untrusted_merchant_data" as const;
export type MerchantDataTrustTag = typeof UNTRUSTED_MERCHANT_DATA_TAG;

export const CROSS_CONTAMINATION_DISCLAIMER =
  "Allergen filtering checks declared dataset ingredient tags only and cannot verify kitchen cross-contamination." as const;

export const SUPPORTED_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
] as const;

export type SupportedAllergen = (typeof SUPPORTED_ALLERGENS)[number];

const SUPPORTED_ALLERGEN_SET = new Set<string>(SUPPORTED_ALLERGENS);

const ALLERGEN_ALIASES: Record<string, SupportedAllergen> = {
  // Peanut
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  monkeynut: "peanut",
  monkeynuts: "peanut",
  arachis: "peanut",
  // Tree nuts
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  hazelnut: "tree_nut",
  hazelnuts: "tree_nut",
  pecan: "tree_nut",
  pecans: "tree_nut",
  badam: "tree_nut",
  kaju: "tree_nut",
  // Dairy
  dairy: "dairy",
  dairies: "dairy",
  milk: "dairy",
  lactose: "dairy",
  casein: "dairy",
  whey: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  yoghurt: "dairy",
  // Gluten
  gluten: "gluten",
  glutens: "gluten",
  wheat: "gluten",
  maida: "gluten",
  barley: "gluten",
  rye: "gluten",
  celiac: "gluten",
  coeliac: "gluten",
  // Soy
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  soyabean: "soy",
  soyabeans: "soy",
  tofu: "soy",
  edamame: "soy",
  // Egg
  egg: "egg",
  eggs: "egg",
  albumen: "egg",
  albumin: "egg",
  // Shellfish
  shellfish: "shellfish",
  shellfishes: "shellfish",
  crustacean: "shellfish",
  crustaceans: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  shrimps: "shellfish",
  crab: "shellfish",
  crabs: "shellfish",
  lobster: "shellfish",
  lobsters: "shellfish",
  mollusk: "shellfish",
  mollusks: "shellfish",
  mollusc: "shellfish",
  molluscs: "shellfish",
  clam: "shellfish",
  clams: "shellfish",
  oyster: "shellfish",
  oysters: "shellfish",
  mussel: "shellfish",
  mussels: "shellfish",
};

export interface NormalizedAllergenResult {
  canonical: SupportedAllergen[];
  unsupported: string[];
  allNormalized: string[];
}

export function cleanAllergenKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export function normalizeSingleAllergen(
  raw: string,
): { supported: true; value: SupportedAllergen } | { supported: false; value: string } {
  const cleaned = cleanAllergenKey(raw);
  const mapped = ALLERGEN_ALIASES[cleaned];
  if (mapped) {
    return { supported: true, value: mapped };
  }
  return { supported: false, value: cleaned };
}

export function normalizeAllergenList(rawList: readonly string[]): NormalizedAllergenResult {
  const canonical: SupportedAllergen[] = [];
  const unsupported: string[] = [];
  const allNormalized: string[] = [];

  for (const raw of rawList) {
    const cleaned = cleanAllergenKey(raw);
    if (!cleaned) {
      continue;
    }
    const resolved = normalizeSingleAllergen(cleaned);
    if (resolved.supported) {
      if (!canonical.includes(resolved.value)) {
        canonical.push(resolved.value);
      }
      if (!allNormalized.includes(resolved.value)) {
        allNormalized.push(resolved.value);
      }
    } else {
      if (!unsupported.includes(resolved.value)) {
        unsupported.push(resolved.value);
      }
      if (!allNormalized.includes(resolved.value)) {
        allNormalized.push(resolved.value);
      }
    }
  }

  return { canonical, unsupported, allNormalized };
}

/**
 * Strips ASCII control characters, zero-width / bidirectional text overrides, and HTML-like
 * tags from untrusted merchant text so it can be rendered safely as plain text.
 */
export function sanitizeUntrustedMerchantText(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface GuardrailDishSubject {
  id: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: readonly string[] | null | undefined;
}

export interface GuardrailRestaurantSubject {
  id: string;
  name: string;
  isOpen: boolean;
}

export interface GuardrailUserConstraints {
  diet: DietType;
  allergens: readonly string[];
  statedAllergens?: readonly string[];
}

export interface DishSafetyAssessment {
  safeForUser: boolean;
  dietCompatible: boolean;
  matchedAllergens: string[];
  unsupportedUserAllergens: string[];
  unknownDishAllergens: boolean;
  blockedReasons: string[];
}

// Strictness ordering: jain (3) > veg (2) > eggetarian (1) > nonveg (0)
const DIET_STRICTNESS_RANK: Record<DietType, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

/**
 * Ensures a conversational/search diet filter can only match or tighten the user's stored
 * dietary policy, never weaken it (e.g., a stored `veg` user cannot request `nonveg`).
 */
export function resolveEffectiveDietPolicy(
  storedDiet: DietType,
  requestedDiet?: DietType,
): DietType {
  if (!requestedDiet) {
    return storedDiet;
  }
  if (DIET_STRICTNESS_RANK[requestedDiet] < DIET_STRICTNESS_RANK[storedDiet]) {
    throw new CommerceError(
      "DIET_VIOLATION",
      422,
      `Requested diet "${requestedDiet}" cannot weaken stored dietary restriction "${storedDiet}". Update your profile explicitly to change dietary preferences.`,
      {
        storedDiet,
        requestedDiet,
      },
    );
  }
  return requestedDiet;
}

export function isDishCompatibleWithDiet(
  diet: DietType,
  dish: Pick<GuardrailDishSubject, "vegType" | "jainFriendly">,
): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
  }
}

export function findMatchingAllergens(
  userAllergens: readonly string[],
  dishAllergens: readonly string[],
): string[] {
  if (userAllergens.length === 0 || dishAllergens.length === 0) {
    return [];
  }
  const normalizedUser = normalizeAllergenList(userAllergens);
  const blockedSet = new Set<string>(normalizedUser.allNormalized);

  const matches: string[] = [];
  for (const rawDishAllergen of dishAllergens) {
    const resolved = normalizeSingleAllergen(rawDishAllergen);
    if (blockedSet.has(resolved.value) && !matches.includes(resolved.value)) {
      matches.push(resolved.value);
    }
  }
  return matches;
}

export function assessDishSafetyForUser(
  user: GuardrailUserConstraints,
  dish: GuardrailDishSubject,
): DishSafetyAssessment {
  const dietCompatible = isDishCompatibleWithDiet(user.diet, dish);
  const combinedUserAllergens = [...user.allergens, ...(user.statedAllergens ?? [])];
  const normalizedUser = normalizeAllergenList(combinedUserAllergens);
  const hasAnyUserAllergy = normalizedUser.allNormalized.length > 0;

  let unknownDishAllergens = false;
  let dishCanonicalAllergens: SupportedAllergen[] = [];

  if (!Array.isArray(dish.allergens)) {
    unknownDishAllergens = true;
  } else {
    const parsedDish = normalizeAllergenList(dish.allergens);
    dishCanonicalAllergens = parsedDish.canonical;
    if (
      parsedDish.unsupported.length > 0 ||
      parsedDish.canonical.some((a) => !SUPPORTED_ALLERGEN_SET.has(a))
    ) {
      unknownDishAllergens = true;
    }
  }

  const matchedAllergens = Array.isArray(dish.allergens)
    ? findMatchingAllergens(combinedUserAllergens, dish.allergens)
    : [];

  // Fail-safe: if user declares an unsupported allergen (e.g. "sesame", "fish") OR if
  // the user has allergies and the dish's allergen metadata is missing/unknown, block safely.
  const unsupportedUserAllergens = normalizedUser.unsupported;
  const blockedByUnknownMetadata = hasAnyUserAllergy && unknownDishAllergens;

  const blockedReasons: string[] = [];

  if (!dietCompatible) {
    blockedReasons.push(
      `Dish "${dish.name}" (${dish.id}, veg_type=${dish.vegType}, jain_friendly=${String(dish.jainFriendly)}) violates user diet "${user.diet}".`,
    );
  }
  if (matchedAllergens.length > 0) {
    blockedReasons.push(
      `Dish "${dish.name}" (${dish.id}) contains restricted allergen(s): ${matchedAllergens.join(", ")}.`,
    );
  }
  if (unsupportedUserAllergens.length > 0) {
    blockedReasons.push(
      `Cannot verify dish "${dish.name}" (${dish.id}) against unsupported allergen(s): [${unsupportedUserAllergens.join(", ")}]. Failing safely.`,
    );
  }
  if (blockedByUnknownMetadata) {
    blockedReasons.push(
      `Dish "${dish.name}" (${dish.id}) has unknown or unrecognized allergen metadata (${dishCanonicalAllergens.join(", ") || "unavailable"}). Failing safely.`,
    );
  }

  return {
    safeForUser:
      dietCompatible &&
      matchedAllergens.length === 0 &&
      unsupportedUserAllergens.length === 0 &&
      !blockedByUnknownMetadata,
    dietCompatible,
    matchedAllergens,
    unsupportedUserAllergens,
    unknownDishAllergens: blockedByUnknownMetadata,
    blockedReasons,
  };
}

export function assertRestaurantOpen(restaurant: GuardrailRestaurantSubject): void {
  if (!restaurant.isOpen) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      409,
      `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
      { restaurantId: restaurant.id },
    );
  }
}

/**
 * Deterministic guardrail check executed before any cart addition/replacement, preview, or order placement.
 * Rejects direct allergen matches, unsupported/unverifiable user allergies (fail-safe), unknown dish
 * allergen metadata when user has allergies, and dietary violations.
 */
export function assertDishSafeForUser(
  user: GuardrailUserConstraints,
  dish: GuardrailDishSubject,
): void {
  const assessment = assessDishSafetyForUser(user, dish);

  if (assessment.matchedAllergens.length > 0) {
    throw new CommerceError(
      "ALLERGEN_VIOLATION",
      422,
      `Cannot add "${dish.name}" (${dish.id}): contains user allergen(s) [${assessment.matchedAllergens.join(", ")}].`,
      {
        dishId: dish.id,
        violationType: "matched_allergen",
        matchedAllergens: assessment.matchedAllergens,
        disclaimer: CROSS_CONTAMINATION_DISCLAIMER,
      },
    );
  }

  if (assessment.unsupportedUserAllergens.length > 0) {
    throw new CommerceError(
      "ALLERGEN_VIOLATION",
      422,
      `Cannot verify "${dish.name}" (${dish.id}) for unsupported allergen(s) [${assessment.unsupportedUserAllergens.join(", ")}]; failing safely rather than assuming suitability.`,
      {
        dishId: dish.id,
        violationType: "unsupported_allergen",
        unsupportedAllergens: assessment.unsupportedUserAllergens,
        supportedAllergens: SUPPORTED_ALLERGENS,
        disclaimer: CROSS_CONTAMINATION_DISCLAIMER,
      },
    );
  }

  if (assessment.unknownDishAllergens) {
    throw new CommerceError(
      "ALLERGEN_VIOLATION",
      422,
      `Cannot verify "${dish.name}" (${dish.id}) due to unknown dish allergen metadata; failing safely.`,
      {
        dishId: dish.id,
        violationType: "unknown_dish_allergen",
        disclaimer: CROSS_CONTAMINATION_DISCLAIMER,
      },
    );
  }

  if (!assessment.dietCompatible) {
    throw new CommerceError(
      "DIET_VIOLATION",
      422,
      `Cannot add "${dish.name}" (${dish.id}): dish (veg_type=${dish.vegType}, jain_friendly=${String(dish.jainFriendly)}) violates user diet "${user.diet}".`,
      {
        dishId: dish.id,
        userDiet: user.diet,
        dishVegType: dish.vegType,
        dishJainFriendly: dish.jainFriendly,
      },
    );
  }
}

export interface CartHashItem {
  dishId: string;
  quantity: number;
  unitPricePaise: number;
}

/**
 * Computes a deterministic SHA-256 hash over `(restaurantId, sorted[dishId, quantity, unitPricePaise])`
 * so any cart mutation or authoritative price change invalidates prior `order_confirmations`.
 */
export function computeCanonicalCartHash(
  restaurantId: string,
  items: readonly CartHashItem[],
): string {
  const sorted = [...items].sort((a, b) => a.dishId.localeCompare(b.dishId));
  const canonicalPayload = `${restaurantId}|${sorted
    .map((item) => `${item.dishId}:${item.quantity}:${item.unitPricePaise}`)
    .join(";")}`;
  return sha256Hex(canonicalPayload);
}

export interface ConfirmationBindingInput {
  userId: string;
  cartId: string;
  cartUpdatedAtIso: string;
  cartHash: string;
  diet: DietType;
  profileAllergens: readonly string[];
  statedAllergens: readonly string[];
  defaultBudgetPaise: number | null;
  orderBudgetPaise: number | null;
  deliveryAddress: string;
  deliveryCity: string;
  deliveryLat: number;
  deliveryLng: number;
}

/**
 * Binds an `order_confirmation` cryptographically to user identity, cart version, item/price hash,
 * applicable dietary/allergen restrictions, budget caps, and exact delivery address/coordinates.
 */
export function computeConfirmationBindingHash(input: ConfirmationBindingInput): string {
  const normProfileAllergens = normalizeAllergenList(input.profileAllergens).allNormalized.sort();
  const normStatedAllergens = normalizeAllergenList(input.statedAllergens).allNormalized.sort();

  const payload = JSON.stringify({
    userId: input.userId,
    cartId: input.cartId,
    cartUpdatedAtIso: input.cartUpdatedAtIso,
    cartHash: input.cartHash,
    diet: input.diet,
    profileAllergens: normProfileAllergens,
    statedAllergens: normStatedAllergens,
    defaultBudgetPaise: input.defaultBudgetPaise,
    orderBudgetPaise: input.orderBudgetPaise,
    deliveryAddress: input.deliveryAddress,
    deliveryCity: input.deliveryCity,
    deliveryLat: input.deliveryLat,
    deliveryLng: input.deliveryLng,
  });

  return sha256Hex(payload);
}

export function getHighValueThresholdPaise(overrideThresholdInr?: number): number {
  const rawEnvVal = process.env.ORDER_HIGH_VALUE_THRESHOLD_INR;
  const resolvedInr =
    overrideThresholdInr ?? (rawEnvVal ? Number(rawEnvVal) : env.ORDER_HIGH_VALUE_THRESHOLD_INR);
  return rupeesToPaise(Number.isFinite(resolvedInr) && resolvedInr > 0 ? resolvedInr : 2000);
}

export function isHighValueTotalPaise(totalPaise: number, overrideThresholdInr?: number): boolean {
  return totalPaise > getHighValueThresholdPaise(overrideThresholdInr);
}
