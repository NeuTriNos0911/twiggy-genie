import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db/index";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  restaurants,
  type DishVegType,
} from "@/db/schema";
import { normalizeCity } from "@/lib/cities";
import { paiseToRupees } from "@/lib/money";
import { getAuthenticatedProfile, type AuthenticatedContext } from "@/services/auth";
import { resolveDeliveryCoordinates } from "@/services/commerce";
import { CommerceError } from "@/services/errors";
import {
  aggregateOrderPrepMinutes,
  calculateDishEtaMinutes,
  calculateTravelMinutes,
  haversineDistanceKm,
  roundDistanceKm,
} from "@/services/geo";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  computeCanonicalCartHash,
  CROSS_CONTAMINATION_DISCLAIMER,
  isHighValueTotalPaise,
  normalizeSingleAllergen,
  sanitizeUntrustedMerchantText,
} from "@/services/guardrails";

import { assertCheckoutBudget, checkoutAllergens } from "@/services/checkout-constraints";

import { ensureAndLockUserCart, invalidatePendingConfirmations } from "@/services/cart-state";

export const MAX_ITEM_QUANTITY = 50;

const dishIdSchema = z.string().trim().min(1, "dishId is required").max(32);
const quantitySchema = z
  .number()
  .int("Quantity must be an integer")
  .min(1, "Quantity must be at least 1")
  .max(MAX_ITEM_QUANTITY, `Quantity cannot exceed ${MAX_ITEM_QUANTITY}`);

const statedAllergensSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(64)
      .transform((s) => normalizeSingleAllergen(s).value),
  )
  .max(25)
  .transform((arr) => Array.from(new Set(arr)))
  .optional();

/**
 * Single-Restaurant Cart Policy:
 * Mixed-restaurant carts are NOT supported. Every active cart is bound to at most one
 * `restaurantId` so kitchen prep time, courier pickup coordinates, and order lifecycle
 * correspond to a single fulfillment source. Passing `replaceCart: true` on `addCartItem`
 * atomically clears the old restaurant's items inside the same database transaction.
 *
 * Client-supplied prices, delivery addresses, or diet overrides are strictly rejected (`.strict()`):
 * all unit prices and totals come exclusively from authoritative PostgreSQL `dishes.price_paise`.
 */
export const addCartItemInputSchema = z
  .object({
    dishId: dishIdSchema,
    quantity: quantitySchema.default(1),
    replaceCart: z.boolean().default(false),
    statedAllergens: statedAllergensSchema,
  })
  .strict();

export const updateCartQuantityInputSchema = z
  .object({
    dishId: dishIdSchema,
    quantity: quantitySchema,
    statedAllergens: statedAllergensSchema,
  })
  .strict();

export const replaceCartItemInputSchema = z
  .object({
    oldDishId: dishIdSchema,
    newDishId: dishIdSchema,
    quantity: quantitySchema.default(1),
    statedAllergens: statedAllergensSchema,
  })
  .strict();

export type AddCartItemInput = z.input<typeof addCartItemInputSchema>;
export type UpdateCartQuantityInput = z.input<typeof updateCartQuantityInputSchema>;
export type ReplaceCartItemInput = z.input<typeof replaceCartItemInputSchema>;

export interface CartItemDto {
  dishId: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  quantity: number;
  unitPriceInr: number;
  unitPricePaise: number;
  lineTotalInr: number;
  lineTotalPaise: number;
  prepMinutes: number;
}

export interface CartSummaryDto {
  cartId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    distanceKm: number;
    travelMinutes: number;
  } | null;
  items: CartItemDto[];
  totalQuantity: number;
  subtotalInr: number;
  subtotalPaise: number;
  totalInr: number;
  totalPaise: number;
  prepMinutes: number | null;
  etaMinutes: number | null;
  cartHash: string | null;
  statedAllergens: string[];
  orderBudgetInr: number | null;
  defaultBudgetInr: number | null;
  exceedsUserBudget: boolean;
  requiresDefaultBudgetConfirmation: boolean;
  exceedsHighValueThreshold: boolean;
  hasActiveConfirmation: boolean;
  crossContaminationDisclaimer: string;
}

export interface CartServiceOptions {
  db?: AppDatabase;
  now?: Date;
  highValueThresholdInr?: number;
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const prefix = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    const code = issue?.path.includes("quantity") ? "INVALID_QUANTITY" : "VALIDATION_ERROR";
    throw new CommerceError(
      code,
      400,
      `${prefix}${issue?.message ?? "Invalid cart request payload."}`,
    );
  }
  return parsed.data;
}

type DbOrTx = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

async function loadDishAndRestaurant(tx: DbOrTx, dishId: string) {
  const rows = await tx
    .select({
      dish: dishes,
      restaurant: restaurants,
    })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(dishes.id, dishId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    throw new CommerceError("NOT_FOUND", 404, `Dish "${dishId}" was not found.`);
  }
  return row;
}

export async function buildCartSummary(
  dbOrTx: DbOrTx,
  auth: Pick<AuthenticatedContext, "userId">,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const now = options.now ?? new Date();
  const profile = await getAuthenticatedProfile(auth, { readDb: dbOrTx as AppDatabase });

  const [cartRow] = await dbOrTx.select().from(carts).where(eq(carts.userId, auth.userId)).limit(1);

  if (!cartRow) {
    return {
      cartId: null,
      restaurant: null,
      items: [],
      totalQuantity: 0,
      subtotalInr: 0,
      subtotalPaise: 0,
      totalInr: 0,
      totalPaise: 0,
      prepMinutes: null,
      etaMinutes: null,
      cartHash: null,
      statedAllergens: [],
      orderBudgetInr: null,
      defaultBudgetInr: profile.budget,
      exceedsUserBudget: false,
      requiresDefaultBudgetConfirmation: false,
      exceedsHighValueThreshold: false,
      hasActiveConfirmation: false,
      crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
    };
  }

  const itemRows = await dbOrTx
    .select({
      quantity: cartItems.quantity,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.cartId, cartRow.id));

  itemRows.sort((a, b) => a.dish.id.localeCompare(b.dish.id));

  if (itemRows.length === 0) {
    return {
      cartId: cartRow.id,
      restaurant: null,
      items: [],
      totalQuantity: 0,
      subtotalInr: 0,
      subtotalPaise: 0,
      totalInr: 0,
      totalPaise: 0,
      prepMinutes: null,
      etaMinutes: null,
      cartHash: null,
      statedAllergens: cartRow.statedAllergens,
      orderBudgetInr:
        cartRow.orderBudgetPaise === null ? null : paiseToRupees(cartRow.orderBudgetPaise),
      defaultBudgetInr: profile.budget,
      exceedsUserBudget: false,
      requiresDefaultBudgetConfirmation: false,
      exceedsHighValueThreshold: false,
      hasActiveConfirmation: false,
      crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
    };
  }

  const effectiveRestaurantId = cartRow.restaurantId ?? itemRows[0]!.dish.restaurantId;
  const [restaurantRow] = await dbOrTx
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, effectiveRestaurantId))
    .limit(1);

  if (!restaurantRow) {
    throw new CommerceError(
      "NOT_FOUND",
      404,
      `Restaurant "${effectiveRestaurantId}" referenced by cart no longer exists.`,
    );
  }

  const restaurantCity = normalizeCity(restaurantRow.city) ?? "Bengaluru";
  const deliveryCoords = resolveDeliveryCoordinates(profile, restaurantCity);
  const rawDistanceKm = haversineDistanceKm(deliveryCoords, {
    lat: restaurantRow.lat,
    lng: restaurantRow.lng,
  });
  const travelMinutes = calculateTravelMinutes(deliveryCoords, {
    lat: restaurantRow.lat,
    lng: restaurantRow.lng,
  });

  let subtotalPaise = 0;
  let totalQuantity = 0;

  const items: CartItemDto[] = itemRows.map(({ quantity, dish }) => {
    const unitPricePaise = dish.pricePaise;
    const lineTotalPaise = unitPricePaise * quantity;
    subtotalPaise += lineTotalPaise;
    totalQuantity += quantity;

    return {
      dishId: dish.id,
      name: sanitizeUntrustedMerchantText(dish.name),
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
      quantity,
      unitPriceInr: paiseToRupees(unitPricePaise),
      unitPricePaise,
      lineTotalInr: paiseToRupees(lineTotalPaise),
      lineTotalPaise,
      prepMinutes: dish.prepMinutes,
    };
  });

  const totalPaise = subtotalPaise;
  const prepMinutes = aggregateOrderPrepMinutes(items.map((i) => i.prepMinutes));
  const etaMinutes = calculateDishEtaMinutes(prepMinutes, travelMinutes);
  const cartHash = computeCanonicalCartHash(
    restaurantRow.id,
    items.map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
    })),
  );

  const activeConfirmations = await dbOrTx
    .select({ id: orderConfirmations.id })
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.userId, auth.userId),
        eq(orderConfirmations.cartId, cartRow.id),
        eq(orderConfirmations.cartHash, cartHash),
        isNull(orderConfirmations.consumedAt),
        gt(orderConfirmations.expiresAt, now),
      ),
    )
    .limit(1);

  const exceedsUserBudget = profile.budgetPaise !== null ? totalPaise > profile.budgetPaise : false;

  return {
    cartId: cartRow.id,
    restaurant: {
      id: restaurantRow.id,
      name: sanitizeUntrustedMerchantText(restaurantRow.name),
      city: restaurantRow.city,
      cuisine: sanitizeUntrustedMerchantText(restaurantRow.cuisine),
      isOpen: restaurantRow.isOpen,
      distanceKm: roundDistanceKm(rawDistanceKm),
      travelMinutes,
    },
    items,
    totalQuantity,
    subtotalInr: paiseToRupees(subtotalPaise),
    subtotalPaise,
    totalInr: paiseToRupees(totalPaise),
    totalPaise,
    prepMinutes,
    etaMinutes,
    cartHash,
    statedAllergens: cartRow.statedAllergens,
    orderBudgetInr:
      cartRow.orderBudgetPaise === null ? null : paiseToRupees(cartRow.orderBudgetPaise),
    defaultBudgetInr: profile.budget,
    exceedsUserBudget,
    requiresDefaultBudgetConfirmation: exceedsUserBudget,
    exceedsHighValueThreshold: isHighValueTotalPaise(totalPaise, options.highValueThresholdInr),
    hasActiveConfirmation: activeConfirmations.length > 0,
    crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
  };
}

export async function getActiveCart(
  auth: Pick<AuthenticatedContext, "userId">,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const db = options.db ?? getDb();
  return buildCartSummary(db, auth, options);
}

export async function addCartItem(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const input = parseOrThrow(addCartItemInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const lockedCart = await ensureAndLockUserCart(tx, auth.userId);
    const profile = await getAuthenticatedProfile(auth, { readDb: tx as unknown as AppDatabase });
    const { dish, restaurant } = await loadDishAndRestaurant(tx, input.dishId);

    // Deterministic code guardrails: availability, stored & stated allergens, fail-safe unknown check, diet
    assertRestaurantOpen(restaurant);
    assertDishSafeForUser(
      {
        diet: profile.diet,
        allergens: profile.allergens,
        statedAllergens: checkoutAllergens(lockedCart, input.statedAllergens),
      },
      dish,
    );

    const existingItems = await tx
      .select()
      .from(cartItems)
      .where(eq(cartItems.cartId, lockedCart.id));

    if (
      existingItems.length > 0 &&
      lockedCart.restaurantId !== null &&
      lockedCart.restaurantId !== restaurant.id
    ) {
      if (!input.replaceCart) {
        throw new CommerceError(
          "RESTAURANT_CONFLICT",
          409,
          `Cart already contains items from restaurant "${lockedCart.restaurantId}". Pass replaceCart=true to replace the cart with items from "${restaurant.id}".`,
          {
            currentRestaurantId: lockedCart.restaurantId,
            requestedRestaurantId: restaurant.id,
          },
        );
      }
      await tx.delete(cartItems).where(eq(cartItems.cartId, lockedCart.id));
    }

    const matchingExisting =
      lockedCart.restaurantId === restaurant.id
        ? existingItems.find((i) => i.dishId === dish.id)
        : undefined;

    if (matchingExisting) {
      const nextQuantity = matchingExisting.quantity + input.quantity;
      if (nextQuantity > MAX_ITEM_QUANTITY) {
        throw new CommerceError(
          "INVALID_QUANTITY",
          400,
          `Total quantity for dish "${dish.id}" cannot exceed ${MAX_ITEM_QUANTITY}.`,
        );
      }
      await tx
        .update(cartItems)
        .set({ quantity: nextQuantity, updatedAt: now })
        .where(eq(cartItems.id, matchingExisting.id));
    } else {
      await tx.insert(cartItems).values({
        cartId: lockedCart.id,
        dishId: dish.id,
        quantity: input.quantity,
        updatedAt: now,
      });
    }

    await tx
      .update(carts)
      .set({ restaurantId: restaurant.id, updatedAt: now })
      .where(eq(carts.id, lockedCart.id));

    await invalidatePendingConfirmations(tx, auth.userId);

    const summary = await buildCartSummary(tx, auth, { ...options, now });
    assertCheckoutBudget(summary.totalPaise, lockedCart.orderBudgetPaise);
    return summary;
  });
}

export async function updateCartItemQuantity(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const input = parseOrThrow(updateCartQuantityInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const lockedCart = await ensureAndLockUserCart(tx, auth.userId);
    const profile = await getAuthenticatedProfile(auth, { readDb: tx as unknown as AppDatabase });

    const [existingItem] = await tx
      .select()
      .from(cartItems)
      .where(and(eq(cartItems.cartId, lockedCart.id), eq(cartItems.dishId, input.dishId)))
      .limit(1);

    if (!existingItem) {
      throw new CommerceError(
        "NOT_FOUND",
        404,
        `Dish "${input.dishId}" is not present in the active cart.`,
      );
    }

    const { dish, restaurant } = await loadDishAndRestaurant(tx, input.dishId);
    assertRestaurantOpen(restaurant);
    assertDishSafeForUser(
      {
        diet: profile.diet,
        allergens: profile.allergens,
        statedAllergens: checkoutAllergens(lockedCart, input.statedAllergens),
      },
      dish,
    );

    await tx
      .update(cartItems)
      .set({ quantity: input.quantity, updatedAt: now })
      .where(eq(cartItems.id, existingItem.id));

    await tx.update(carts).set({ updatedAt: now }).where(eq(carts.id, lockedCart.id));
    await invalidatePendingConfirmations(tx, auth.userId);

    const summary = await buildCartSummary(tx, auth, { ...options, now });
    assertCheckoutBudget(summary.totalPaise, lockedCart.orderBudgetPaise);
    return summary;
  });
}

export async function removeCartItem(
  auth: Pick<AuthenticatedContext, "userId">,
  rawDishId: unknown,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const dishId = parseOrThrow(dishIdSchema, rawDishId);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const lockedCart = await ensureAndLockUserCart(tx, auth.userId);

    const deleted = await tx
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, lockedCart.id), eq(cartItems.dishId, dishId)))
      .returning({ id: cartItems.id });

    if (deleted.length === 0) {
      throw new CommerceError(
        "NOT_FOUND",
        404,
        `Dish "${dishId}" is not present in the active cart.`,
      );
    }

    const remaining = await tx
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, lockedCart.id))
      .limit(1);

    await tx
      .update(carts)
      .set({
        restaurantId: remaining.length === 0 ? null : lockedCart.restaurantId,
        updatedAt: now,
      })
      .where(eq(carts.id, lockedCart.id));

    await invalidatePendingConfirmations(tx, auth.userId);

    return buildCartSummary(tx, auth, { ...options, now });
  });
}

export async function replaceCartItem(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const input = parseOrThrow(replaceCartItemInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const lockedCart = await ensureAndLockUserCart(tx, auth.userId);
    const profile = await getAuthenticatedProfile(auth, { readDb: tx as unknown as AppDatabase });

    const allItems = await tx.select().from(cartItems).where(eq(cartItems.cartId, lockedCart.id));

    const oldItem = allItems.find((item) => item.dishId === input.oldDishId);
    if (!oldItem) {
      throw new CommerceError(
        "NOT_FOUND",
        404,
        `Dish "${input.oldDishId}" is not present in the active cart and cannot be replaced.`,
      );
    }

    const { dish: newDish, restaurant: newRestaurant } = await loadDishAndRestaurant(
      tx,
      input.newDishId,
    );
    assertRestaurantOpen(newRestaurant);
    assertDishSafeForUser(
      {
        diet: profile.diet,
        allergens: profile.allergens,
        statedAllergens: checkoutAllergens(lockedCart, input.statedAllergens),
      },
      newDish,
    );

    const otherItems = allItems.filter((item) => item.dishId !== input.oldDishId);
    if (otherItems.length > 0 && lockedCart.restaurantId !== newRestaurant.id) {
      throw new CommerceError(
        "RESTAURANT_CONFLICT",
        409,
        `Cannot replace "${input.oldDishId}" with "${input.newDishId}" from restaurant "${newRestaurant.id}" while other items from "${lockedCart.restaurantId}" remain in the cart.`,
        {
          currentRestaurantId: lockedCart.restaurantId,
          requestedRestaurantId: newRestaurant.id,
        },
      );
    }

    if (input.oldDishId === input.newDishId) {
      await tx
        .update(cartItems)
        .set({ quantity: input.quantity, updatedAt: now })
        .where(eq(cartItems.id, oldItem.id));
    } else {
      await tx.delete(cartItems).where(eq(cartItems.id, oldItem.id));

      const existingTarget = otherItems.find((item) => item.dishId === input.newDishId);
      if (existingTarget) {
        const mergedQuantity = existingTarget.quantity + input.quantity;
        if (mergedQuantity > MAX_ITEM_QUANTITY) {
          throw new CommerceError(
            "INVALID_QUANTITY",
            400,
            `Total quantity for dish "${input.newDishId}" cannot exceed ${MAX_ITEM_QUANTITY}.`,
          );
        }
        await tx
          .update(cartItems)
          .set({ quantity: mergedQuantity, updatedAt: now })
          .where(eq(cartItems.id, existingTarget.id));
      } else {
        await tx.insert(cartItems).values({
          cartId: lockedCart.id,
          dishId: newDish.id,
          quantity: input.quantity,
          updatedAt: now,
        });
      }
    }

    await tx
      .update(carts)
      .set({ restaurantId: newRestaurant.id, updatedAt: now })
      .where(eq(carts.id, lockedCart.id));

    await invalidatePendingConfirmations(tx, auth.userId);

    const summary = await buildCartSummary(tx, auth, { ...options, now });
    assertCheckoutBudget(summary.totalPaise, lockedCart.orderBudgetPaise);
    return summary;
  });
}

export async function clearCart(
  auth: Pick<AuthenticatedContext, "userId">,
  options: CartServiceOptions = {},
): Promise<CartSummaryDto> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const lockedCart = await ensureAndLockUserCart(tx, auth.userId);
    await tx.delete(cartItems).where(eq(cartItems.cartId, lockedCart.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, orderBudgetPaise: null, updatedAt: now })
      .where(eq(carts.id, lockedCart.id));
    await invalidatePendingConfirmations(tx, auth.userId);

    return buildCartSummary(tx, auth, { ...options, now });
  });
}
