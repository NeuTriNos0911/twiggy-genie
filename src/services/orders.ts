import crypto from "node:crypto";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db/index";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  orderStatusHistory,
  restaurants,
  type OrderStatus,
} from "@/db/schema";
import { getCityMetadata, normalizeCity } from "@/lib/cities";
import { env } from "@/lib/env";
import { paiseToRupees, rupeesToPaise } from "@/lib/money";
import { getAuthenticatedProfile, type AuthenticatedContext } from "@/services/auth";
import { MAX_ITEM_QUANTITY } from "@/services/cart";
import { resolveDeliveryCoordinates } from "@/services/commerce";
import { CommerceError } from "@/services/errors";
import {
  aggregateOrderPrepMinutes,
  calculateDishEtaMinutes,
  calculateTravelMinutes,
} from "@/services/geo";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  computeCanonicalCartHash,
  computeConfirmationBindingHash,
  CROSS_CONTAMINATION_DISCLAIMER,
  getHighValueThresholdPaise,
  isHighValueTotalPaise,
  normalizeAllergenList,
  normalizeSingleAllergen,
  sanitizeUntrustedMerchantText,
} from "@/services/guardrails";
import {
  buildOrderTimeline,
  computeRemainingDeliveryMinutes,
  isOrderStatusCancellable,
  syncOrderLifecycleInTx,
  type OrderTimelineEntryDto,
} from "@/services/order-simulator";

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

const orderBudgetInrSchema = z
  .number()
  .int("orderBudgetInr must be an integer rupee amount")
  .positive("orderBudgetInr must be greater than 0")
  .max(1_000_000)
  .optional();

export const previewOrderInputSchema = z
  .object({
    orderBudgetInr: orderBudgetInrSchema,
    statedAllergens: statedAllergensSchema,
  })
  .strict();

export const acknowledgeConfirmationInputSchema = z
  .object({
    confirmHighValue: z.boolean().optional(),
    confirmDefaultBudgetExceeded: z.boolean().optional(),
  })
  .strict();

export const placeOrderInputSchema = z
  .object({
    confirmationId: z.string().trim().min(1, "confirmationId is required").max(128),
    confirmHighValue: z.boolean().optional(),
    confirmDefaultBudgetExceeded: z.boolean().optional(),
    orderBudgetInr: orderBudgetInrSchema,
    statedAllergens: statedAllergensSchema,
  })
  .strict();

export const listOrdersInputSchema = z
  .object({
    limit: z.number().int().min(1).max(50).default(10),
    offset: z.number().int().min(0).max(1000).default(0),
    confirmationId: z.string().regex(uuidRegex).optional(),
  })
  .strict();

export const cancelOrderInputSchema = z
  .object({
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export type PreviewOrderInput = z.input<typeof previewOrderInputSchema>;
export type AcknowledgeConfirmationInput = z.input<typeof acknowledgeConfirmationInputSchema>;
export type PlaceOrderInput = z.input<typeof placeOrderInputSchema>;
export type ListOrdersInput = z.input<typeof listOrdersInputSchema>;
export type CancelOrderInput = z.input<typeof cancelOrderInputSchema>;

export interface OrderLineItemDto {
  dishId: string;
  name: string;
  quantity: number;
  unitPriceInr: number;
  unitPricePaise: number;
  lineTotalInr: number;
  lineTotalPaise: number;
}

export type AcknowledgementState = "not_required" | "pending_acknowledgement" | "acknowledged";

export interface OrderPreviewDto {
  confirmationId: string;
  expiresAt: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    isOpen: boolean;
  };
  deliveryAddress: string;
  deliveryCoordinates: {
    lat: number;
    lng: number;
  };
  items: OrderLineItemDto[];
  subtotalInr: number;
  subtotalPaise: number;
  totalInr: number;
  totalPaise: number;
  etaMinutes: number;
  defaultBudgetInr: number | null;
  orderBudgetInr: number | null;
  highValueThresholdInr: number;
  exceedsUserBudget: boolean;
  requiresDefaultBudgetConfirmation: boolean;
  defaultBudgetState: AcknowledgementState;
  requiresHighValueConfirmation: boolean;
  highValueState: AcknowledgementState;
  crossContaminationDisclaimer: string;
  warning?: string;
}

export interface OrderStatusHistoryEntryDto {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actor: string;
  note: string | null;
  occurredAt: string;
}

export interface OrderDetailDto {
  orderId: string;
  confirmationId: string;
  cartHash: string | null;
  status: OrderStatus;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  deliveryAddress: string;
  deliveryCoordinates: {
    lat: number;
    lng: number;
  };
  items: OrderLineItemDto[];
  subtotalInr: number;
  subtotalPaise: number;
  totalInr: number;
  totalPaise: number;
  etaMinutes: number;
  remainingMinutes: number;
  placedAt: string;
  cancelledAt: string | null;
  cancellationReason: string | null;
  timeline: OrderTimelineEntryDto[];
  statusHistory: OrderStatusHistoryEntryDto[];
}

export interface OrderHistoryResultDto {
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
  orders: OrderDetailDto[];
}

export interface CancelOrderResultDto {
  order: OrderDetailDto;
  refundSummary: {
    refundAmountInr: number;
    refundAmountPaise: number;
    status: "INITIATED";
  };
}

export interface OrderServiceOptions {
  db?: AppDatabase;
  now?: Date;
  confirmationTtlSeconds?: number;
  highValueThresholdInr?: number;
}

const storedConfirmationSnapshotSchema = z.object({
  bindingHash: z.string().min(64),
  cartUpdatedAtIso: z.string(),
  diet: z.enum(["veg", "nonveg", "jain", "eggetarian"]),
  profileAllergens: z.array(z.string()),
  statedAllergens: z.array(z.string()),
  defaultBudgetPaise: z.number().int().nullable(),
  orderBudgetPaise: z.number().int().nullable(),
  highValueThresholdPaise: z.number().int().positive(),
  requiresDefaultBudgetConfirm: z.boolean(),
  defaultBudgetAcknowledgedAt: z.string().nullable(),
  requiresHighValueConfirm: z.boolean(),
  highValueAcknowledgedAt: z.string().nullable(),
  restaurantId: z.string(),
  restaurantName: z.string(),
  restaurantCity: z.string(),
  deliveryAddress: z.string(),
  deliveryLat: z.number(),
  deliveryLng: z.number(),
  items: z.array(
    z.object({
      dishId: z.string(),
      name: z.string(),
      quantity: z.number().int().positive(),
      unitPriceInr: z.number(),
      unitPricePaise: z.number().int().nonnegative(),
      lineTotalInr: z.number(),
      lineTotalPaise: z.number().int().nonnegative(),
    }),
  ),
});

type StoredConfirmationSnapshot = z.infer<typeof storedConfirmationSnapshotSchema>;

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const prefix = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw new CommerceError(
      "VALIDATION_ERROR",
      400,
      `${prefix}${issue?.message ?? "Invalid order request payload."}`,
    );
  }
  return parsed.data;
}

function resolveConfirmationTtlSeconds(override?: number): number {
  if (override !== undefined) {
    return override;
  }
  const rawEnv = process.env.CONFIRMATION_TTL_SECONDS;
  if (rawEnv) {
    const num = Number(rawEnv);
    if (Number.isInteger(num) && num >= 60 && num <= 1800) {
      return num;
    }
  }
  return env.CONFIRMATION_TTL_SECONDS;
}

function buildConfirmationWarnings(params: {
  totalPaise: number;
  requiresHighValueConfirmation: boolean;
  highValueThresholdPaise: number;
  requiresDefaultBudgetConfirmation: boolean;
  defaultBudgetPaise: number | null;
}): string | undefined {
  const warnings: string[] = [];
  if (params.requiresHighValueConfirmation) {
    warnings.push(
      `Order total ₹${paiseToRupees(params.totalPaise)} exceeds high-value threshold (₹${paiseToRupees(params.highValueThresholdPaise)}); explicit high-value confirmation is required before placing this order.`,
    );
  }
  if (params.requiresDefaultBudgetConfirmation && params.defaultBudgetPaise !== null) {
    warnings.push(
      `Order total ₹${paiseToRupees(params.totalPaise)} exceeds your stored default budget of ₹${paiseToRupees(params.defaultBudgetPaise)}; intentional user confirmation is required before proceeding.`,
    );
  }
  return warnings.length > 0 ? warnings.join(" ") : undefined;
}

function formatPreviewFromSnapshot(
  confirmationId: string,
  expiresAt: Date,
  subtotalPaise: number,
  totalPaise: number,
  etaMinutes: number,
  isOpen: boolean,
  snap: StoredConfirmationSnapshot,
): OrderPreviewDto {
  const defaultBudgetState: AcknowledgementState = !snap.requiresDefaultBudgetConfirm
    ? "not_required"
    : snap.defaultBudgetAcknowledgedAt
      ? "acknowledged"
      : "pending_acknowledgement";

  const highValueState: AcknowledgementState = !snap.requiresHighValueConfirm
    ? "not_required"
    : snap.highValueAcknowledgedAt
      ? "acknowledged"
      : "pending_acknowledgement";

  const warning = buildConfirmationWarnings({
    totalPaise,
    requiresHighValueConfirmation: snap.requiresHighValueConfirm,
    highValueThresholdPaise: snap.highValueThresholdPaise,
    requiresDefaultBudgetConfirmation: snap.requiresDefaultBudgetConfirm,
    defaultBudgetPaise: snap.defaultBudgetPaise,
  });

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    restaurant: {
      id: snap.restaurantId,
      name: snap.restaurantName,
      city: snap.restaurantCity,
      isOpen,
    },
    deliveryAddress: snap.deliveryAddress,
    deliveryCoordinates: {
      lat: snap.deliveryLat,
      lng: snap.deliveryLng,
    },
    items: snap.items,
    subtotalInr: paiseToRupees(subtotalPaise),
    subtotalPaise,
    totalInr: paiseToRupees(totalPaise),
    totalPaise,
    etaMinutes,
    defaultBudgetInr:
      snap.defaultBudgetPaise !== null ? paiseToRupees(snap.defaultBudgetPaise) : null,
    orderBudgetInr: snap.orderBudgetPaise !== null ? paiseToRupees(snap.orderBudgetPaise) : null,
    highValueThresholdInr: paiseToRupees(snap.highValueThresholdPaise),
    exceedsUserBudget: snap.requiresDefaultBudgetConfirm,
    requiresDefaultBudgetConfirmation: snap.requiresDefaultBudgetConfirm,
    defaultBudgetState,
    requiresHighValueConfirmation: snap.requiresHighValueConfirm,
    highValueState,
    crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
    ...(warning ? { warning } : {}),
  };
}

type DbOrTx = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

async function hydrateOrders(
  tx: DbOrTx,
  orderRows: Array<typeof orders.$inferSelect>,
  now: Date,
): Promise<OrderDetailDto[]> {
  if (orderRows.length === 0) {
    return [];
  }

  const orderIds = orderRows.map((o) => o.id);
  const restaurantIds = Array.from(new Set(orderRows.map((o) => o.restaurantId)));
  const confirmationIds = Array.from(new Set(orderRows.map((o) => o.confirmationId)));

  const [restaurantRows, itemRows, historyRows, confirmationRows] = await Promise.all([
    tx.select().from(restaurants).where(inArray(restaurants.id, restaurantIds)),
    tx.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    tx.select().from(orderStatusHistory).where(inArray(orderStatusHistory.orderId, orderIds)),
    tx
      .select({
        id: orderConfirmations.id,
        cartHash: orderConfirmations.cartHash,
      })
      .from(orderConfirmations)
      .where(inArray(orderConfirmations.id, confirmationIds)),
  ]);

  const restaurantMap = new Map(restaurantRows.map((r) => [r.id, r]));
  const confirmationHashMap = new Map(confirmationRows.map((c) => [c.id, c.cartHash]));
  const itemsByOrder = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const item of itemRows) {
    const list = itemsByOrder.get(item.orderId);
    if (list) {
      list.push(item);
    } else {
      itemsByOrder.set(item.orderId, [item]);
    }
  }

  const historyByOrder = new Map<string, Array<typeof orderStatusHistory.$inferSelect>>();
  for (const entry of historyRows) {
    const list = historyByOrder.get(entry.orderId);
    if (list) {
      list.push(entry);
    } else {
      historyByOrder.set(entry.orderId, [entry]);
    }
  }

  return orderRows.map((orderRow) => {
    const rest = restaurantMap.get(orderRow.restaurantId);
    const items = (itemsByOrder.get(orderRow.id) ?? []).sort((a, b) =>
      a.dishId.localeCompare(b.dishId),
    );
    const history = (historyByOrder.get(orderRow.id) ?? []).sort(
      (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id),
    );

    return {
      orderId: orderRow.id,
      confirmationId: orderRow.confirmationId,
      cartHash: confirmationHashMap.get(orderRow.confirmationId) ?? null,
      status: orderRow.status,
      restaurant: {
        id: orderRow.restaurantId,
        name: rest ? sanitizeUntrustedMerchantText(rest.name) : orderRow.restaurantId,
        city: rest?.city ?? "Bengaluru",
        cuisine: rest ? sanitizeUntrustedMerchantText(rest.cuisine) : "Unknown",
      },
      deliveryAddress: orderRow.deliveryAddressSnapshot,
      deliveryCoordinates: {
        lat: orderRow.deliveryLat,
        lng: orderRow.deliveryLng,
      },
      items: items.map((i) => ({
        dishId: i.dishId,
        name: sanitizeUntrustedMerchantText(i.dishNameSnapshot),
        quantity: i.quantity,
        unitPriceInr: paiseToRupees(i.unitPricePaise),
        unitPricePaise: i.unitPricePaise,
        lineTotalInr: paiseToRupees(i.lineTotalPaise),
        lineTotalPaise: i.lineTotalPaise,
      })),
      subtotalInr: paiseToRupees(orderRow.subtotalPaise),
      subtotalPaise: orderRow.subtotalPaise,
      totalInr: paiseToRupees(orderRow.totalPaise),
      totalPaise: orderRow.totalPaise,
      etaMinutes: orderRow.etaMinutes,
      remainingMinutes: computeRemainingDeliveryMinutes(
        orderRow.placedAt,
        orderRow.etaMinutes,
        orderRow.status,
        now,
      ),
      placedAt: orderRow.placedAt.toISOString(),
      cancelledAt: orderRow.cancelledAt ? orderRow.cancelledAt.toISOString() : null,
      cancellationReason: orderRow.cancellationReason,
      timeline: buildOrderTimeline(orderRow.placedAt, orderRow.cancelledAt, orderRow.status),
      statusHistory: history.map((h) => ({
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        actor: h.actor,
        note: h.note,
        occurredAt: h.occurredAt.toISOString(),
      })),
    };
  });
}

/**
 * Validates the authenticated user's cart against all safety, budget, and availability guardrails
 * and issues a CSPRNG single-use, TTL-bound `confirmationId` bound to user identity, cart version,
 * authoritative prices, profile restrictions, and delivery address.
 */
export async function previewOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown = {},
  options: OrderServiceOptions = {},
): Promise<OrderPreviewDto> {
  const input = parseOrThrow(previewOrderInputSchema, rawInput ?? {});
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();
  const ttlSeconds = resolveConfirmationTtlSeconds(options.confirmationTtlSeconds);
  const highValueThresholdPaise = getHighValueThresholdPaise(options.highValueThresholdInr);

  return db.transaction(async (tx) => {
    const profile = await getAuthenticatedProfile(auth, { readDb: tx as unknown as AppDatabase });

    const [lockedCart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, auth.userId))
      .for("update")
      .limit(1);

    if (!lockedCart) {
      throw new CommerceError("EMPTY_CART", 409, "Cannot preview order: cart is empty.");
    }

    const itemRows = await tx
      .select({
        quantity: cartItems.quantity,
        dish: dishes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
      .where(eq(cartItems.cartId, lockedCart.id));

    itemRows.sort((a, b) => a.dish.id.localeCompare(b.dish.id));

    if (itemRows.length === 0) {
      throw new CommerceError("EMPTY_CART", 409, "Cannot preview order: cart is empty.");
    }

    const restaurantId = lockedCart.restaurantId ?? itemRows[0]!.dish.restaurantId;
    const [restaurantRow] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1);

    if (!restaurantRow) {
      throw new CommerceError("NOT_FOUND", 404, `Restaurant "${restaurantId}" was not found.`);
    }

    // Revalidate availability, quantities, dietary rules, and stored/stated allergens
    assertRestaurantOpen(restaurantRow);
    const statedAllergens = input.statedAllergens ?? [];
    for (const { quantity, dish } of itemRows) {
      if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_ITEM_QUANTITY) {
        throw new CommerceError(
          "INVALID_QUANTITY",
          400,
          `Invalid quantity ${quantity} for dish "${dish.id}".`,
        );
      }
      if (dish.restaurantId !== restaurantRow.id) {
        throw new CommerceError(
          "RESTAURANT_CONFLICT",
          409,
          "Cart contains items from multiple restaurants.",
        );
      }
      assertDishSafeForUser(
        {
          diet: profile.diet,
          allergens: profile.allergens,
          statedAllergens,
        },
        dish,
      );
    }

    const restaurantCity = normalizeCity(restaurantRow.city) ?? "Bengaluru";
    const deliveryCoords = resolveDeliveryCoordinates(profile, restaurantCity);
    const deliveryAddress =
      profile.address?.addressLine ?? getCityMetadata(restaurantCity).defaultAddressLine;

    const travelMinutes = calculateTravelMinutes(deliveryCoords, {
      lat: restaurantRow.lat,
      lng: restaurantRow.lng,
    });

    let subtotalPaise = 0;
    const lineItems: OrderLineItemDto[] = itemRows.map(({ quantity, dish }) => {
      const unitPricePaise = dish.pricePaise;
      const lineTotalPaise = unitPricePaise * quantity;
      subtotalPaise += lineTotalPaise;
      return {
        dishId: dish.id,
        name: sanitizeUntrustedMerchantText(dish.name),
        quantity,
        unitPriceInr: paiseToRupees(unitPricePaise),
        unitPricePaise,
        lineTotalInr: paiseToRupees(lineTotalPaise),
        lineTotalPaise,
      };
    });

    const totalPaise = subtotalPaise;
    const orderBudgetPaise =
      input.orderBudgetInr !== undefined ? rupeesToPaise(input.orderBudgetInr) : null;

    // Explicit user-specified order budget must never be silently exceeded
    if (orderBudgetPaise !== null && totalPaise > orderBudgetPaise) {
      throw new CommerceError(
        "ORDER_BUDGET_EXCEEDED",
        422,
        `Order total ₹${paiseToRupees(totalPaise)} exceeds your explicit order budget of ₹${input.orderBudgetInr}. Adjust cart items or explicitly update your budget.`,
        {
          totalInr: paiseToRupees(totalPaise),
          orderBudgetInr: input.orderBudgetInr,
        },
      );
    }

    const prepMinutes = aggregateOrderPrepMinutes(itemRows.map((i) => i.dish.prepMinutes));
    const etaMinutes = calculateDishEtaMinutes(prepMinutes, travelMinutes);
    const cartHash = computeCanonicalCartHash(
      restaurantRow.id,
      lineItems.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.unitPricePaise,
      })),
    );

    const normalizedStated = normalizeAllergenList(statedAllergens).allNormalized;
    const normalizedProfileAllergens = normalizeAllergenList(profile.allergens).allNormalized;
    const cartUpdatedAtIso = lockedCart.updatedAt.toISOString();

    const bindingHash = computeConfirmationBindingHash({
      userId: auth.userId,
      cartId: lockedCart.id,
      cartUpdatedAtIso,
      cartHash,
      diet: profile.diet,
      profileAllergens: normalizedProfileAllergens,
      statedAllergens: normalizedStated,
      defaultBudgetPaise: profile.budgetPaise,
      orderBudgetPaise,
      deliveryAddress,
      deliveryCity: restaurantCity,
      deliveryLat: deliveryCoords.lat,
      deliveryLng: deliveryCoords.lng,
    });

    const requiresHighValueConfirmation = isHighValueTotalPaise(
      totalPaise,
      options.highValueThresholdInr,
    );
    const requiresDefaultBudgetConfirmation =
      profile.budgetPaise !== null ? totalPaise > profile.budgetPaise : false;

    const confirmationId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    const snapshot: StoredConfirmationSnapshot = {
      bindingHash,
      cartUpdatedAtIso,
      diet: profile.diet,
      profileAllergens: normalizedProfileAllergens,
      statedAllergens: normalizedStated,
      defaultBudgetPaise: profile.budgetPaise,
      orderBudgetPaise,
      highValueThresholdPaise,
      requiresDefaultBudgetConfirm: requiresDefaultBudgetConfirmation,
      defaultBudgetAcknowledgedAt: null,
      requiresHighValueConfirm: requiresHighValueConfirmation,
      highValueAcknowledgedAt: null,
      restaurantId: restaurantRow.id,
      restaurantName: sanitizeUntrustedMerchantText(restaurantRow.name),
      restaurantCity,
      deliveryAddress,
      deliveryLat: deliveryCoords.lat,
      deliveryLng: deliveryCoords.lng,
      items: lineItems,
    };

    // Replace any previous unconsumed preview tokens for this user
    await tx
      .delete(orderConfirmations)
      .where(
        and(eq(orderConfirmations.userId, auth.userId), isNull(orderConfirmations.consumedAt)),
      );

    await tx.insert(orderConfirmations).values({
      id: confirmationId,
      userId: auth.userId,
      cartId: lockedCart.id,
      restaurantId: restaurantRow.id,
      cartHash,
      subtotalPaise,
      totalPaise,
      etaMinutes,
      requiresHighValueConfirm: requiresHighValueConfirmation,
      snapshotJson: snapshot,
      expiresAt,
      createdAt: now,
    });

    return formatPreviewFromSnapshot(
      confirmationId,
      expiresAt,
      subtotalPaise,
      totalPaise,
      etaMinutes,
      restaurantRow.isOpen,
      snapshot,
    );
  });
}

/**
 * Records an explicit, separate user acknowledgement for high-value (>₹2,000) and/or
 * default-budget-exceeded orders after verifying the confirmation is still valid, unexpired,
 * unconsumed, and matches the live cart, prices, profile restrictions, and delivery address.
 */
export async function acknowledgeOrderConfirmation(
  auth: Pick<AuthenticatedContext, "userId">,
  rawConfirmationId: unknown,
  rawInput: unknown = {},
  options: OrderServiceOptions = {},
): Promise<OrderPreviewDto> {
  if (typeof rawConfirmationId !== "string" || !uuidRegex.test(rawConfirmationId.trim())) {
    throw new CommerceError("INVALID_CONFIRMATION", 409, "Confirmation ID is invalid.");
  }
  const confirmationId = rawConfirmationId.trim();
  const input = parseOrThrow(acknowledgeConfirmationInputSchema, rawInput ?? {});
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const profile = await getAuthenticatedProfile(auth, { readDb: tx as unknown as AppDatabase });

    const [lockedCart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, auth.userId))
      .for("update")
      .limit(1);

    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, confirmationId))
      .for("update")
      .limit(1);

    if (!confirmation || confirmation.userId !== auth.userId) {
      throw new CommerceError(
        "INVALID_CONFIRMATION",
        409,
        "Confirmation ID is invalid or does not belong to the authenticated user.",
      );
    }

    if (confirmation.consumedAt !== null) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        409,
        "Confirmation ID has already been consumed by a placed order.",
      );
    }

    if (confirmation.expiresAt.getTime() <= now.getTime()) {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        409,
        "Confirmation ID has expired. Run preview_order again.",
      );
    }

    const parsedSnap = storedConfirmationSnapshotSchema.safeParse(confirmation.snapshotJson);
    if (!parsedSnap.success) {
      throw new CommerceError("INVALID_CONFIRMATION", 409, "Confirmation snapshot is corrupted.");
    }
    const snap = parsedSnap.data;

    if (!confirmation.cartId) {
      throw new CommerceError(
        "INVALID_CONFIRMATION",
        409,
        "Group order confirmations must be confirmed and placed through the group order endpoint.",
      );
    }

    if (!lockedCart || lockedCart.id !== confirmation.cartId) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Cart state has changed since preview_order was executed.",
      );
    }

    const itemRows = await tx
      .select({ quantity: cartItems.quantity, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
      .where(eq(cartItems.cartId, lockedCart.id));
    itemRows.sort((a, b) => a.dish.id.localeCompare(b.dish.id));

    if (itemRows.length === 0) {
      throw new CommerceError("CART_CHANGED_SINCE_PREVIEW", 409, "Cart is empty.");
    }

    const [restaurantRow] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, confirmation.restaurantId))
      .limit(1);

    if (!restaurantRow) {
      throw new CommerceError(
        "NOT_FOUND",
        404,
        `Restaurant "${confirmation.restaurantId}" was not found.`,
      );
    }

    assertRestaurantOpen(restaurantRow);
    for (const { dish } of itemRows) {
      assertDishSafeForUser(
        {
          diet: profile.diet,
          allergens: profile.allergens,
          statedAllergens: snap.statedAllergens,
        },
        dish,
      );
    }

    const liveCartHash = computeCanonicalCartHash(
      restaurantRow.id,
      itemRows.map(({ quantity, dish }) => ({
        dishId: dish.id,
        quantity,
        unitPricePaise: dish.pricePaise,
      })),
    );
    if (liveCartHash !== confirmation.cartHash) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Cart contents or authoritative prices changed since preview_order.",
      );
    }

    const restaurantCity = normalizeCity(restaurantRow.city) ?? "Bengaluru";
    const deliveryCoords = resolveDeliveryCoordinates(profile, restaurantCity);
    const deliveryAddress =
      profile.address?.addressLine ?? getCityMetadata(restaurantCity).defaultAddressLine;

    const liveBindingHash = computeConfirmationBindingHash({
      userId: auth.userId,
      cartId: lockedCart.id,
      cartUpdatedAtIso: lockedCart.updatedAt.toISOString(),
      cartHash: liveCartHash,
      diet: profile.diet,
      profileAllergens: profile.allergens,
      statedAllergens: snap.statedAllergens,
      defaultBudgetPaise: profile.budgetPaise,
      orderBudgetPaise: snap.orderBudgetPaise,
      deliveryAddress,
      deliveryCity: restaurantCity,
      deliveryLat: deliveryCoords.lat,
      deliveryLng: deliveryCoords.lng,
    });

    if (liveBindingHash !== snap.bindingHash) {
      throw new CommerceError(
        "CONFIRMATION_INVALIDATED",
        409,
        "User profile restrictions, budget, or delivery address changed since preview_order; please preview again.",
      );
    }

    const nextSnap: StoredConfirmationSnapshot = {
      ...snap,
      ...(input.confirmHighValue === true && snap.requiresHighValueConfirm
        ? { highValueAcknowledgedAt: now.toISOString() }
        : {}),
      ...(input.confirmDefaultBudgetExceeded === true && snap.requiresDefaultBudgetConfirm
        ? { defaultBudgetAcknowledgedAt: now.toISOString() }
        : {}),
    };

    await tx
      .update(orderConfirmations)
      .set({ snapshotJson: nextSnap })
      .where(eq(orderConfirmations.id, confirmation.id));

    return formatPreviewFromSnapshot(
      confirmation.id,
      confirmation.expiresAt,
      confirmation.subtotalPaise,
      confirmation.totalPaise,
      confirmation.etaMinutes,
      restaurantRow.isOpen,
      nextSnap,
    );
  });
}

/**
 * Places an order strictly using a valid, unexpired, unconsumed, user-owned `confirmationId`
 * issued by `previewOrder`. Revalidates cart, authoritative prices, profile restrictions,
 * delivery address, budgets, and restaurant availability inside an atomic transaction.
 */
export async function placeOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: OrderServiceOptions = {},
): Promise<OrderDetailDto> {
  const input = parseOrThrow(placeOrderInputSchema, rawInput);
  if (!uuidRegex.test(input.confirmationId)) {
    throw new CommerceError(
      "INVALID_CONFIRMATION",
      409,
      "Confirmation ID is invalid or was not issued by preview_order.",
    );
  }

  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const profile = await getAuthenticatedProfile(auth, { readDb: tx as unknown as AppDatabase });

    const [lockedCart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, auth.userId))
      .for("update")
      .limit(1);

    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, input.confirmationId))
      .for("update")
      .limit(1);

    if (!confirmation || confirmation.userId !== auth.userId) {
      throw new CommerceError(
        "INVALID_CONFIRMATION",
        409,
        "Confirmation ID is invalid or does not belong to the authenticated user.",
      );
    }

    if (confirmation.consumedAt !== null) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        409,
        "Confirmation ID has already been consumed by a placed order.",
      );
    }

    if (confirmation.expiresAt.getTime() <= now.getTime()) {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        409,
        "Confirmation ID has expired. Run preview_order again to obtain a fresh confirmation.",
      );
    }

    const parsedSnap = storedConfirmationSnapshotSchema.safeParse(confirmation.snapshotJson);
    if (!parsedSnap.success) {
      throw new CommerceError("INVALID_CONFIRMATION", 409, "Confirmation snapshot is corrupted.");
    }
    const snap = parsedSnap.data;

    if (!confirmation.cartId) {
      throw new CommerceError(
        "INVALID_CONFIRMATION",
        409,
        "Group order confirmations must be confirmed and placed through the group order endpoint.",
      );
    }

    if (!lockedCart || lockedCart.id !== confirmation.cartId) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Cart state has changed since preview_order was executed.",
      );
    }

    const itemRows = await tx
      .select({
        quantity: cartItems.quantity,
        dish: dishes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
      .where(eq(cartItems.cartId, lockedCart.id));

    itemRows.sort((a, b) => a.dish.id.localeCompare(b.dish.id));

    if (itemRows.length === 0) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Cart is empty or changed since preview_order was executed.",
      );
    }

    const [restaurantRow] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, confirmation.restaurantId))
      .limit(1);

    if (!restaurantRow) {
      throw new CommerceError(
        "NOT_FOUND",
        404,
        `Restaurant "${confirmation.restaurantId}" was not found.`,
      );
    }

    // 1. Re-verify restaurant availability
    assertRestaurantOpen(restaurantRow);

    // 2. Re-verify items, quantities, diet, and stored + confirmation-stated + placement-stated allergens
    const combinedStatedAllergens = [...snap.statedAllergens, ...(input.statedAllergens ?? [])];
    for (const { quantity, dish } of itemRows) {
      if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_ITEM_QUANTITY) {
        throw new CommerceError(
          "INVALID_QUANTITY",
          400,
          `Invalid quantity ${quantity} for dish "${dish.id}".`,
        );
      }
      if (dish.restaurantId !== restaurantRow.id) {
        throw new CommerceError(
          "CART_CHANGED_SINCE_PREVIEW",
          409,
          "Cart restaurant changed since preview_order was executed.",
        );
      }
      assertDishSafeForUser(
        {
          diet: profile.diet,
          allergens: profile.allergens,
          statedAllergens: combinedStatedAllergens,
        },
        dish,
      );
    }

    // 3. Recompute authoritative prices and verify cart + price hash
    let liveSubtotalPaise = 0;
    const liveHashItems = itemRows.map(({ quantity, dish }) => {
      liveSubtotalPaise += dish.pricePaise * quantity;
      return {
        dishId: dish.id,
        quantity,
        unitPricePaise: dish.pricePaise,
      };
    });

    const liveCartHash = computeCanonicalCartHash(restaurantRow.id, liveHashItems);
    if (liveCartHash !== confirmation.cartHash) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Cart contents or authoritative prices changed since preview_order; please preview again.",
      );
    }

    // 4. Verify binding to cart version, profile restrictions, default budget, and delivery address
    const restaurantCity = normalizeCity(restaurantRow.city) ?? "Bengaluru";
    const deliveryCoords = resolveDeliveryCoordinates(profile, restaurantCity);
    const deliveryAddress =
      profile.address?.addressLine ?? getCityMetadata(restaurantCity).defaultAddressLine;

    const liveBindingHash = computeConfirmationBindingHash({
      userId: auth.userId,
      cartId: lockedCart.id,
      cartUpdatedAtIso: lockedCart.updatedAt.toISOString(),
      cartHash: liveCartHash,
      diet: profile.diet,
      profileAllergens: profile.allergens,
      statedAllergens: snap.statedAllergens,
      defaultBudgetPaise: profile.budgetPaise,
      orderBudgetPaise: snap.orderBudgetPaise,
      deliveryAddress,
      deliveryCity: restaurantCity,
      deliveryLat: deliveryCoords.lat,
      deliveryLng: deliveryCoords.lng,
    });

    if (liveBindingHash !== snap.bindingHash) {
      throw new CommerceError(
        "CONFIRMATION_INVALIDATED",
        409,
        "Profile restrictions, cart version, or delivery address changed since preview_order; please preview again.",
      );
    }

    const liveTotalPaise = liveSubtotalPaise;

    // 5. Enforce Tier 2: explicit user-specified order budget (can only tighten at placement, never raise)
    const placementOrderBudgetPaise =
      input.orderBudgetInr !== undefined ? rupeesToPaise(input.orderBudgetInr) : null;
    if (
      snap.orderBudgetPaise !== null &&
      placementOrderBudgetPaise !== null &&
      placementOrderBudgetPaise > snap.orderBudgetPaise
    ) {
      throw new CommerceError(
        "ORDER_BUDGET_EXCEEDED",
        422,
        "Cannot raise an explicit order budget at placement time; run preview_order with the updated budget.",
      );
    }
    const effectiveOrderBudgetPaise =
      snap.orderBudgetPaise !== null && placementOrderBudgetPaise !== null
        ? Math.min(snap.orderBudgetPaise, placementOrderBudgetPaise)
        : (snap.orderBudgetPaise ?? placementOrderBudgetPaise);

    if (effectiveOrderBudgetPaise !== null && liveTotalPaise > effectiveOrderBudgetPaise) {
      throw new CommerceError(
        "ORDER_BUDGET_EXCEEDED",
        422,
        `Order total ₹${paiseToRupees(liveTotalPaise)} exceeds explicit order budget of ₹${paiseToRupees(effectiveOrderBudgetPaise)}.`,
      );
    }

    // 6. Enforce Tier 1: stored default budget requires intentional user confirmation
    const defaultBudgetRequired =
      snap.requiresDefaultBudgetConfirm ||
      (profile.budgetPaise !== null && liveTotalPaise > profile.budgetPaise);
    const defaultBudgetSatisfied =
      input.confirmDefaultBudgetExceeded !== false &&
      (snap.defaultBudgetAcknowledgedAt !== null || input.confirmDefaultBudgetExceeded === true);

    if (defaultBudgetRequired && !defaultBudgetSatisfied) {
      throw new CommerceError(
        "DEFAULT_BUDGET_CONFIRMATION_REQUIRED",
        409,
        `Order total ₹${paiseToRupees(liveTotalPaise)} exceeds stored default budget of ₹${profile.budget}; explicit user confirmation (confirmDefaultBudgetExceeded=true or confirmation acknowledgement) is required.`,
      );
    }

    // 7. Enforce Tier 3: high-value (> INR 2,000) requires separate explicit confirmation/acknowledgement
    const highValueRequired =
      confirmation.requiresHighValueConfirm ||
      snap.requiresHighValueConfirm ||
      isHighValueTotalPaise(liveTotalPaise, options.highValueThresholdInr);
    const highValueSatisfied =
      input.confirmHighValue !== false &&
      (snap.highValueAcknowledgedAt !== null || input.confirmHighValue === true);

    if (highValueRequired && !highValueSatisfied) {
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        409,
        `Order total ₹${paiseToRupees(liveTotalPaise)} exceeds high-value threshold; explicit high-value acknowledgement or confirmHighValue=true is required.`,
      );
    }

    const travelMinutes = calculateTravelMinutes(deliveryCoords, {
      lat: restaurantRow.lat,
      lng: restaurantRow.lng,
    });
    const prepMinutes = aggregateOrderPrepMinutes(itemRows.map((i) => i.dish.prepMinutes));
    const etaMinutes = calculateDishEtaMinutes(prepMinutes, travelMinutes);

    await tx
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(eq(orderConfirmations.id, confirmation.id));

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        userId: auth.userId,
        restaurantId: restaurantRow.id,
        confirmationId: confirmation.id,
        deliveryAddressId: profile.address?.id ?? null,
        status: "PLACED",
        subtotalPaise: liveSubtotalPaise,
        totalPaise: liveTotalPaise,
        etaMinutes,
        deliveryAddressSnapshot: deliveryAddress,
        deliveryLat: deliveryCoords.lat,
        deliveryLng: deliveryCoords.lng,
        placedAt: now,
        updatedAt: now,
      })
      .returning();

    if (!createdOrder) {
      throw new Error("Failed to insert order record.");
    }

    await tx.insert(orderItems).values(
      itemRows.map(({ quantity, dish }) => ({
        orderId: createdOrder.id,
        dishId: dish.id,
        dishNameSnapshot: sanitizeUntrustedMerchantText(dish.name),
        unitPricePaise: dish.pricePaise,
        quantity,
        lineTotalPaise: dish.pricePaise * quantity,
        createdAt: now,
      })),
    );

    await tx.insert(orderStatusHistory).values({
      orderId: createdOrder.id,
      fromStatus: null,
      toStatus: "PLACED",
      actor: "user",
      note: "Order placed after verified confirmation.",
      occurredAt: now,
    });

    await tx.delete(cartItems).where(eq(cartItems.cartId, lockedCart.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(carts.id, lockedCart.id));

    const [hydrated] = await hydrateOrders(tx, [createdOrder], now);
    if (!hydrated) {
      throw new Error("Failed to hydrate newly placed order.");
    }
    return hydrated;
  });
}

export async function getOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  rawOrderId: unknown,
  options: OrderServiceOptions = {},
): Promise<OrderDetailDto> {
  if (typeof rawOrderId !== "string" || !uuidRegex.test(rawOrderId.trim())) {
    throw new CommerceError("NOT_FOUND", 404, "Order not found.");
  }
  const orderId = rawOrderId.trim();
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const [lockedOrder] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, auth.userId)))
      .for("update")
      .limit(1);

    if (!lockedOrder) {
      throw new CommerceError("NOT_FOUND", 404, "Order not found.");
    }

    const syncedOrder = await syncOrderLifecycleInTx(tx, lockedOrder, now);
    const [hydrated] = await hydrateOrders(tx, [syncedOrder], now);
    if (!hydrated) {
      throw new CommerceError("NOT_FOUND", 404, "Order not found.");
    }
    return hydrated;
  });
}

export async function listOrders(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown = {},
  options: OrderServiceOptions = {},
): Promise<OrderHistoryResultDto> {
  const input = parseOrThrow(listOrdersInputSchema, rawInput ?? {});
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const whereClause = input.confirmationId
    ? and(eq(orders.userId, auth.userId), eq(orders.confirmationId, input.confirmationId))
    : eq(orders.userId, auth.userId);

  return db.transaction(async (tx) => {
    const [totalRow] = await tx.select({ value: count() }).from(orders).where(whereClause);
    const total = Number(totalRow?.value ?? 0);

    const pageRows = await tx
      .select()
      .from(orders)
      .where(whereClause)
      .orderBy(desc(orders.placedAt), orders.id)
      .limit(input.limit)
      .offset(input.offset)
      .for("update");

    const syncedRows: Array<typeof orders.$inferSelect> = [];
    for (const row of pageRows) {
      syncedRows.push(await syncOrderLifecycleInTx(tx, row, now));
    }

    const hydrated = await hydrateOrders(tx, syncedRows, now);

    return {
      pagination: {
        total,
        limit: input.limit,
        offset: input.offset,
        hasMore: input.offset + hydrated.length < total,
      },
      orders: hydrated,
    };
  });
}

export async function cancelOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  rawOrderId: unknown,
  rawInput: unknown = {},
  options: OrderServiceOptions = {},
): Promise<CancelOrderResultDto> {
  if (typeof rawOrderId !== "string" || !uuidRegex.test(rawOrderId.trim())) {
    throw new CommerceError("NOT_FOUND", 404, "Order not found.");
  }
  const orderId = rawOrderId.trim();
  const input = parseOrThrow(cancelOrderInputSchema, rawInput ?? {});
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const [lockedOrder] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, auth.userId)))
      .for("update")
      .limit(1);

    if (!lockedOrder) {
      throw new CommerceError("NOT_FOUND", 404, "Order not found.");
    }

    const syncedOrder = await syncOrderLifecycleInTx(tx, lockedOrder, now);

    if (!isOrderStatusCancellable(syncedOrder.status)) {
      throw new CommerceError(
        "CANNOT_CANCEL_STAGE",
        409,
        `Order cannot be cancelled once it is in stage "${syncedOrder.status}". Orders can only be cancelled while PLACED or ACCEPTED.`,
        { currentStatus: syncedOrder.status },
      );
    }

    const reason = input.reason ?? "Cancelled by customer";

    const [cancelledOrder] = await tx
      .update(orders)
      .set({
        status: "CANCELLED",
        cancelledAt: now,
        cancellationReason: reason,
        updatedAt: now,
      })
      .where(eq(orders.id, syncedOrder.id))
      .returning();

    await tx.insert(orderStatusHistory).values({
      orderId: syncedOrder.id,
      fromStatus: syncedOrder.status,
      toStatus: "CANCELLED",
      actor: "user",
      note: reason,
      occurredAt: now,
    });

    const [hydrated] = await hydrateOrders(
      tx,
      [cancelledOrder ?? { ...syncedOrder, status: "CANCELLED", cancelledAt: now }],
      now,
    );
    if (!hydrated) {
      throw new Error("Failed to hydrate cancelled order.");
    }

    return {
      order: hydrated,
      refundSummary: {
        refundAmountInr: hydrated.totalInr,
        refundAmountPaise: hydrated.totalPaise,
        status: "INITIATED",
      },
    };
  });
}
