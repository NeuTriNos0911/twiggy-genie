import crypto from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { getDb, type AppDatabase } from "@/db/index";
import {
  deliveryAddresses,
  dishes,
  groupOrderItems,
  groupOrderParticipants,
  groupOrders,
  orderConfirmations,
  orderItems,
  orders,
  orderStatusHistory,
  restaurants,
  userProfiles,
  users,
  type DietType,
  type GroupOrderStatus,
  type GroupParticipantApproval,
  type GroupParticipantRole,
} from "@/db/schema";
import { getCityMetadata, normalizeCity } from "@/lib/cities";
import { sha256Hex } from "@/lib/crypto";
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
  CROSS_CONTAMINATION_DISCLAIMER,
  getHighValueThresholdPaise,
  isHighValueTotalPaise,
  normalizeAllergenList,
  sanitizeUntrustedMerchantText,
} from "@/services/guardrails";
import { getOrder, type OrderDetailDto } from "@/services/orders";

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const createGroupOrderInputSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(32),
    title: z.string().trim().min(1).max(80).default("Group Order"),
    expiresInMinutes: z.number().int().min(5).max(240).default(60),
    requireHostApproval: z.boolean().default(true),
  })
  .strict();

export const updateGroupRestaurantInputSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(32),
    clearExistingItems: z.boolean().default(false),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const upsertGroupItemInputSchema = z
  .object({
    dishId: z.string().trim().min(1).max(32),
    quantity: z.number().int().min(1).max(MAX_ITEM_QUANTITY),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const removeGroupItemInputSchema = z
  .object({
    dishId: z.string().trim().min(1).max(32),
    participantUserId: z.string().regex(uuidRegex).optional(),
    expectedVersion: z.number().int().positive().optional(),
  })
  .strict();

export const updateParticipantApprovalSchema = z
  .object({
    approvalStatus: z.enum(["APPROVED", "REJECTED"]),
  })
  .strict();

export const previewGroupOrderSchema = z
  .object({
    orderBudgetInr: z.number().int().positive().max(1_000_000).optional(),
  })
  .strict();

export const acknowledgeGroupConfirmationSchema = z
  .object({
    confirmationId: z.string().regex(uuidRegex),
    confirmHighValue: z.boolean().optional(),
    confirmDefaultBudgetExceeded: z.boolean().optional(),
  })
  .strict();

export const placeGroupOrderSchema = z
  .object({
    confirmationId: z.string().regex(uuidRegex),
    confirmHighValue: z.boolean().optional(),
    confirmDefaultBudgetExceeded: z.boolean().optional(),
  })
  .strict();

const storedGroupConfirmationSnapshotSchema = z.object({
  kind: z.literal("group"),
  groupOrderId: z.string().uuid(),
  groupVersion: z.number().int().positive(),
  bindingHash: z.string().min(16),
  participantRestrictionsHash: z.string().min(16),
  defaultBudgetPaise: z.number().int().nonnegative().nullable(),
  orderBudgetPaise: z.number().int().positive().nullable(),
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
});

type StoredGroupConfirmationSnapshot = z.infer<typeof storedGroupConfirmationSnapshotSchema>;

export interface GroupOrderParticipantDto {
  userId: string;
  name: string;
  role: GroupParticipantRole;
  approvalStatus: GroupParticipantApproval;
  joinedAt: string;
  approvedAt: string | null;
}

export interface GroupOrderItemDto {
  id: string;
  dishId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  participantUserId: string;
  participantName: string;
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
  canRemove: boolean;
}

export interface GroupOrderSummaryDto {
  id: string;
  inviteCode: string;
  title: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: string;
  status: GroupOrderStatus;
  isHost: boolean;
  myApprovalStatus: GroupParticipantApproval;
  participantCount: number;
  itemCount: number;
  totalInr: number;
  expiresAt: string;
  isExpired: boolean;
  placedOrderId: string | null;
}

export interface GroupOrderDetailDto {
  id: string;
  inviteCode: string;
  title: string;
  status: GroupOrderStatus;
  requireHostApproval: boolean;
  version: number;
  expiresAt: string;
  isExpired: boolean;
  isHost: boolean;
  myApprovalStatus: GroupParticipantApproval;
  placedOrderId: string | null;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  };
  participants: GroupOrderParticipantDto[];
  items: GroupOrderItemDto[];
  totalQuantity: number;
  subtotalInr: number;
  totalInr: number;
  etaMinutes: number | null;
  exceedsHighValueThreshold: boolean;
  crossContaminationDisclaimer: string;
}

export interface GroupOrderPreviewDto {
  confirmationId: string;
  groupOrderId: string;
  inviteCode: string;
  groupVersion: number;
  expiresAt: string;
  restaurant: { id: string; name: string; city: string; isOpen: boolean };
  deliveryAddress: string;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPriceInr: number;
    lineTotalInr: number;
  }>;
  subtotalInr: number;
  totalInr: number;
  etaMinutes: number;
  defaultBudgetInr: number | null;
  orderBudgetInr: number | null;
  requiresDefaultBudgetConfirmation: boolean;
  requiresHighValueConfirmation: boolean;
  crossContaminationDisclaimer: string;
}

export interface GroupServiceOptions {
  db?: AppDatabase;
  now?: Date;
  confirmationTtlSeconds?: number;
  highValueThresholdInr?: number;
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    const prefix = first?.path.length ? `${first.path.join(".")}: ` : "";
    throw new CommerceError(
      "VALIDATION_ERROR",
      400,
      `${prefix}${first?.message ?? "Invalid request payload."}`,
    );
  }
  return result.data;
}

function computeParticipantRestrictionsHash(
  entries: Array<{
    userId: string;
    diet: DietType;
    allergens: string[];
    approvalStatus: GroupParticipantApproval;
  }>,
): string {
  const canonical = [...entries]
    .sort((a, b) => a.userId.localeCompare(b.userId))
    .map((e) => ({
      userId: e.userId,
      diet: e.diet,
      allergens: normalizeAllergenList(e.allergens).allNormalized.sort(),
      approvalStatus: e.approvalStatus,
    }));
  return sha256Hex(JSON.stringify(canonical));
}

function computeGroupBindingHash(input: {
  hostUserId: string;
  groupOrderId: string;
  groupVersion: number;
  cartHash: string;
  participantRestrictionsHash: string;
  defaultBudgetPaise: number | null;
  orderBudgetPaise: number | null;
  deliveryAddress: string;
  deliveryCity: string;
  deliveryLat: number;
  deliveryLng: number;
}): string {
  return sha256Hex(JSON.stringify(input));
}

function getEffectiveStatus(
  status: GroupOrderStatus,
  expiresAt: Date,
  now: Date,
): GroupOrderStatus {
  if (status === "OPEN" && expiresAt.getTime() <= now.getTime()) {
    return "EXPIRED";
  }
  return status;
}

export async function createGroupOrder(
  hostAuth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const input = parseOrThrow(createGroupOrderInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const [restaurantRow] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurantId))
    .limit(1);

  if (!restaurantRow) {
    throw new CommerceError("NOT_FOUND", 404, `Restaurant "${input.restaurantId}" was not found.`);
  }
  assertRestaurantOpen(restaurantRow);

  const inviteCode = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(now.getTime() + input.expiresInMinutes * 60_000);

  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(groupOrders)
      .values({
        inviteCode,
        hostUserId: hostAuth.userId,
        restaurantId: restaurantRow.id,
        title: input.title,
        status: "OPEN",
        requireHostApproval: input.requireHostApproval,
        version: 1,
        expiresAt,
      })
      .returning();

    await tx.insert(groupOrderParticipants).values({
      groupOrderId: created!.id,
      userId: hostAuth.userId,
      role: "HOST",
      approvalStatus: "APPROVED",
      joinedAt: now,
      approvedAt: now,
    });
  });

  return getGroupOrder(hostAuth, inviteCode, { db, now });
}

export async function listGroupOrdersForUser(
  auth: Pick<AuthenticatedContext, "userId">,
  options: GroupServiceOptions = {},
): Promise<GroupOrderSummaryDto[]> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const memberships = await db
    .select({
      group: groupOrders,
      participant: groupOrderParticipants,
      restaurant: restaurants,
    })
    .from(groupOrderParticipants)
    .innerJoin(groupOrders, eq(groupOrderParticipants.groupOrderId, groupOrders.id))
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrderParticipants.userId, auth.userId))
    .orderBy(desc(groupOrders.createdAt));

  if (memberships.length === 0) {
    return [];
  }

  const groupIds = memberships.map((m) => m.group.id);
  const [allParticipants, allItems] = await Promise.all([
    db
      .select({ groupOrderId: groupOrderParticipants.groupOrderId })
      .from(groupOrderParticipants)
      .where(inArray(groupOrderParticipants.groupOrderId, groupIds)),
    db
      .select({
        groupOrderId: groupOrderItems.groupOrderId,
        quantity: groupOrderItems.quantity,
        pricePaise: dishes.pricePaise,
      })
      .from(groupOrderItems)
      .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
      .where(inArray(groupOrderItems.groupOrderId, groupIds)),
  ]);

  const pCounts = new Map<string, number>();
  for (const p of allParticipants) {
    pCounts.set(p.groupOrderId, (pCounts.get(p.groupOrderId) ?? 0) + 1);
  }
  const itemCounts = new Map<string, number>();
  const totalsPaise = new Map<string, number>();
  for (const i of allItems) {
    itemCounts.set(i.groupOrderId, (itemCounts.get(i.groupOrderId) ?? 0) + i.quantity);
    totalsPaise.set(
      i.groupOrderId,
      (totalsPaise.get(i.groupOrderId) ?? 0) + i.pricePaise * i.quantity,
    );
  }

  return memberships.map(({ group, participant, restaurant }) => {
    const effective = getEffectiveStatus(group.status, group.expiresAt, now);
    return {
      id: group.id,
      inviteCode: group.inviteCode,
      title: group.title,
      restaurantId: restaurant.id,
      restaurantName: sanitizeUntrustedMerchantText(restaurant.name),
      restaurantCity: restaurant.city,
      status: effective,
      isHost: group.hostUserId === auth.userId,
      myApprovalStatus: participant.approvalStatus,
      participantCount: pCounts.get(group.id) ?? 1,
      itemCount: itemCounts.get(group.id) ?? 0,
      totalInr: paiseToRupees(totalsPaise.get(group.id) ?? 0),
      expiresAt: group.expiresAt.toISOString(),
      isExpired: effective === "EXPIRED",
      placedOrderId: group.placedOrderId,
    };
  });
}

export async function getGroupOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const [groupRow] = await db
    .select({ group: groupOrders, restaurant: restaurants })
    .from(groupOrders)
    .innerJoin(restaurants, eq(groupOrders.restaurantId, restaurants.id))
    .where(eq(groupOrders.inviteCode, inviteCode))
    .limit(1);

  if (!groupRow) {
    throw new CommerceError("NOT_FOUND", 404, "Group order invite link was not found.");
  }

  const participantRows = await db
    .select({ participant: groupOrderParticipants, userName: users.name })
    .from(groupOrderParticipants)
    .innerJoin(users, eq(groupOrderParticipants.userId, users.id))
    .where(eq(groupOrderParticipants.groupOrderId, groupRow.group.id));

  const myMembership = participantRows.find((p) => p.participant.userId === auth.userId);
  if (!myMembership) {
    throw new CommerceError(
      "CROSS_USER_ACCESS_DENIED",
      403,
      "Join this group order first to view participants and items.",
    );
  }

  const itemRows = await db
    .select({ item: groupOrderItems, dish: dishes, ownerName: users.name })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .innerJoin(users, eq(groupOrderItems.participantUserId, users.id))
    .where(eq(groupOrderItems.groupOrderId, groupRow.group.id));

  const isHost = groupRow.group.hostUserId === auth.userId;
  const effectiveStatus = getEffectiveStatus(groupRow.group.status, groupRow.group.expiresAt, now);

  let subtotalPaise = 0;
  let totalQuantity = 0;
  const prepList: number[] = [];

  const items: GroupOrderItemDto[] = itemRows
    .sort((a, b) => a.ownerName.localeCompare(b.ownerName) || a.dish.id.localeCompare(b.dish.id))
    .map(({ item, dish, ownerName }) => {
      const lineTotalPaise = dish.pricePaise * item.quantity;
      subtotalPaise += lineTotalPaise;
      totalQuantity += item.quantity;
      prepList.push(dish.prepMinutes);
      return {
        id: item.id,
        dishId: dish.id,
        name: sanitizeUntrustedMerchantText(dish.name),
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
        participantUserId: item.participantUserId,
        participantName: sanitizeUntrustedMerchantText(ownerName),
        quantity: item.quantity,
        unitPriceInr: paiseToRupees(dish.pricePaise),
        lineTotalInr: paiseToRupees(lineTotalPaise),
        canRemove: isHost || item.participantUserId === auth.userId,
      };
    });

  let etaMinutes: number | null = null;
  if (prepList.length > 0) {
    const hostProfile = await getAuthenticatedProfile(
      { userId: groupRow.group.hostUserId },
      { readDb: db },
    );
    const restaurantCity = normalizeCity(groupRow.restaurant.city) ?? "Bengaluru";
    const coords = resolveDeliveryCoordinates(hostProfile, restaurantCity);
    const travel = calculateTravelMinutes(
      { lat: coords.lat, lng: coords.lng },
      { lat: groupRow.restaurant.lat, lng: groupRow.restaurant.lng },
    );
    etaMinutes = calculateDishEtaMinutes(aggregateOrderPrepMinutes(prepList), travel);
  }

  return {
    id: groupRow.group.id,
    inviteCode: groupRow.group.inviteCode,
    title: groupRow.group.title,
    status: effectiveStatus,
    requireHostApproval: groupRow.group.requireHostApproval,
    version: groupRow.group.version,
    expiresAt: groupRow.group.expiresAt.toISOString(),
    isExpired: effectiveStatus === "EXPIRED",
    isHost,
    myApprovalStatus: myMembership.participant.approvalStatus,
    placedOrderId: groupRow.group.placedOrderId,
    restaurant: {
      id: groupRow.restaurant.id,
      name: sanitizeUntrustedMerchantText(groupRow.restaurant.name),
      city: groupRow.restaurant.city,
      cuisine: groupRow.restaurant.cuisine,
      isOpen: groupRow.restaurant.isOpen,
    },
    participants: participantRows
      .sort((a, b) => {
        const rankA = a.participant.role === "HOST" ? 0 : 1;
        const rankB = b.participant.role === "HOST" ? 0 : 1;
        return rankA - rankB || a.participant.joinedAt.getTime() - b.participant.joinedAt.getTime();
      })
      .map((p) => ({
        userId: p.participant.userId,
        name: sanitizeUntrustedMerchantText(p.userName),
        role: p.participant.role,
        approvalStatus: p.participant.approvalStatus,
        joinedAt: p.participant.joinedAt.toISOString(),
        approvedAt: p.participant.approvedAt ? p.participant.approvedAt.toISOString() : null,
      })),
    items,
    totalQuantity,
    subtotalInr: paiseToRupees(subtotalPaise),
    totalInr: paiseToRupees(subtotalPaise),
    etaMinutes,
    exceedsHighValueThreshold: isHighValueTotalPaise(subtotalPaise, options.highValueThresholdInr),
    crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
  };
}

export async function joinGroupOrder(
  auth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  await db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .for("update")
      .limit(1);

    if (!group) {
      throw new CommerceError("NOT_FOUND", 404, "Group order invite link was not found.");
    }
    const effective = getEffectiveStatus(group.status, group.expiresAt, now);
    if (effective === "EXPIRED") {
      throw new CommerceError("GROUP_EXPIRED", 410, "This group order invite link has expired.");
    }
    if (effective !== "OPEN") {
      throw new CommerceError(
        "GROUP_LOCKED",
        409,
        `Group order is no longer open (status: ${effective}).`,
      );
    }

    const [existing] = await tx
      .select()
      .from(groupOrderParticipants)
      .where(
        and(
          eq(groupOrderParticipants.groupOrderId, group.id),
          eq(groupOrderParticipants.userId, auth.userId),
        ),
      )
      .limit(1);

    if (!existing) {
      const approvalStatus: GroupParticipantApproval = group.requireHostApproval
        ? "PENDING"
        : "APPROVED";
      await tx.insert(groupOrderParticipants).values({
        groupOrderId: group.id,
        userId: auth.userId,
        role: "PARTICIPANT",
        approvalStatus,
        joinedAt: now,
        approvedAt: approvalStatus === "APPROVED" ? now : null,
      });
    }
  });

  return getGroupOrder(auth, inviteCode, { db, now });
}

export async function updateParticipantApproval(
  hostAuth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  targetUserId: string,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const input = parseOrThrow(updateParticipantApprovalSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  await db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .for("update")
      .limit(1);

    if (!group) {
      throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
    }
    if (group.hostUserId !== hostAuth.userId) {
      throw new CommerceError(
        "HOST_ONLY_ACTION",
        403,
        "Only the group order host can approve or reject participants.",
      );
    }
    if (targetUserId === group.hostUserId) {
      throw new CommerceError("VALIDATION_ERROR", 400, "Host approval status cannot be changed.");
    }

    const [updated] = await tx
      .update(groupOrderParticipants)
      .set({
        approvalStatus: input.approvalStatus,
        approvedAt: input.approvalStatus === "APPROVED" ? now : null,
      })
      .where(
        and(
          eq(groupOrderParticipants.groupOrderId, group.id),
          eq(groupOrderParticipants.userId, targetUserId),
        ),
      )
      .returning();

    if (!updated) {
      throw new CommerceError("NOT_FOUND", 404, "Participant was not found in this group order.");
    }

    // Invalidate pending previews if a participant's approval status changes
    await tx
      .delete(orderConfirmations)
      .where(
        and(eq(orderConfirmations.groupOrderId, group.id), isNull(orderConfirmations.consumedAt)),
      );
  });

  return getGroupOrder(hostAuth, inviteCode, { db, now });
}

export async function upsertGroupOrderItem(
  auth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const input = parseOrThrow(upsertGroupItemInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const actorProfile = await getAuthenticatedProfile(auth, { readDb: db });

  await db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .for("update")
      .limit(1);

    if (!group) {
      throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
    }

    const effective = getEffectiveStatus(group.status, group.expiresAt, now);
    if (effective === "EXPIRED") {
      throw new CommerceError("GROUP_EXPIRED", 410, "This group order has expired.");
    }
    if (effective !== "OPEN") {
      throw new CommerceError("GROUP_LOCKED", 409, `Group order is locked (status: ${effective}).`);
    }

    if (input.expectedVersion !== undefined && input.expectedVersion !== group.version) {
      throw new CommerceError(
        "VERSION_CONFLICT",
        409,
        "Group order was updated by another participant. Refresh and try again.",
        { currentVersion: group.version },
      );
    }

    const [membership] = await tx
      .select()
      .from(groupOrderParticipants)
      .where(
        and(
          eq(groupOrderParticipants.groupOrderId, group.id),
          eq(groupOrderParticipants.userId, auth.userId),
        ),
      )
      .limit(1);

    if (!membership) {
      throw new CommerceError(
        "CROSS_USER_ACCESS_DENIED",
        403,
        "You must join this group order before adding items.",
      );
    }
    if (membership.approvalStatus !== "APPROVED") {
      throw new CommerceError(
        "PARTICIPANT_NOT_APPROVED",
        403,
        "Waiting for host approval before you can add items to this group order.",
      );
    }

    const [restaurantRow] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, group.restaurantId))
      .limit(1);

    if (!restaurantRow) {
      throw new CommerceError("NOT_FOUND", 404, "Group restaurant was not found.");
    }
    assertRestaurantOpen(restaurantRow);

    const [dishRow] = await tx.select().from(dishes).where(eq(dishes.id, input.dishId)).limit(1);
    if (!dishRow) {
      throw new CommerceError("NOT_FOUND", 404, `Dish "${input.dishId}" was not found.`);
    }
    if (dishRow.restaurantId !== restaurantRow.id) {
      throw new CommerceError(
        "RESTAURANT_CONFLICT",
        409,
        `Dish "${dishRow.id}" does not belong to group restaurant "${restaurantRow.name}".`,
      );
    }

    // Enforce the acting participant's own stored diet & allergen restrictions deterministically
    assertDishSafeForUser(
      {
        diet: actorProfile.diet,
        allergens: actorProfile.allergens,
      },
      dishRow,
    );

    const existingGroupDishRows = await tx
      .select()
      .from(groupOrderItems)
      .where(
        and(eq(groupOrderItems.groupOrderId, group.id), eq(groupOrderItems.dishId, dishRow.id)),
      );
    const otherUsersQty = existingGroupDishRows
      .filter((r) => r.participantUserId !== auth.userId)
      .reduce((sum, r) => sum + r.quantity, 0);
    if (otherUsersQty + input.quantity > MAX_ITEM_QUANTITY) {
      throw new CommerceError(
        "INVALID_QUANTITY",
        400,
        `Combined group quantity for "${dishRow.name}" cannot exceed ${MAX_ITEM_QUANTITY}.`,
      );
    }

    const existingOwn = existingGroupDishRows.find((r) => r.participantUserId === auth.userId);
    if (existingOwn) {
      await tx
        .update(groupOrderItems)
        .set({ quantity: input.quantity, updatedAt: now })
        .where(eq(groupOrderItems.id, existingOwn.id));
    } else {
      await tx.insert(groupOrderItems).values({
        groupOrderId: group.id,
        participantUserId: auth.userId,
        dishId: dishRow.id,
        quantity: input.quantity,
        createdAt: now,
        updatedAt: now,
      });
    }

    await tx
      .update(groupOrders)
      .set({ version: group.version + 1, updatedAt: now })
      .where(eq(groupOrders.id, group.id));

    await tx
      .delete(orderConfirmations)
      .where(
        and(eq(orderConfirmations.groupOrderId, group.id), isNull(orderConfirmations.consumedAt)),
      );
  });

  return getGroupOrder(auth, inviteCode, { db, now });
}

export async function removeGroupOrderItem(
  auth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const input = parseOrThrow(removeGroupItemInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  await db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .for("update")
      .limit(1);

    if (!group) {
      throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
    }
    const effective = getEffectiveStatus(group.status, group.expiresAt, now);
    if (effective === "EXPIRED") {
      throw new CommerceError("GROUP_EXPIRED", 410, "This group order has expired.");
    }
    if (effective !== "OPEN") {
      throw new CommerceError("GROUP_LOCKED", 409, `Group order is locked (status: ${effective}).`);
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== group.version) {
      throw new CommerceError(
        "VERSION_CONFLICT",
        409,
        "Group order changed concurrently. Refresh and retry.",
        { currentVersion: group.version },
      );
    }

    const targetUserId = input.participantUserId ?? auth.userId;
    if (targetUserId !== auth.userId && group.hostUserId !== auth.userId) {
      throw new CommerceError(
        "ITEM_OWNERSHIP_REQUIRED",
        403,
        "You can only remove your own items unless you are the group host.",
      );
    }

    const [deleted] = await tx
      .delete(groupOrderItems)
      .where(
        and(
          eq(groupOrderItems.groupOrderId, group.id),
          eq(groupOrderItems.participantUserId, targetUserId),
          eq(groupOrderItems.dishId, input.dishId),
        ),
      )
      .returning();

    if (!deleted) {
      throw new CommerceError("NOT_FOUND", 404, "Group cart item was not found.");
    }

    await tx
      .update(groupOrders)
      .set({ version: group.version + 1, updatedAt: now })
      .where(eq(groupOrders.id, group.id));

    await tx
      .delete(orderConfirmations)
      .where(
        and(eq(orderConfirmations.groupOrderId, group.id), isNull(orderConfirmations.consumedAt)),
      );
  });

  return getGroupOrder(auth, inviteCode, { db, now });
}

async function loadAndValidateGroupCheckoutState(
  tx: AppDatabase,
  groupId: string,
  hostUserId: string,
  now: Date,
) {
  const [group] = await tx
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.id, groupId))
    .for("update")
    .limit(1);

  if (!group) {
    throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
  }
  if (group.hostUserId !== hostUserId) {
    throw new CommerceError(
      "HOST_ONLY_ACTION",
      403,
      "Only the group order host can preview or place the order.",
    );
  }
  const effective = getEffectiveStatus(group.status, group.expiresAt, now);
  if (effective === "EXPIRED") {
    throw new CommerceError("GROUP_EXPIRED", 410, "This group order has expired.");
  }
  if (effective !== "OPEN") {
    throw new CommerceError("GROUP_LOCKED", 409, `Group order is already ${effective}.`);
  }

  const [restaurantRow] = await tx
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, group.restaurantId))
    .limit(1);
  if (!restaurantRow) {
    throw new CommerceError("NOT_FOUND", 404, "Group restaurant was not found.");
  }
  assertRestaurantOpen(restaurantRow);

  const itemRows = await tx
    .select({ item: groupOrderItems, dish: dishes })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, group.id));

  if (itemRows.length === 0) {
    throw new CommerceError("EMPTY_CART", 400, "Group cart is empty.");
  }

  const participantRows = await tx
    .select({
      participant: groupOrderParticipants,
      profile: userProfiles,
    })
    .from(groupOrderParticipants)
    .innerJoin(userProfiles, eq(groupOrderParticipants.userId, userProfiles.userId))
    .where(eq(groupOrderParticipants.groupOrderId, group.id));

  const participantMap = new Map(participantRows.map((p) => [p.participant.userId, p]));

  for (const { item, dish } of itemRows) {
    const owner = participantMap.get(item.participantUserId);
    if (!owner || owner.participant.approvalStatus !== "APPROVED") {
      throw new CommerceError(
        "PARTICIPANT_NOT_APPROVED",
        409,
        "Group cart contains items from a participant who is not currently approved.",
      );
    }
    assertDishSafeForUser(
      {
        diet: owner.profile.diet,
        allergens: owner.profile.allergens,
      },
      dish,
    );
  }

  const aggregated = new Map<
    string,
    { dishId: string; name: string; unitPricePaise: number; quantity: number; prepMinutes: number }
  >();
  for (const { item, dish } of itemRows) {
    const existing = aggregated.get(dish.id);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      aggregated.set(dish.id, {
        dishId: dish.id,
        name: sanitizeUntrustedMerchantText(dish.name),
        unitPricePaise: dish.pricePaise,
        quantity: item.quantity,
        prepMinutes: dish.prepMinutes,
      });
    }
  }
  const lineItems = [...aggregated.values()].sort((a, b) => a.dishId.localeCompare(b.dishId));
  for (const li of lineItems) {
    if (li.quantity > MAX_ITEM_QUANTITY) {
      throw new CommerceError(
        "INVALID_QUANTITY",
        400,
        `Combined quantity for "${li.name}" exceeds ${MAX_ITEM_QUANTITY}.`,
      );
    }
  }

  const subtotalPaise = lineItems.reduce((sum, li) => sum + li.unitPricePaise * li.quantity, 0);
  const participantRestrictionsHash = computeParticipantRestrictionsHash(
    participantRows.map((p) => ({
      userId: p.participant.userId,
      diet: p.profile.diet,
      allergens: p.profile.allergens,
      approvalStatus: p.participant.approvalStatus,
    })),
  );

  const [hostProfileRow] = await tx
    .select()
    .from(userProfiles)
    .where(eq(userProfiles.userId, hostUserId))
    .limit(1);
  const [hostAddrRow] = await tx
    .select()
    .from(deliveryAddresses)
    .where(eq(deliveryAddresses.userId, hostUserId))
    .limit(1);

  const restaurantCity = normalizeCity(restaurantRow.city) ?? "Bengaluru";
  const cityMeta = getCityMetadata(restaurantCity);
  const deliveryLat = hostAddrRow?.lat ?? cityMeta.lat;
  const deliveryLng = hostAddrRow?.lng ?? cityMeta.lng;
  const deliveryAddress = hostAddrRow?.addressLine ?? cityMeta.defaultAddressLine;
  const travelMinutes = calculateTravelMinutes(
    { lat: deliveryLat, lng: deliveryLng },
    { lat: restaurantRow.lat, lng: restaurantRow.lng },
  );
  const etaMinutes = calculateDishEtaMinutes(
    aggregateOrderPrepMinutes(lineItems.map((i) => i.prepMinutes)),
    travelMinutes,
  );

  const cartHash = computeCanonicalCartHash(
    restaurantRow.id,
    lineItems.map((li) => ({
      dishId: li.dishId,
      quantity: li.quantity,
      unitPricePaise: li.unitPricePaise,
    })),
  );

  return {
    group,
    restaurantRow,
    restaurantCity,
    lineItems,
    subtotalPaise,
    totalPaise: subtotalPaise,
    etaMinutes,
    cartHash,
    participantRestrictionsHash,
    defaultBudgetPaise: hostProfileRow?.defaultBudgetPaise ?? null,
    deliveryAddressId: hostAddrRow?.id ?? null,
    deliveryAddress,
    deliveryLat,
    deliveryLng,
  };
}

export async function previewGroupOrder(
  hostAuth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  rawInput: unknown = {},
  options: GroupServiceOptions = {},
): Promise<GroupOrderPreviewDto> {
  const input = parseOrThrow(previewGroupOrderSchema, rawInput ?? {});
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();
  const ttlSeconds = options.confirmationTtlSeconds ?? env.CONFIRMATION_TTL_SECONDS;
  const highValueThresholdPaise = getHighValueThresholdPaise(options.highValueThresholdInr);

  return db.transaction(async (tx) => {
    const [lookup] = await tx
      .select({ id: groupOrders.id })
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .limit(1);
    if (!lookup) {
      throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
    }

    const state = await loadAndValidateGroupCheckoutState(
      tx as unknown as AppDatabase,
      lookup.id,
      hostAuth.userId,
      now,
    );

    const orderBudgetPaise =
      input.orderBudgetInr !== undefined ? rupeesToPaise(input.orderBudgetInr) : null;
    if (orderBudgetPaise !== null && state.totalPaise > orderBudgetPaise) {
      throw new CommerceError(
        "ORDER_BUDGET_EXCEEDED",
        422,
        `Group order total ₹${paiseToRupees(state.totalPaise)} exceeds explicit budget ₹${input.orderBudgetInr}.`,
      );
    }

    const requiresHighValueConfirmation = isHighValueTotalPaise(
      state.totalPaise,
      options.highValueThresholdInr,
    );
    const requiresDefaultBudgetConfirmation =
      state.defaultBudgetPaise !== null && state.totalPaise > state.defaultBudgetPaise;

    const bindingHash = computeGroupBindingHash({
      hostUserId: hostAuth.userId,
      groupOrderId: state.group.id,
      groupVersion: state.group.version,
      cartHash: state.cartHash,
      participantRestrictionsHash: state.participantRestrictionsHash,
      defaultBudgetPaise: state.defaultBudgetPaise,
      orderBudgetPaise,
      deliveryAddress: state.deliveryAddress,
      deliveryCity: state.restaurantCity,
      deliveryLat: state.deliveryLat,
      deliveryLng: state.deliveryLng,
    });

    const confirmationId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    const snapshot: StoredGroupConfirmationSnapshot = {
      kind: "group",
      groupOrderId: state.group.id,
      groupVersion: state.group.version,
      bindingHash,
      participantRestrictionsHash: state.participantRestrictionsHash,
      defaultBudgetPaise: state.defaultBudgetPaise,
      orderBudgetPaise,
      highValueThresholdPaise,
      requiresDefaultBudgetConfirm: requiresDefaultBudgetConfirmation,
      defaultBudgetAcknowledgedAt: null,
      requiresHighValueConfirm: requiresHighValueConfirmation,
      highValueAcknowledgedAt: null,
      restaurantId: state.restaurantRow.id,
      restaurantName: sanitizeUntrustedMerchantText(state.restaurantRow.name),
      restaurantCity: state.restaurantCity,
      deliveryAddress: state.deliveryAddress,
      deliveryLat: state.deliveryLat,
      deliveryLng: state.deliveryLng,
    };

    await tx
      .delete(orderConfirmations)
      .where(
        and(
          eq(orderConfirmations.groupOrderId, state.group.id),
          isNull(orderConfirmations.consumedAt),
        ),
      );

    await tx.insert(orderConfirmations).values({
      id: confirmationId,
      userId: hostAuth.userId,
      cartId: null,
      groupOrderId: state.group.id,
      restaurantId: state.restaurantRow.id,
      cartHash: state.cartHash,
      subtotalPaise: state.subtotalPaise,
      totalPaise: state.totalPaise,
      etaMinutes: state.etaMinutes,
      requiresHighValueConfirm: requiresHighValueConfirmation,
      snapshotJson: snapshot,
      expiresAt,
      createdAt: now,
    });

    return {
      confirmationId,
      groupOrderId: state.group.id,
      inviteCode: state.group.inviteCode,
      groupVersion: state.group.version,
      expiresAt: expiresAt.toISOString(),
      restaurant: {
        id: state.restaurantRow.id,
        name: sanitizeUntrustedMerchantText(state.restaurantRow.name),
        city: state.restaurantCity,
        isOpen: state.restaurantRow.isOpen,
      },
      deliveryAddress: state.deliveryAddress,
      items: state.lineItems.map((li) => ({
        dishId: li.dishId,
        name: li.name,
        quantity: li.quantity,
        unitPriceInr: paiseToRupees(li.unitPricePaise),
        lineTotalInr: paiseToRupees(li.unitPricePaise * li.quantity),
      })),
      subtotalInr: paiseToRupees(state.subtotalPaise),
      totalInr: paiseToRupees(state.totalPaise),
      etaMinutes: state.etaMinutes,
      defaultBudgetInr:
        state.defaultBudgetPaise !== null ? paiseToRupees(state.defaultBudgetPaise) : null,
      orderBudgetInr: input.orderBudgetInr ?? null,
      requiresDefaultBudgetConfirmation,
      requiresHighValueConfirmation,
      crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
    };
  });
}

export async function acknowledgeGroupOrderConfirmation(
  hostAuth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<{
  confirmationId: string;
  highValueAcknowledged: boolean;
  defaultBudgetAcknowledged: boolean;
}> {
  const input = parseOrThrow(acknowledgeGroupConfirmationSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  return db.transaction(async (tx) => {
    const [lookup] = await tx
      .select({ id: groupOrders.id })
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .limit(1);
    if (!lookup) {
      throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
    }

    const state = await loadAndValidateGroupCheckoutState(
      tx as unknown as AppDatabase,
      lookup.id,
      hostAuth.userId,
      now,
    );

    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, input.confirmationId))
      .for("update")
      .limit(1);

    if (
      !confirmation ||
      confirmation.userId !== hostAuth.userId ||
      confirmation.groupOrderId !== state.group.id
    ) {
      throw new CommerceError("INVALID_CONFIRMATION", 409, "Group confirmation ID is invalid.");
    }
    if (confirmation.consumedAt !== null) {
      throw new CommerceError("CONFIRMATION_ALREADY_USED", 409, "Confirmation already used.");
    }
    if (confirmation.expiresAt.getTime() <= now.getTime()) {
      throw new CommerceError("CONFIRMATION_EXPIRED", 409, "Confirmation expired.");
    }

    const parsed = storedGroupConfirmationSnapshotSchema.safeParse(confirmation.snapshotJson);
    if (!parsed.success) {
      throw new CommerceError("INVALID_CONFIRMATION", 409, "Group confirmation snapshot invalid.");
    }
    const snap = parsed.data;

    if (state.cartHash !== confirmation.cartHash || state.group.version !== snap.groupVersion) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Group cart changed since preview; please preview again.",
      );
    }

    const updatedSnap: StoredGroupConfirmationSnapshot = {
      ...snap,
      ...(input.confirmHighValue && snap.requiresHighValueConfirm
        ? { highValueAcknowledgedAt: now.toISOString() }
        : {}),
      ...(input.confirmDefaultBudgetExceeded && snap.requiresDefaultBudgetConfirm
        ? { defaultBudgetAcknowledgedAt: now.toISOString() }
        : {}),
    };

    await tx
      .update(orderConfirmations)
      .set({ snapshotJson: updatedSnap })
      .where(eq(orderConfirmations.id, confirmation.id));

    return {
      confirmationId: confirmation.id,
      highValueAcknowledged: Boolean(updatedSnap.highValueAcknowledgedAt),
      defaultBudgetAcknowledged: Boolean(updatedSnap.defaultBudgetAcknowledgedAt),
    };
  });
}

export async function placeGroupOrder(
  hostAuth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<OrderDetailDto> {
  const input = parseOrThrow(placeGroupOrderSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const createdOrderId = await db.transaction(async (tx) => {
    const [lookup] = await tx
      .select({ id: groupOrders.id })
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .limit(1);
    if (!lookup) {
      throw new CommerceError("NOT_FOUND", 404, "Group order was not found.");
    }

    const state = await loadAndValidateGroupCheckoutState(
      tx as unknown as AppDatabase,
      lookup.id,
      hostAuth.userId,
      now,
    );

    const [confirmation] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, input.confirmationId))
      .for("update")
      .limit(1);

    if (
      !confirmation ||
      confirmation.userId !== hostAuth.userId ||
      confirmation.groupOrderId !== state.group.id
    ) {
      throw new CommerceError(
        "INVALID_CONFIRMATION",
        409,
        "Group confirmation ID is invalid or does not belong to the host.",
      );
    }
    if (confirmation.consumedAt !== null) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        409,
        "Group confirmation ID has already been consumed.",
      );
    }
    if (confirmation.expiresAt.getTime() <= now.getTime()) {
      throw new CommerceError(
        "CONFIRMATION_EXPIRED",
        409,
        "Group confirmation ID has expired; preview again.",
      );
    }

    const parsed = storedGroupConfirmationSnapshotSchema.safeParse(confirmation.snapshotJson);
    if (!parsed.success) {
      throw new CommerceError("INVALID_CONFIRMATION", 409, "Group confirmation snapshot invalid.");
    }
    const snap = parsed.data;

    if (state.cartHash !== confirmation.cartHash || state.group.version !== snap.groupVersion) {
      throw new CommerceError(
        "CART_CHANGED_SINCE_PREVIEW",
        409,
        "Group cart changed since preview; please preview again.",
      );
    }

    const liveBindingHash = computeGroupBindingHash({
      hostUserId: hostAuth.userId,
      groupOrderId: state.group.id,
      groupVersion: state.group.version,
      cartHash: state.cartHash,
      participantRestrictionsHash: state.participantRestrictionsHash,
      defaultBudgetPaise: state.defaultBudgetPaise,
      orderBudgetPaise: snap.orderBudgetPaise,
      deliveryAddress: state.deliveryAddress,
      deliveryCity: state.restaurantCity,
      deliveryLat: state.deliveryLat,
      deliveryLng: state.deliveryLng,
    });
    if (liveBindingHash !== snap.bindingHash) {
      throw new CommerceError(
        "CONFIRMATION_INVALIDATED",
        409,
        "Participant restrictions, budget, or host address changed since preview; please preview again.",
      );
    }

    if (
      snap.requiresDefaultBudgetConfirm &&
      !snap.defaultBudgetAcknowledgedAt &&
      input.confirmDefaultBudgetExceeded !== true
    ) {
      throw new CommerceError(
        "DEFAULT_BUDGET_CONFIRMATION_REQUIRED",
        409,
        "Group order exceeds host default budget. Explicit confirmation required.",
      );
    }

    if (
      snap.requiresHighValueConfirm &&
      !snap.highValueAcknowledgedAt &&
      input.confirmHighValue !== true
    ) {
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        409,
        `Group order total ₹${paiseToRupees(state.totalPaise)} exceeds high-value threshold. Explicit host acknowledgement required.`,
      );
    }

    const orderId = crypto.randomUUID();
    const [consumed] = await tx
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(and(eq(orderConfirmations.id, confirmation.id), isNull(orderConfirmations.consumedAt)))
      .returning();

    if (!consumed) {
      throw new CommerceError(
        "CONFIRMATION_ALREADY_USED",
        409,
        "Group confirmation ID was already consumed concurrently.",
      );
    }

    await tx.insert(orders).values({
      id: orderId,
      userId: hostAuth.userId,
      restaurantId: state.restaurantRow.id,
      confirmationId: confirmation.id,
      deliveryAddressId: state.deliveryAddressId,
      status: "PLACED",
      subtotalPaise: state.subtotalPaise,
      totalPaise: state.totalPaise,
      etaMinutes: state.etaMinutes,
      deliveryAddressSnapshot: state.deliveryAddress,
      deliveryLat: state.deliveryLat,
      deliveryLng: state.deliveryLng,
      placedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await tx.insert(orderItems).values(
      state.lineItems.map((li) => ({
        orderId,
        dishId: li.dishId,
        dishNameSnapshot: li.name,
        unitPricePaise: li.unitPricePaise,
        quantity: li.quantity,
        lineTotalPaise: li.unitPricePaise * li.quantity,
        createdAt: now,
      })),
    );

    await tx.insert(orderStatusHistory).values({
      orderId,
      fromStatus: null,
      toStatus: "PLACED",
      actor: "group_host",
      note: `Group order "${state.group.title}" placed by host`,
      occurredAt: now,
    });

    await tx
      .update(groupOrders)
      .set({
        status: "PLACED",
        placedOrderId: orderId,
        version: state.group.version + 1,
        updatedAt: now,
      })
      .where(eq(groupOrders.id, state.group.id));

    return orderId;
  });

  return getOrder(hostAuth, createdOrderId, { db, now });
}

export async function updateGroupOrderRestaurant(
  hostAuth: Pick<AuthenticatedContext, "userId">,
  inviteCode: string,
  rawInput: unknown,
  options: GroupServiceOptions = {},
): Promise<GroupOrderDetailDto> {
  const input = parseOrThrow(updateGroupRestaurantInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  const shouldNoop = await db.transaction(async (tx) => {
    const [group] = await tx
      .select()
      .from(groupOrders)
      .where(eq(groupOrders.inviteCode, inviteCode))
      .for("update")
      .limit(1);

    if (!group) {
      throw new CommerceError("NOT_FOUND", 404, "Group order invite link was not found.");
    }
    if (group.hostUserId !== hostAuth.userId) {
      throw new CommerceError(
        "CROSS_USER_ACCESS_DENIED",
        403,
        "Only the group host can change the restaurant.",
      );
    }
    const effective = getEffectiveStatus(group.status, group.expiresAt, now);
    if (effective === "EXPIRED") {
      throw new CommerceError("GROUP_EXPIRED", 410, "This group order invite link has expired.");
    }
    if (effective !== "OPEN") {
      throw new CommerceError(
        "GROUP_LOCKED",
        409,
        `Group order is no longer open (status: ${effective}).`,
      );
    }
    if (input.expectedVersion !== undefined && group.version !== input.expectedVersion) {
      throw new CommerceError(
        "VERSION_CONFLICT",
        409,
        "Group order was updated by someone else. Please refresh and try again.",
        { currentVersion: group.version },
      );
    }

    const [targetRestaurant] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, input.restaurantId))
      .limit(1);

    if (!targetRestaurant) {
      throw new CommerceError(
        "NOT_FOUND",
        404,
        `Restaurant "${input.restaurantId}" was not found.`,
      );
    }
    assertRestaurantOpen(targetRestaurant);

    if (group.restaurantId === targetRestaurant.id) {
      return true;
    }

    const existingItems = await tx
      .select({ id: groupOrderItems.id })
      .from(groupOrderItems)
      .where(eq(groupOrderItems.groupOrderId, group.id));

    if (existingItems.length > 0 && !input.clearExistingItems) {
      throw new CommerceError(
        "RESTAURANT_CONFLICT",
        409,
        "Group cart already has items. Confirm clearing existing items to switch restaurants.",
      );
    }

    if (existingItems.length > 0) {
      await tx.delete(groupOrderItems).where(eq(groupOrderItems.groupOrderId, group.id));
    }

    await tx
      .update(groupOrders)
      .set({
        restaurantId: targetRestaurant.id,
        version: group.version + 1,
        updatedAt: now,
      })
      .where(eq(groupOrders.id, group.id));

    await tx
      .delete(orderConfirmations)
      .where(
        and(eq(orderConfirmations.groupOrderId, group.id), isNull(orderConfirmations.consumedAt)),
      );

    return false;
  });

  if (shouldNoop) {
    return getGroupOrder(hostAuth, inviteCode, { db, now });
  }
  return getGroupOrder(hostAuth, inviteCode, { db, now });
}
