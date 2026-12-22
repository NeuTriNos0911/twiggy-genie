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
import { paiseToRupees } from "@/lib/money";
import { getAuthenticatedProfile, type AuthenticatedContext } from "@/services/auth";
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
  isHighValueTotalPaise,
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

export const placeOrderInputSchema = z
  .object({
    confirmationId: z.string().trim().min(1, "confirmationId is required").max(128),
    confirmHighValue: z.boolean().optional(),
  })
  .strict();

export const listOrdersInputSchema = z
  .object({
    limit: z.number().int().min(1).max(50).default(10),
    offset: z.number().int().min(0).max(1000).default(0),
  })
  .strict();

export const cancelOrderInputSchema = z
  .object({
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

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
  exceedsUserBudget: boolean;
  requiresHighValueConfirmation: boolean;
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

  const [restaurantRows, itemRows, historyRows] = await Promise.all([
    tx.select().from(restaurants).where(inArray(restaurants.id, restaurantIds)),
    tx.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
    tx.select().from(orderStatusHistory).where(inArray(orderStatusHistory.orderId, orderIds)),
  ]);

  const restaurantMap = new Map(restaurantRows.map((r) => [r.id, r]));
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
 * Validates the authenticated user's cart against all safety and availability guardrails
 * and issues a single-use, TTL-bound `confirmationId` persisted in `order_confirmations`.
 */
export async function previewOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  options: OrderServiceOptions = {},
): Promise<OrderPreviewDto> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();
  const ttlSeconds = resolveConfirmationTtlSeconds(options.confirmationTtlSeconds);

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

    // Re-verify all code guardrails at preview time
    assertRestaurantOpen(restaurantRow);
    for (const { dish } of itemRows) {
      if (dish.restaurantId !== restaurantRow.id) {
        throw new CommerceError(
          "RESTAURANT_CONFLICT",
          409,
          "Cart contains items from multiple restaurants.",
        );
      }
      assertDishSafeForUser({ diet: profile.diet, allergens: profile.allergens }, dish);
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

    const requiresHighValueConfirmation = isHighValueTotalPaise(
      totalPaise,
      options.highValueThresholdInr,
    );
    const exceedsUserBudget =
      profile.budgetPaise !== null ? totalPaise > profile.budgetPaise : false;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    // Replace any previous unconsumed preview tokens for this user
    await tx
      .delete(orderConfirmations)
      .where(
        and(eq(orderConfirmations.userId, auth.userId), isNull(orderConfirmations.consumedAt)),
      );

    const warnings: string[] = [];
    if (requiresHighValueConfirmation) {
      warnings.push(
        `Order total ₹${paiseToRupees(totalPaise)} exceeds high-value threshold; explicit confirmHighValue=true is required to place this order.`,
      );
    }
    if (exceedsUserBudget && profile.budget !== null) {
      warnings.push(
        `Order total ₹${paiseToRupees(totalPaise)} exceeds your default budget of ₹${profile.budget}.`,
      );
    }

    const [insertedConfirmation] = await tx
      .insert(orderConfirmations)
      .values({
        userId: auth.userId,
        cartId: lockedCart.id,
        restaurantId: restaurantRow.id,
        cartHash,
        subtotalPaise,
        totalPaise,
        etaMinutes,
        requiresHighValueConfirm: requiresHighValueConfirmation,
        snapshotJson: {
          restaurantId: restaurantRow.id,
          restaurantName: sanitizeUntrustedMerchantText(restaurantRow.name),
          deliveryAddress,
          deliveryLat: deliveryCoords.lat,
          deliveryLng: deliveryCoords.lng,
          items: lineItems,
        },
        expiresAt,
      })
      .returning({ id: orderConfirmations.id });

    if (!insertedConfirmation) {
      throw new Error("Failed to persist order confirmation.");
    }

    return {
      confirmationId: insertedConfirmation.id,
      expiresAt: expiresAt.toISOString(),
      restaurant: {
        id: restaurantRow.id,
        name: sanitizeUntrustedMerchantText(restaurantRow.name),
        city: restaurantRow.city,
        isOpen: restaurantRow.isOpen,
      },
      deliveryAddress,
      deliveryCoordinates: {
        lat: deliveryCoords.lat,
        lng: deliveryCoords.lng,
      },
      items: lineItems,
      subtotalInr: paiseToRupees(subtotalPaise),
      subtotalPaise,
      totalInr: paiseToRupees(totalPaise),
      totalPaise,
      etaMinutes,
      exceedsUserBudget,
      requiresHighValueConfirmation,
      ...(warnings.length > 0 ? { warning: warnings.join(" ") } : {}),
    };
  });
}

/**
 * Places an order strictly using a valid, unexpired, unconsumed, user-owned `confirmationId`
 * issued by `previewOrder`. No ordering path can bypass this confirmation check.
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

    // Re-verify availability, diet, and allergen guardrails at commit time
    assertRestaurantOpen(restaurantRow);
    for (const { dish } of itemRows) {
      if (dish.restaurantId !== restaurantRow.id) {
        throw new CommerceError(
          "CART_CHANGED_SINCE_PREVIEW",
          409,
          "Cart restaurant changed since preview_order was executed.",
        );
      }
      assertDishSafeForUser({ diet: profile.diet, allergens: profile.allergens }, dish);
    }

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

    const liveTotalPaise = liveSubtotalPaise;
    const highValueRequired =
      confirmation.requiresHighValueConfirm ||
      isHighValueTotalPaise(liveTotalPaise, options.highValueThresholdInr);

    if (highValueRequired && input.confirmHighValue !== true) {
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        409,
        `Order total ₹${paiseToRupees(liveTotalPaise)} exceeds high-value threshold; pass confirmHighValue=true after explicit user re-confirmation.`,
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

  return db.transaction(async (tx) => {
    const [totalRow] = await tx
      .select({ value: count() })
      .from(orders)
      .where(eq(orders.userId, auth.userId));
    const total = Number(totalRow?.value ?? 0);

    const pageRows = await tx
      .select()
      .from(orders)
      .where(eq(orders.userId, auth.userId))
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

    // Materialize any timestamp-based progression BEFORE evaluating cancellation eligibility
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
