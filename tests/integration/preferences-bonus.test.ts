import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { GET as preferencesGet } from "@/app/api/profile/preferences/route";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { verifyAccessToken } from "@/lib/jwt";
import { updateAuthenticatedProfile } from "@/services/auth";
import { addCartItem } from "@/services/cart";
import { cancelOrder, placeOrder, previewOrder } from "@/services/orders";
import { getUserOrderPreferences } from "@/services/preferences";

const TEST_AUTH_SECRET = "prefs-and-bonus-phase6-secret-32-chars!!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

async function issueEvalUser(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
}) {
  const res = await evalTokenPost(
    new NextRequest("http://localhost:3000/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    }),
  );
  const { token } = (await res.json()) as { token: string };
  const verified = await verifyAccessToken(token, { secret: TEST_AUTH_SECRET });
  return { token, userId: verified.userId };
}

describe("Phase 6 (G2) Preference Memory from Past Orders", () => {
  let pgClient: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let prevAuthSecret: string | undefined;

  beforeAll(async () => {
    prevAuthSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;

    pgClient = new PGlite();
    db = drizzle(pgClient, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    await seedDatabase(db, loadDatasetFromDirectory());
    setDbOverride(db);
  });

  afterAll(async () => {
    setDbOverride(null);
    await closeDbConnections();
    await pgClient.close();
    if (prevAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = prevAuthSecret;
    }
  });

  it("aggregates past non-cancelled orders cleanly, isolates users, and revalidates current allergies", async () => {
    const alice = await issueEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const bob = await issueEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });

    // Place 2 valid non-cancelled orders for Alice (D0001 twice), plus 1 cancelled order (ignored)
    await addCartItem({ userId: alice.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const p1 = await previewOrder({ userId: alice.userId }, {}, { db });
    await placeOrder({ userId: alice.userId }, { confirmationId: p1.confirmationId }, { db });

    await addCartItem({ userId: alice.userId }, { dishId: "D0001", quantity: 2 }, { db });
    const p2 = await previewOrder({ userId: alice.userId }, {}, { db });
    await placeOrder({ userId: alice.userId }, { confirmationId: p2.confirmationId }, { db });

    // Cancelled order at R007 (D0151+ or D0005 at R001) should not skew "your usual"
    await addCartItem({ userId: alice.userId }, { dishId: "D0005", quantity: 1 }, { db });
    const p3 = await previewOrder({ userId: alice.userId }, {}, { db });
    const cancelled = await placeOrder(
      { userId: alice.userId },
      { confirmationId: p3.confirmationId },
      { db },
    );
    await cancelOrder(
      { userId: alice.userId },
      cancelled.orderId,
      { reason: "Cancelled for test" },
      { db },
    );

    // Bob has zero orders -> isolated empty preferences
    const bobPrefs = await getUserOrderPreferences({ userId: bob.userId }, { db });
    expect(bobPrefs.totalPastOrders).toBe(0);
    expect(bobPrefs.favoriteDishes).toHaveLength(0);
    expect(bobPrefs.promptSummary).toBeNull();

    // GET /api/profile/preferences auth + anti-spoofing check
    const unauthRes = await preferencesGet(
      new NextRequest("http://localhost:3000/api/profile/preferences"),
    );
    expect(unauthRes.status).toBe(401);

    const spoofRes = await preferencesGet(
      new NextRequest(`http://localhost:3000/api/profile/preferences?userId=${alice.userId}`, {
        headers: { authorization: `Bearer ${bob.token}` },
      }),
    );
    expect(spoofRes.status).toBe(403);

    const aliceHttp = await preferencesGet(
      new NextRequest("http://localhost:3000/api/profile/preferences", {
        headers: { authorization: `Bearer ${alice.token}` },
      }),
    );
    expect(aliceHttp.status).toBe(200);
    const aliceJson = (await aliceHttp.json()) as {
      preferences: Awaited<ReturnType<typeof getUserOrderPreferences>>;
    };
    expect(aliceJson.preferences.totalPastOrders).toBe(2);
    expect(aliceJson.preferences.favoriteDishes[0]?.dishId).toBe("D0001");
    expect(aliceJson.preferences.favoriteDishes[0]?.orderCount).toBe(2);
    expect(aliceJson.preferences.favoriteDishes[0]?.safeForUser).toBe(true);
    expect(aliceJson.preferences.promptSummary).toContain("D0001");

    // If Alice switches diet to "jain", non-Jain D0001 must immediately be marked unsafe
    await updateAuthenticatedProfile({ userId: alice.userId }, { diet: "jain" }, { db });
    const rechecked = await getUserOrderPreferences({ userId: alice.userId }, { db });
    expect(rechecked.favoriteDishes[0]?.dishId).toBe("D0001");
    expect(rechecked.favoriteDishes[0]?.safeForUser).toBe(false);
    expect(rechecked.promptSummary).not.toContain("D0001");

    // Revalidate live price drift & restaurant closure
    await updateAuthenticatedProfile({ userId: alice.userId }, { diet: "veg" }, { db });
    await db.update(schema.dishes).set({ pricePaise: 39900 }).where(eq(schema.dishes.id, "D0001"));
    const priceRecheck = await getUserOrderPreferences({ userId: alice.userId }, { db });
    expect(priceRecheck.favoriteDishes[0]?.priceInr).toBe(399);
    expect(priceRecheck.favoriteDishes[0]?.lastPaidPriceInr).toBe(343);
    expect(priceRecheck.favoriteDishes[0]?.priceChanged).toBe(true);
    expect(priceRecheck.promptSummary).toContain("price updated from ₹343");

    await db
      .update(schema.restaurants)
      .set({ isOpen: false })
      .where(eq(schema.restaurants.id, "R001"));
    try {
      const closedRecheck = await getUserOrderPreferences({ userId: alice.userId }, { db });
      expect(closedRecheck.favoriteDishes[0]?.restaurantIsOpen).toBe(false);
      expect(closedRecheck.promptSummary).not.toContain("D0001");
    } finally {
      await db
        .update(schema.restaurants)
        .set({ isOpen: true })
        .where(eq(schema.restaurants.id, "R001"));
      await db
        .update(schema.dishes)
        .set({ pricePaise: 34300 })
        .where(eq(schema.dishes.id, "D0001"));
    }
  });
});
