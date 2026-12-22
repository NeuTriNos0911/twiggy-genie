import { eq } from "drizzle-orm";
import type { AppDatabase } from "@/db/index";
import { orders, orderStatusHistory, type OrderStatus } from "@/db/schema";

/**
 * Forward progression stages of an active Twiggy order.
 * Driven deterministically from `orders.placed_at` without background timers or workers,
 * and materialized into PostgreSQL (`orders.status` + `order_status_history`) on access.
 */
export const LIFECYCLE_PROGRESSION = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export type ProgressionStage = (typeof LIFECYCLE_PROGRESSION)[number];

/**
 * Cumulative elapsed seconds from `placed_at` at which each stage is reached.
 * Matches ARCHITECTURE.md Section 4.
 */
export const STAGE_OFFSETS_SECONDS: Record<ProgressionStage, number> = {
  PLACED: 0,
  ACCEPTED: 15,
  PREPARING: 45,
  OUT_FOR_DELIVERY: 120,
  DELIVERED: 240,
};

/**
 * Documented eligible cancellation states: an order may only be cancelled while in
 * `PLACED` or `ACCEPTED` (before kitchen preparation begins at `PREPARING`).
 */
export const CANCELLABLE_ORDER_STATUSES: readonly OrderStatus[] = ["PLACED", "ACCEPTED"];

export function isOrderStatusCancellable(status: OrderStatus): boolean {
  return CANCELLABLE_ORDER_STATUSES.includes(status);
}

export function computeSimulatedStageAt(placedAt: Date, now: Date): ProgressionStage {
  const elapsedSeconds = Math.max(0, (now.getTime() - placedAt.getTime()) / 1000);
  let reached: ProgressionStage = "PLACED";

  for (const stage of LIFECYCLE_PROGRESSION) {
    if (elapsedSeconds >= STAGE_OFFSETS_SECONDS[stage]) {
      reached = stage;
    }
  }

  return reached;
}

export function computeRemainingDeliveryMinutes(
  placedAt: Date,
  etaMinutes: number,
  effectiveStatus: OrderStatus,
  now: Date,
): number {
  if (effectiveStatus === "DELIVERED" || effectiveStatus === "CANCELLED") {
    return 0;
  }
  const targetTimestampMs = placedAt.getTime() + etaMinutes * 60_000;
  const remainingMs = targetTimestampMs - now.getTime();
  return Math.max(1, Math.ceil(remainingMs / 60_000));
}

export interface OrderTimelineEntryDto {
  status: OrderStatus;
  reached: boolean;
  timestamp: string | null;
}

export function buildOrderTimeline(
  placedAt: Date,
  cancelledAt: Date | null,
  effectiveStatus: OrderStatus,
): OrderTimelineEntryDto[] {
  if (effectiveStatus === "CANCELLED") {
    const cancelTime = cancelledAt ?? placedAt;
    const timeline: OrderTimelineEntryDto[] = [];
    for (const stage of LIFECYCLE_PROGRESSION) {
      const stageTimestamp = new Date(placedAt.getTime() + STAGE_OFFSETS_SECONDS[stage] * 1000);
      const reachedBeforeCancel = stageTimestamp.getTime() <= cancelTime.getTime();
      if (reachedBeforeCancel) {
        timeline.push({
          status: stage,
          reached: true,
          timestamp: stageTimestamp.toISOString(),
        });
      }
    }
    timeline.push({
      status: "CANCELLED",
      reached: true,
      timestamp: cancelTime.toISOString(),
    });
    return timeline;
  }

  const currentIdx = LIFECYCLE_PROGRESSION.indexOf(effectiveStatus as ProgressionStage);
  return LIFECYCLE_PROGRESSION.map((stage, idx) => {
    const scheduledAt = new Date(placedAt.getTime() + STAGE_OFFSETS_SECONDS[stage] * 1000);
    const reached = idx <= currentIdx;
    return {
      status: stage,
      reached,
      timestamp: reached ? scheduledAt.toISOString() : null,
    };
  });
}

type TxClient = Pick<AppDatabase, "select" | "insert" | "update">;

/**
 * Synchronizes an order's persisted database status and `order_status_history` forward
 * according to elapsed time from `placed_at`. Safe under concurrent requests when called
 * inside a transaction holding a `FOR UPDATE` row lock on `orders`.
 */
export async function syncOrderLifecycleInTx(
  tx: TxClient,
  orderRow: typeof orders.$inferSelect,
  now: Date,
): Promise<typeof orders.$inferSelect> {
  if (
    orderRow.status === "CANCELLED" ||
    orderRow.cancelledAt !== null ||
    orderRow.status === "DELIVERED"
  ) {
    return orderRow;
  }

  const currentIdx = LIFECYCLE_PROGRESSION.indexOf(orderRow.status as ProgressionStage);
  const targetStage = computeSimulatedStageAt(orderRow.placedAt, now);
  const targetIdx = LIFECYCLE_PROGRESSION.indexOf(targetStage);

  if (currentIdx === -1 || targetIdx <= currentIdx) {
    return orderRow;
  }

  const existingHistory = await tx
    .select({ toStatus: orderStatusHistory.toStatus })
    .from(orderStatusHistory)
    .where(eq(orderStatusHistory.orderId, orderRow.id));

  const recordedStatuses = new Set(existingHistory.map((h) => h.toStatus));
  let previousStage: OrderStatus = orderRow.status;

  for (let idx = currentIdx + 1; idx <= targetIdx; idx += 1) {
    const nextStage = LIFECYCLE_PROGRESSION[idx]!;
    if (!recordedStatuses.has(nextStage)) {
      const occurredAt = new Date(
        orderRow.placedAt.getTime() + STAGE_OFFSETS_SECONDS[nextStage] * 1000,
      );
      await tx.insert(orderStatusHistory).values({
        orderId: orderRow.id,
        fromStatus: previousStage,
        toStatus: nextStage,
        actor: "simulator",
        note: `Transitioned to ${nextStage} based on elapsed order timestamp.`,
        occurredAt,
      });
    }
    previousStage = nextStage;
  }

  const [updatedOrder] = await tx
    .update(orders)
    .set({
      status: targetStage,
      updatedAt: now,
    })
    .where(eq(orders.id, orderRow.id))
    .returning();

  return updatedOrder ?? { ...orderRow, status: targetStage, updatedAt: now };
}
