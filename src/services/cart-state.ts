import { and, eq, isNull } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { carts, orderConfirmations } from "@/db/schema";

type CartTransaction = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

export async function ensureAndLockUserCart(tx: CartTransaction, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing({ target: carts.userId });
  const [cart] = await tx
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .for("update")
    .limit(1);
  if (!cart) throw new Error("Failed to acquire lock on user cart.");
  return cart;
}

export async function invalidatePendingConfirmations(
  tx: CartTransaction,
  userId: string,
): Promise<void> {
  await tx
    .delete(orderConfirmations)
    .where(and(eq(orderConfirmations.userId, userId), isNull(orderConfirmations.consumedAt)));
}
