import { eq } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db";
import { carts } from "@/db/schema";
import { paiseToRupees, rupeesToPaise } from "@/lib/money";
import { CommerceError } from "@/services/errors";
import { normalizeAllergenList } from "@/services/guardrails";

import { ensureAndLockUserCart, invalidatePendingConfirmations } from "@/services/cart-state";

type CheckoutCart = Pick<typeof carts.$inferSelect, "statedAllergens" | "orderBudgetPaise">;

export function checkoutAllergens(cart: CheckoutCart, stated: readonly string[] = []): string[] {
  return normalizeAllergenList([...cart.statedAllergens, ...stated]).allNormalized;
}

export function checkoutBudgetPaise(cart: CheckoutCart, requestedInr?: number): number | null {
  const requested = requestedInr === undefined ? null : rupeesToPaise(requestedInr);
  return cart.orderBudgetPaise === null
    ? requested
    : requested === null
      ? cart.orderBudgetPaise
      : Math.min(cart.orderBudgetPaise, requested);
}

export function assertCheckoutBudget(totalPaise: number, budgetPaise: number | null): void {
  if (budgetPaise !== null && totalPaise > budgetPaise) {
    throw new CommerceError(
      "ORDER_BUDGET_EXCEEDED",
      422,
      `Order total ₹${paiseToRupees(totalPaise)} exceeds your explicit total budget of ₹${paiseToRupees(budgetPaise)}. Reduce quantities or explicitly update the budget in chat.`,
    );
  }
}

/** Persist user-declared restrictions before model execution; every adapter reads this cart. */
export async function saveCheckoutConstraints(
  userId: string,
  input: { statedAllergens: readonly string[]; orderBudgetInr?: number },
  options: { db?: AppDatabase; now?: Date } = {},
): Promise<{ statedAllergens: string[]; orderBudgetInr: number | null; changed: boolean }> {
  const db = options.db ?? getDb();
  return db.transaction(async (tx) => {
    const cart = await ensureAndLockUserCart(tx, userId);
    const statedAllergens = checkoutAllergens(cart, input.statedAllergens);
    const orderBudgetPaise =
      input.orderBudgetInr === undefined
        ? cart.orderBudgetPaise
        : rupeesToPaise(input.orderBudgetInr);
    const changed =
      JSON.stringify(statedAllergens) !== JSON.stringify(cart.statedAllergens) ||
      orderBudgetPaise !== cart.orderBudgetPaise;
    const saved = {
      statedAllergens,
      orderBudgetInr: orderBudgetPaise === null ? null : paiseToRupees(orderBudgetPaise),
      changed,
    };
    if (!changed) return saved;
    await tx
      .update(carts)
      .set({ statedAllergens, orderBudgetPaise, updatedAt: options.now ?? new Date() })
      .where(eq(carts.id, cart.id));
    await invalidatePendingConfirmations(tx, userId);
    return saved;
  });
}
