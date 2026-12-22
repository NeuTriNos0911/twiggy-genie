import type { DietType, DishVegType } from "@/db/schema";
import { sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import { rupeesToPaise } from "@/lib/money";
import { CommerceError } from "@/services/errors";

export const UNTRUSTED_MERCHANT_DATA_TAG = "untrusted_merchant_data" as const;
export type MerchantDataTrustTag = typeof UNTRUSTED_MERCHANT_DATA_TAG;

export interface GuardrailDishSubject {
  id: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: readonly string[];
}

export interface GuardrailRestaurantSubject {
  id: string;
  name: string;
  isOpen: boolean;
}

export interface GuardrailUserConstraints {
  diet: DietType;
  allergens: readonly string[];
}

export interface DishSafetyAssessment {
  safeForUser: boolean;
  dietCompatible: boolean;
  matchedAllergens: string[];
  blockedReasons: string[];
}

/**
 * Strips non-printable ASCII control characters from untrusted restaurant/dish strings
 * so embedded control sequences cannot pollute terminal, JSON, or prompt contexts.
 */
export function sanitizeUntrustedMerchantText(raw: string): string {
  return raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").trim();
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
  const blockedSet = new Set(userAllergens.map((a) => a.trim().toLowerCase()).filter(Boolean));
  const matches: string[] = [];
  for (const rawAllergen of dishAllergens) {
    const normalized = rawAllergen.trim().toLowerCase();
    if (normalized && blockedSet.has(normalized) && !matches.includes(normalized)) {
      matches.push(normalized);
    }
  }
  return matches;
}

export function assessDishSafetyForUser(
  user: GuardrailUserConstraints,
  dish: GuardrailDishSubject,
): DishSafetyAssessment {
  const dietCompatible = isDishCompatibleWithDiet(user.diet, dish);
  const matchedAllergens = findMatchingAllergens(user.allergens, dish.allergens);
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

  return {
    safeForUser: dietCompatible && matchedAllergens.length === 0,
    dietCompatible,
    matchedAllergens,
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
 * Throws `ALLERGEN_VIOLATION` or `DIET_VIOLATION` so neither an LLM nor an MCP client can bypass safety rules.
 */
export function assertDishSafeForUser(
  user: GuardrailUserConstraints,
  dish: GuardrailDishSubject,
): void {
  const matchedAllergens = findMatchingAllergens(user.allergens, dish.allergens);
  if (matchedAllergens.length > 0) {
    throw new CommerceError(
      "ALLERGEN_VIOLATION",
      422,
      `Cannot add "${dish.name}" (${dish.id}): contains user allergen(s) [${matchedAllergens.join(", ")}].`,
      {
        dishId: dish.id,
        matchedAllergens,
      },
    );
  }

  if (!isDishCompatibleWithDiet(user.diet, dish)) {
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

export function getHighValueThresholdPaise(overrideThresholdInr?: number): number {
  const rawEnvVal = process.env.ORDER_HIGH_VALUE_THRESHOLD_INR;
  const resolvedInr =
    overrideThresholdInr ?? (rawEnvVal ? Number(rawEnvVal) : env.ORDER_HIGH_VALUE_THRESHOLD_INR);
  return rupeesToPaise(Number.isFinite(resolvedInr) && resolvedInr > 0 ? resolvedInr : 2000);
}

export function isHighValueTotalPaise(totalPaise: number, overrideThresholdInr?: number): boolean {
  return totalPaise > getHighValueThresholdPaise(overrideThresholdInr);
}
