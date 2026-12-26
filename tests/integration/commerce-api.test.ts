import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DELETE as cartClearDelete,
  GET as cartGet,
  POST as cartAddPost,
} from "@/app/api/cart/route";
import {
  DELETE as cartItemDelete,
  PATCH as cartItemPatch,
} from "@/app/api/cart/items/[dishId]/route";
import { POST as cartReplacePost } from "@/app/api/cart/replace/route";
import { POST as orderCancelPost } from "@/app/api/orders/[id]/cancel/route";
import { GET as orderDetailGet } from "@/app/api/orders/[id]/route";
import { POST as orderPreviewPost } from "@/app/api/orders/preview/route";
import { GET as ordersListGet, POST as orderPlacePost } from "@/app/api/orders/route";
import { GET as restaurantMenuGet } from "@/app/api/restaurants/[id]/menu/route";
import { GET as restaurantsSearchGet } from "@/app/api/restaurants/route";
import { closeDbConnections, setDbOverride } from "@/db/index";
import * as schema from "@/db/schema";
import { dishes, restaurants } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { createEvalUserToken } from "@/services/auth";
import { addCartItem, clearCart, getActiveCart } from "@/services/cart";
import { cancelOrder, getOrder, placeOrder, previewOrder } from "@/services/orders";

const TEST_AUTH_SECRET = "commerce-integration-secret-minimum-32-characters-long!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

describe("Phase 2 Commerce API integration: search, ETA, cart, guardrails, lifecycle & isolation", () => {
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

  async function issueProfileToken(profile: {
    diet: "veg" | "nonveg" | "jain" | "eggetarian";
    allergens: string[];
    city: string;
    budget?: number;
    lat?: number;
    lng?: number;
  }) {
    return createEvalUserToken(profile, {
      db,
      jwtSecret: TEST_AUTH_SECRET,
    });
  }

  it("filters restaurants and dishes by cuisine, diet, allergen, price, rating, spice, ETA, and pagination stably", async () => {
    const user = await issueProfileToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 300,
    });

    // 1. Cuisine + spicy + price + ETA filter (Intent #1 scenario: spicy veg no-peanut <= 300 in <= 30m)
    const searchRes = await restaurantsSearchGet(
      new NextRequest(
        "http://localhost:3000/api/restaurants?minSpiceLevel=3&maxPrice=300&maxEtaMinutes=30",
        {
          headers: { authorization: `Bearer ${user.token}` },
        },
      ),
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      city: string;
      pagination: { total: number };
      results: Array<{
        id: string;
        isOpen: boolean;
        estimatedEtaMinutes: number;
        matchingDishCount: number;
        minMatchingPriceInr: number;
        descriptionTrust: string;
        matchingDishes: Array<{
          id: string;
          vegType: string;
          allergens: string[];
          spiceLevel: number;
          priceInr: number;
          etaMinutes: number;
        }>;
      }>;
    };

    expect(searchBody.city).toBe("Bengaluru");
    expect(searchBody.results.length).toBeGreaterThan(0);

    for (const r of searchBody.results) {
      expect(r.isOpen).toBe(true);
      expect(r.matchingDishCount).toBeGreaterThanOrEqual(1);
      expect(r.estimatedEtaMinutes).toBeLessThanOrEqual(30);
      expect(r.minMatchingPriceInr).toBeLessThanOrEqual(300);
      expect(r.descriptionTrust).toBe("untrusted_merchant_data");
      for (const d of r.matchingDishes) {
        expect(d.vegType).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
        expect(d.spiceLevel).toBeGreaterThanOrEqual(3);
        expect(d.priceInr).toBeLessThanOrEqual(300);
        expect(d.etaMinutes).toBeLessThanOrEqual(30);
      }
    }

    // 2. Soy-allergic user searching Chinese cuisine -> 0 results (every Chinese dish contains soy)
    const soyUser = await issueProfileToken({
      diet: "veg",
      allergens: ["soy"],
      city: "Hyderabad",
    });
    const soyChineseRes = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?cuisine=Chinese", {
        headers: { authorization: `Bearer ${soyUser.token}` },
      }),
    );
    expect(soyChineseRes.status).toBe(200);
    const soyChineseBody = (await soyChineseRes.json()) as { results: unknown[] };
    expect(soyChineseBody.results).toHaveLength(0);

    // 3. Rating and price exact boundary checks on R001 (rating 4.7, D0001 price 343)
    const ratingPassRes = await restaurantsSearchGet(
      new NextRequest(
        "http://localhost:3000/api/restaurants?restaurantName=Chaat%20Hub%201&minRating=4.7",
        { headers: { authorization: `Bearer ${user.token}` } },
      ),
    );
    const ratingPassJson = (await ratingPassRes.json()) as { results: Array<{ id: string }> };
    expect(ratingPassJson.results.map((r) => r.id)).toEqual(["R001"]);

    const ratingExcludeRes = await restaurantsSearchGet(
      new NextRequest(
        "http://localhost:3000/api/restaurants?restaurantName=Chaat%20Hub%201&minRating=4.8",
        { headers: { authorization: `Bearer ${user.token}` } },
      ),
    );
    const ratingExcludeJson = (await ratingExcludeRes.json()) as { results: unknown[] };
    expect(ratingExcludeJson.results).toHaveLength(0);

    // Menu price boundary on R001: D0001 costs 343 INR
    const menuAt343 = await restaurantMenuGet(
      new NextRequest("http://localhost:3000/api/restaurants/R001/menu?maxPrice=343", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
      { params: Promise.resolve({ id: "R001" }) },
    );
    const menu343Json = (await menuAt343.json()) as { dishes: Array<{ id: string }> };
    expect(menu343Json.dishes.some((d) => d.id === "D0001")).toBe(true);

    const menuAt342 = await restaurantMenuGet(
      new NextRequest("http://localhost:3000/api/restaurants/R001/menu?maxPrice=342", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
      { params: Promise.resolve({ id: "R001" }) },
    );
    const menu342Json = (await menuAt342.json()) as { dishes: Array<{ id: string }> };
    expect(menu342Json.dishes.some((d) => d.id === "D0001")).toBe(false);

    // 4. Stable pagination without duplicates or gaps
    const page1Res = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?sortBy=rating&limit=5&offset=0", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    const page2Res = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?sortBy=rating&limit=5&offset=5", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    const page1 = (await page1Res.json()) as { results: Array<{ id: string }> };
    const page2 = (await page2Res.json()) as { results: Array<{ id: string }> };
    const page1Ids = page1.results.map((r) => r.id);
    const page2Ids = page2.results.map((r) => r.id);
    expect(page1Ids).toHaveLength(5);
    expect(page2Ids).toHaveLength(5);
    expect(page1Ids.filter((id) => page2Ids.includes(id))).toHaveLength(0);
  });

  it("keeps biryani availability tied to actual city menus rather than restaurant branding", async () => {
    const user = await issueProfileToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const headers = { authorization: `Bearer ${user.token}` };
    const local = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?cuisine=Biryani&limit=50", {
        headers,
      }),
    );
    expect(local.status).toBe(200);
    expect(await local.json()).toMatchObject({ city: "Bengaluru", results: [] });

    const brandedMenu = await restaurantMenuGet(
      new NextRequest("http://localhost:3000/api/restaurants/R031/menu", { headers }),
      { params: Promise.resolve({ id: "R031" }) },
    );
    const menu = (await brandedMenu.json()) as {
      restaurant: { cuisine: string };
      dishes: Array<{ name: string }>;
    };
    expect(menu.restaurant.cuisine).toBe("Desserts");
    expect(menu.dishes.length).toBeGreaterThan(0);
    expect(menu.dishes.every((dish) => !/biryani/i.test(dish.name))).toBe(true);

    const otherCity = await restaurantsSearchGet(
      new NextRequest(
        "http://localhost:3000/api/restaurants?city=Hyderabad&cuisine=Biryani&maxPrice=350&maxSpiceLevel=4&limit=50",
        { headers },
      ),
    );
    expect(otherCity.status).toBe(200);
    const results = (await otherCity.json()) as {
      city: string;
      results: Array<{
        city: string;
        isOpen: boolean;
        matchingDishes: Array<{
          name: string;
          vegType: string;
          allergens: string[];
          priceInr: number;
          spiceLevel: number;
        }>;
      }>;
    };
    expect(results.city).toBe("Hyderabad");
    expect(results.results.length).toBeGreaterThan(0);
    for (const restaurant of results.results) {
      expect(restaurant.city).toBe("Hyderabad");
      expect(restaurant.isOpen).toBe(true);
      for (const dish of restaurant.matchingDishes) {
        expect(dish.name).toMatch(/biryani/i);
        expect(dish.vegType).toBe("veg");
        expect(dish.allergens).not.toContain("peanut");
        expect(dish.priceInr).toBeLessThanOrEqual(350);
        expect(dish.spiceLevel).toBeLessThanOrEqual(4);
      }
    }
  });

  it("supports fuzzy typo search while never silently substituting uncertain named restaurants", async () => {
    const user = await issueProfileToken({
      diet: "nonveg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    // Confident typo ("Chat Hub 1" -> "Chaat Hub 1" / R001)
    const confidentRes = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?restaurantName=Chat%20Hub%201", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    const confidentBody = (await confidentRes.json()) as {
      nameResolution: { status: string };
      results: Array<{ id: string }>;
    };
    expect(confidentBody.nameResolution.status).toBe("confident_fuzzy");
    expect(confidentBody.results.map((r) => r.id)).toEqual(["R001"]);

    // Uncertain / nonexistent named restaurant ("Spice House 7" in Bengaluru -> must NOT substitute R007 "Dosa Junction 7")
    const uncertainRes = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?restaurantName=Spice%20House%207", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    const uncertainBody = (await uncertainRes.json()) as {
      nameResolution: { status: string; requestedName: string };
      results: unknown[];
    };
    expect(uncertainBody.nameResolution.status).toBe("no_confident_match");
    expect(uncertainBody.results).toHaveLength(0);
  });

  it("enforces closed-restaurant rejection when adding items, replacing items, previewing, and placing orders", async () => {
    const user = await issueProfileToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    // R013 is closed in Bengaluru; find one of its dishes
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, "R013"))
      .limit(1);
    expect(closedDish).toBeDefined();

    // 1. Adding from closed restaurant -> 409 RESTAURANT_CLOSED
    const closedAddRes = await cartAddPost(
      new NextRequest("http://localhost:3000/api/cart", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dishId: closedDish!.id, quantity: 1 }),
      }),
    );
    expect(closedAddRes.status).toBe(409);
    const closedAddJson = (await closedAddRes.json()) as { error: { code: string } };
    expect(closedAddJson.error.code).toBe("RESTAURANT_CLOSED");

    // 2. Add valid item from open restaurant R001, then simulate R001 closing before preview & place
    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const preview = await previewOrder({ userId: user.userId }, {}, { db });

    await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R001"));
    try {
      await expect(previewOrder({ userId: user.userId }, {}, { db })).rejects.toMatchObject({
        code: "RESTAURANT_CLOSED",
        status: 409,
      });

      await expect(
        placeOrder({ userId: user.userId }, { confirmationId: preview.confirmationId }, { db }),
      ).rejects.toMatchObject({
        code: "RESTAURANT_CLOSED",
        status: 409,
      });
    } finally {
      await db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, "R001"));
      await clearCart({ userId: user.userId }, { db });
    }
  });

  it("manages cart CRUD, atomic item replacement, invalid quantities, authoritative DB pricing, and concurrent edits", async () => {
    const user = await issueProfileToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    // 1. Reject invalid quantities (0, -2, float, >50) and client-supplied spoofed price fields
    for (const badPayload of [
      { dishId: "D0001", quantity: 0 },
      { dishId: "D0001", quantity: -2 },
      { dishId: "D0001", quantity: 1.5 },
      { dishId: "D0001", quantity: 51 },
      { dishId: "D0001", quantity: 1, price: 1 },
      { dishId: "D0001", quantity: 1, unitPrice: 1 },
    ]) {
      const badRes = await cartAddPost(
        new NextRequest("http://localhost:3000/api/cart", {
          method: "POST",
          headers: {
            authorization: `Bearer ${user.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(badPayload),
        }),
      );
      expect(badRes.status).toBe(400);
    }

    // 2. Reject allergen (D0010 Lemon Rice has peanut) and diet (D0002 Chettinad Chicken is nonveg)
    const allergenRes = await cartAddPost(
      new NextRequest("http://localhost:3000/api/cart", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dishId: "D0010", quantity: 1 }),
      }),
    );
    expect(allergenRes.status).toBe(422);
    expect(((await allergenRes.json()) as { error: { code: string } }).error.code).toBe(
      "ALLERGEN_VIOLATION",
    );

    const dietRes = await cartAddPost(
      new NextRequest("http://localhost:3000/api/cart", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dishId: "D0002", quantity: 1 }),
      }),
    );
    expect(dietRes.status).toBe(422);
    expect(((await dietRes.json()) as { error: { code: string } }).error.code).toBe(
      "DIET_VIOLATION",
    );

    // 3. Concurrent edits on the same dish serialize cleanly via PostgreSQL FOR UPDATE lock
    await Promise.all([
      addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 2 }, { db }),
      addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 3 }, { db }),
      addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 4 }, { db }),
    ]);

    const afterConcurrent = await getActiveCart({ userId: user.userId }, { db });
    expect(afterConcurrent.totalQuantity).toBe(9);
    // Authoritative price of D0001 is 343 INR (34300 paise) -> 9 * 343 = 3087 INR (308700 paise)
    expect(afterConcurrent.subtotalInr).toBe(3087);
    expect(afterConcurrent.totalPaise).toBe(308700);
    expect(afterConcurrent.exceedsUserBudget).toBe(true);
    expect(afterConcurrent.exceedsHighValueThreshold).toBe(true);

    // 4. Update quantity via PATCH /api/cart/items/D0001
    const patchRes = await cartItemPatch(
      new NextRequest("http://localhost:3000/api/cart/items/D0001", {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ quantity: 2 }),
      }),
      { params: Promise.resolve({ dishId: "D0001" }) },
    );
    expect(patchRes.status).toBe(200);
    const patchedCart = ((await patchRes.json()) as { cart: { totalInr: number } }).cart;
    expect(patchedCart.totalInr).toBe(686);

    // 5. Failed replacement (allergen dish D0010) rolls back atomically, preserving D0001 qty=2
    const failedSwapRes = await cartReplacePost(
      new NextRequest("http://localhost:3000/api/cart/replace", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ oldDishId: "D0001", newDishId: "D0010", quantity: 1 }),
      }),
    );
    expect(failedSwapRes.status).toBe(422);

    const checkAfterFailedSwap = await cartGet(
      new NextRequest("http://localhost:3000/api/cart", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    const intactItems = (
      (await checkAfterFailedSwap.json()) as {
        cart: { items: Array<{ dishId: string; quantity: number }> };
      }
    ).cart.items;
    expect(intactItems).toEqual([expect.objectContaining({ dishId: "D0001", quantity: 2 })]);

    // 6. Valid atomic replacement (D0001 -> D0005 Idli Sambar at 286 INR, qty 1)
    const validSwapRes = await cartReplacePost(
      new NextRequest("http://localhost:3000/api/cart/replace", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ oldDishId: "D0001", newDishId: "D0005", quantity: 1 }),
      }),
    );
    expect(validSwapRes.status).toBe(200);
    const swappedCart = (
      (await validSwapRes.json()) as {
        cart: { totalInr: number; items: Array<{ dishId: string; quantity: number }> };
      }
    ).cart;
    expect(swappedCart.totalInr).toBe(286);
    expect(swappedCart.items).toEqual([expect.objectContaining({ dishId: "D0005", quantity: 1 })]);

    // 7. Single-restaurant conflict without replaceCart=true -> 409 RESTAURANT_CONFLICT
    const r002Dishes = await db
      .select()
      .from(dishes)
      .where(and(eq(dishes.restaurantId, "R002"), eq(dishes.vegType, "veg")));
    const otherRestDish = r002Dishes.find((d) => !d.allergens.includes("peanut"));
    expect(otherRestDish).toBeDefined();
    const conflictRes = await cartAddPost(
      new NextRequest("http://localhost:3000/api/cart", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dishId: otherRestDish!.id, quantity: 1 }),
      }),
    );
    expect(conflictRes.status).toBe(409);
    expect(((await conflictRes.json()) as { error: { code: string } }).error.code).toBe(
      "RESTAURANT_CONFLICT",
    );

    // 8. Remove single item resets cart restaurant to null; clearCart empties cart
    const delItemRes = await cartItemDelete(
      new NextRequest("http://localhost:3000/api/cart/items/D0005", {
        method: "DELETE",
        headers: { authorization: `Bearer ${user.token}` },
      }),
      { params: Promise.resolve({ dishId: "D0005" }) },
    );
    expect(delItemRes.status).toBe(200);
    expect(
      ((await delItemRes.json()) as { cart: { restaurant: unknown; items: unknown[] } }).cart,
    ).toMatchObject({ restaurant: null, items: [] });

    await addCartItem({ userId: user.userId }, { dishId: "D0005", quantity: 2 }, { db });
    const clearRes = await cartClearDelete(
      new NextRequest("http://localhost:3000/api/cart", {
        method: "DELETE",
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    expect(clearRes.status).toBe(200);
    expect(((await clearRes.json()) as { cart: { items: unknown[] } }).cart.items).toHaveLength(0);
  });

  it("enforces confirmation invariants, >INR 2000 re-confirmation, persistent order lifecycle, and cancellation stages", async () => {
    const user = await issueProfileToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // 1. Forged confirmation ID cannot bypass preview_order -> 409 INVALID_CONFIRMATION
    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const forgedPlaceRes = await orderPlacePost(
      new NextRequest("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ confirmationId: "forged-confirmation-id" }),
      }),
    );
    expect(forgedPlaceRes.status).toBe(409);
    expect(((await forgedPlaceRes.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_CONFIRMATION",
    );

    // 2. Cart mutation after preview invalidates confirmation
    const preview1Res = await orderPreviewPost(
      new NextRequest("http://localhost:3000/api/orders/preview", {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    expect(preview1Res.status).toBe(200);
    const preview1 = ((await preview1Res.json()) as { preview: { confirmationId: string } })
      .preview;

    await addCartItem({ userId: user.userId }, { dishId: "D0005", quantity: 1 }, { db });
    await expect(
      placeOrder({ userId: user.userId }, { confirmationId: preview1.confirmationId }, { db }),
    ).rejects.toMatchObject({ code: "INVALID_CONFIRMATION" });

    // 3. High-value (> INR 2000) order requires explicit confirmHighValue=true
    await clearCart({ userId: user.userId }, { db });
    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 7 }, { db }); // 7 * 343 = 2401 INR
    const highValPreview = await previewOrder({ userId: user.userId }, {}, { db });
    expect(highValPreview.totalInr).toBe(2401);
    expect(highValPreview.requiresHighValueConfirmation).toBe(true);

    await expect(
      placeOrder(
        { userId: user.userId },
        { confirmationId: highValPreview.confirmationId },
        { db },
      ),
    ).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      status: 409,
    });

    // Expired confirmation check
    await expect(
      placeOrder(
        { userId: user.userId },
        { confirmationId: highValPreview.confirmationId, confirmHighValue: true },
        { db, now: new Date(Date.now() + 600_000) },
      ),
    ).rejects.toMatchObject({
      code: "CONFIRMATION_EXPIRED",
      status: 409,
    });

    // 4. Place valid order at t0 and verify single-use confirmation consumption under concurrency
    const t0 = new Date("2026-12-22T12:00:00.000Z");
    const freshPreview = await previewOrder({ userId: user.userId }, {}, { db, now: t0 });

    const [attemptA, attemptB] = await Promise.allSettled([
      placeOrder(
        { userId: user.userId },
        { confirmationId: freshPreview.confirmationId, confirmHighValue: true },
        { db, now: t0 },
      ),
      placeOrder(
        { userId: user.userId },
        { confirmationId: freshPreview.confirmationId, confirmHighValue: true },
        { db, now: t0 },
      ),
    ]);

    const fulfilled = [attemptA, attemptB].filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof placeOrder>>> =>
        r.status === "fulfilled",
    );
    const rejected = [attemptA, attemptB].filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0]!.reason as { code: string }).code).toBe("CONFIRMATION_ALREADY_USED");

    const placedOrder = fulfilled[0]!.value;
    expect(placedOrder.status).toBe("PLACED");
    expect(placedOrder.totalInr).toBe(2401);
    expect(placedOrder.items).toEqual([
      expect.objectContaining({
        dishId: "D0001",
        quantity: 7,
        unitPriceInr: 343,
        lineTotalInr: 2401,
      }),
    ]);

    // Cart was cleared atomically upon order placement
    const emptyAfterOrder = await getActiveCart({ userId: user.userId }, { db });
    expect(emptyAfterOrder.items).toHaveLength(0);

    // 5. Verify timestamp-driven lifecycle progression & persisted status history
    const atAccepted = await getOrder({ userId: user.userId }, placedOrder.orderId, {
      db,
      now: new Date(t0.getTime() + 16_000),
    });
    expect(atAccepted.status).toBe("ACCEPTED");

    const atPreparing = await getOrder({ userId: user.userId }, placedOrder.orderId, {
      db,
      now: new Date(t0.getTime() + 50_000),
    });
    expect(atPreparing.status).toBe("PREPARING");

    // Cancellation from PREPARING must be rejected with 409 CANNOT_CANCEL_STAGE
    await expect(
      cancelOrder(
        { userId: user.userId },
        placedOrder.orderId,
        { reason: "Changed mind too late" },
        { db, now: new Date(t0.getTime() + 55_000) },
      ),
    ).rejects.toMatchObject({
      code: "CANNOT_CANCEL_STAGE",
      status: 409,
    });

    const atOutForDelivery = await getOrder({ userId: user.userId }, placedOrder.orderId, {
      db,
      now: new Date(t0.getTime() + 125_000),
    });
    expect(atOutForDelivery.status).toBe("OUT_FOR_DELIVERY");

    const atDelivered = await getOrder({ userId: user.userId }, placedOrder.orderId, {
      db,
      now: new Date(t0.getTime() + 250_000),
    });
    expect(atDelivered.status).toBe("DELIVERED");
    expect(atDelivered.remainingMinutes).toBe(0);
    expect(atDelivered.statusHistory.map((h) => h.toStatus)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);

    // 6. Place a second order and cancel it while in ACCEPTED stage (t0 + 20s)
    await addCartItem({ userId: user.userId }, { dishId: "D0005", quantity: 1 }, { db, now: t0 });
    const preview2 = await previewOrder({ userId: user.userId }, {}, { db, now: t0 });
    const order2 = await placeOrder(
      { userId: user.userId },
      { confirmationId: preview2.confirmationId },
      { db, now: t0 },
    );

    const cancelled = await cancelOrder(
      { userId: user.userId },
      order2.orderId,
      { reason: "Ordered wrong quantity" },
      { db, now: new Date(t0.getTime() + 20_000) },
    );
    expect(cancelled.order.status).toBe("CANCELLED");
    expect(cancelled.refundSummary.refundAmountInr).toBe(286);
    expect(cancelled.order.statusHistory.map((h) => h.toStatus)).toEqual([
      "PLACED",
      "ACCEPTED",
      "CANCELLED",
    ]);

    // Re-cancelling an already cancelled order must fail with 409 CANNOT_CANCEL_STAGE
    await expect(
      cancelOrder(
        { userId: user.userId },
        order2.orderId,
        {},
        { db, now: new Date(t0.getTime() + 25_000) },
      ),
    ).rejects.toMatchObject({
      code: "CANNOT_CANCEL_STAGE",
      status: 409,
    });

    // Order history endpoint lists both orders for this user
    const historyRes = await ordersListGet(
      new NextRequest("http://localhost:3000/api/orders", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    expect(historyRes.status).toBe(200);
    const historyJson = (await historyRes.json()) as {
      pagination: { total: number };
      orders: Array<{ orderId: string }>;
    };
    expect(historyJson.pagination.total).toBe(2);
  });

  it("enforces strict cross-user cart, confirmation, and order isolation", async () => {
    const alice = await issueProfileToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const mallory = await issueProfileToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    await addCartItem({ userId: alice.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const alicePreview = await previewOrder({ userId: alice.userId }, {}, { db });

    // Mallory cannot view Alice's cart via ?userId spoofing -> 403
    const spoofCartGet = await cartGet(
      new NextRequest(`http://localhost:3000/api/cart?userId=${alice.userId}`, {
        headers: { authorization: `Bearer ${mallory.token}` },
      }),
    );
    expect(spoofCartGet.status).toBe(403);

    // Mallory's own cart is empty
    const malloryCartRes = await cartGet(
      new NextRequest("http://localhost:3000/api/cart", {
        headers: { authorization: `Bearer ${mallory.token}` },
      }),
    );
    expect(
      ((await malloryCartRes.json()) as { cart: { items: unknown[] } }).cart.items,
    ).toHaveLength(0);

    // Mallory cannot place an order using Alice's confirmationId -> 409 INVALID_CONFIRMATION
    const hijackPlaceRes = await orderPlacePost(
      new NextRequest("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          authorization: `Bearer ${mallory.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ confirmationId: alicePreview.confirmationId }),
      }),
    );
    expect(hijackPlaceRes.status).toBe(409);

    // Alice places her order legitimately
    const aliceOrder = await placeOrder(
      { userId: alice.userId },
      { confirmationId: alicePreview.confirmationId },
      { db },
    );

    // Mallory cannot view or cancel Alice's order -> 404 NOT_FOUND
    const malloryGetOrderRes = await orderDetailGet(
      new NextRequest(`http://localhost:3000/api/orders/${aliceOrder.orderId}`, {
        headers: { authorization: `Bearer ${mallory.token}` },
      }),
      { params: Promise.resolve({ id: aliceOrder.orderId }) },
    );
    expect(malloryGetOrderRes.status).toBe(404);

    const malloryCancelOrderRes = await orderCancelPost(
      new NextRequest(`http://localhost:3000/api/orders/${aliceOrder.orderId}/cancel`, {
        method: "POST",
        headers: { authorization: `Bearer ${mallory.token}` },
      }),
      { params: Promise.resolve({ id: aliceOrder.orderId }) },
    );
    expect(malloryCancelOrderRes.status).toBe(404);

    // Alice's order remains active in PLACED / simulated stage
    const aliceOrderCheck = await getOrder({ userId: alice.userId }, aliceOrder.orderId, { db });
    expect(aliceOrderCheck.cancelledAt).toBeNull();
  });
});
