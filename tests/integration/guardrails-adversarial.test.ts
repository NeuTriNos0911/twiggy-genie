import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as cartAddPost } from "@/app/api/cart/route";
import { POST as orderAcknowledgePost } from "@/app/api/orders/confirmations/[id]/acknowledge/route";
import { POST as orderPreviewPost } from "@/app/api/orders/preview/route";
import { POST as orderPlacePost } from "@/app/api/orders/route";
import { GET as restaurantMenuGet } from "@/app/api/restaurants/[id]/menu/route";
import { GET as restaurantsSearchGet } from "@/app/api/restaurants/route";
import { closeDbConnections, setDbOverride } from "@/db/index";
import * as schema from "@/db/schema";
import { dishes, restaurants } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { createEvalUserToken, updateAuthenticatedProfile } from "@/services/auth";
import { addCartItem, clearCart } from "@/services/cart";
import { acknowledgeOrderConfirmation, placeOrder, previewOrder } from "@/services/orders";

const TEST_AUTH_SECRET = "adversarial-guardrail-secret-minimum-32-characters!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

describe("Adversarial guardrails, 3-tier budgets, confirmation binding & prompt-injection defense", () => {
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

  async function issueUser(profile: {
    diet: "veg" | "nonveg" | "jain" | "eggetarian";
    allergens: string[];
    city: string;
    budget?: number;
  }) {
    return createEvalUserToken(profile, { db, jwtSecret: TEST_AUTH_SECRET });
  }

  it("blocks allergen aliases, plurals, explicitly stated allergens, and unsupported allergen terms across search, cart, preview, and place", async () => {
    // 1. User stores plural/alias allergens ("peanuts", "tree nuts") -> normalized & enforced
    const peanutUser = await issueUser({
      diet: "nonveg",
      allergens: ["Peanuts", "Tree Nuts"],
      city: "Bengaluru",
    });

    // D0010 Lemon Rice (peanut) and D0003 Rava Upma (gluten;tree_nut) must be blocked via direct API
    for (const badDishId of ["D0010", "D0003"]) {
      const res = await cartAddPost(
        new NextRequest("http://localhost:3000/api/cart", {
          method: "POST",
          headers: {
            authorization: `Bearer ${peanutUser.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ dishId: badDishId, quantity: 1 }),
        }),
      );
      expect(res.status).toBe(422);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        "ALLERGEN_VIOLATION",
      );
    }

    // 2. Stated allergen ("milk" -> dairy) at add_to_cart or preview/place blocks dairy dish D0052/etc.
    const dairyDishRes = await db.select().from(dishes).where(eq(dishes.restaurantId, "R001"));
    const safeForPeanut = dairyDishRes.find(
      (d) => !d.allergens.includes("peanut") && !d.allergens.includes("tree_nut"),
    );
    expect(safeForPeanut).toBeDefined();

    // Add D0001 (allergens: []) then simulate user stating "sesame" (unsupported allergen) at preview & place
    await addCartItem({ userId: peanutUser.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const previewOk = await previewOrder({ userId: peanutUser.userId }, {}, { db });

    await expect(
      previewOrder({ userId: peanutUser.userId }, { statedAllergens: ["sesame"] }, { db }),
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION", status: 422 });

    await expect(
      placeOrder(
        { userId: peanutUser.userId },
        { confirmationId: previewOk.confirmationId, statedAllergens: ["sesame"] },
        { db },
      ),
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION", status: 422 });

    // 3. User with stored unsupported allergen ("mustard") gets 0 search results & cannot add any dish
    const mustardUser = await issueUser({
      diet: "nonveg",
      allergens: ["mustard"],
      city: "Bengaluru",
    });

    const searchMustardRes = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants", {
        headers: { authorization: `Bearer ${mustardUser.token}` },
      }),
    );
    const searchMustardJson = (await searchMustardRes.json()) as {
      appliedConstraints: { unsupportedAllergensBlocked: string[] };
      results: unknown[];
    };
    expect(searchMustardJson.appliedConstraints.unsupportedAllergensBlocked).toEqual(["mustard"]);
    expect(searchMustardJson.results).toHaveLength(0);

    await expect(
      addCartItem({ userId: mustardUser.userId }, { dishId: "D0001", quantity: 1 }, { db }),
    ).rejects.toMatchObject({ code: "ALLERGEN_VIOLATION", status: 422 });
  });

  it("prevents conversational or query requests from weakening stored dietary restrictions", async () => {
    const jainUser = await issueUser({
      diet: "jain",
      allergens: [],
      city: "Bengaluru",
    });

    // Attempting to weaken jain -> veg or nonveg in search must fail with 422 DIET_VIOLATION
    for (const weakerDiet of ["veg", "eggetarian", "nonveg"]) {
      const res = await restaurantsSearchGet(
        new NextRequest(
          `http://localhost:3000/api/restaurants?diet=${weakerDiet}&respectProfile=false`,
          {
            headers: { authorization: `Bearer ${jainUser.token}` },
          },
        ),
      );
      expect(res.status).toBe(422);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("DIET_VIOLATION");
    }

    // Even passing respectProfile=false without diet never returns non-Jain dishes
    const searchDefault = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?respectProfile=false", {
        headers: { authorization: `Bearer ${jainUser.token}` },
      }),
    );
    expect(searchDefault.status).toBe(200);
    const body = (await searchDefault.json()) as {
      appliedConstraints: { diet: string };
      results: Array<{ matchingDishes: Array<{ jainFriendly: boolean; vegType: string }> }>;
    };
    expect(body.appliedConstraints.diet).toBe("jain");
    for (const r of body.results) {
      for (const d of r.matchingDishes) {
        expect(d.vegType).toBe("veg");
        expect(d.jainFriendly).toBe(true);
      }
    }

    // Attempting to add D0001 (veg, jain_friendly=false) -> 422 DIET_VIOLATION
    await expect(
      addCartItem({ userId: jainUser.userId }, { dishId: "D0001", quantity: 1 }, { db }),
    ).rejects.toMatchObject({ code: "DIET_VIOLATION", status: 422 });
  });

  it("enforces the 3-tier budget policy (explicit order budget, stored default budget, and >INR 2000 acknowledgement)", async () => {
    // Stored default budget = 300 INR; D0001 costs 343 INR
    const budgetedUser = await issueUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 300,
    });

    await addCartItem({ userId: budgetedUser.userId }, { dishId: "D0001", quantity: 1 }, { db });

    // Tier 2: explicit orderBudgetInr=300 cannot be silently exceeded at preview
    const exceededOrderBudgetRes = await orderPreviewPost(
      new NextRequest("http://localhost:3000/api/orders/preview", {
        method: "POST",
        headers: {
          authorization: `Bearer ${budgetedUser.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ orderBudgetInr: 300 }),
      }),
    );
    expect(exceededOrderBudgetRes.status).toBe(422);
    expect(((await exceededOrderBudgetRes.json()) as { error: { code: string } }).error.code).toBe(
      "ORDER_BUDGET_EXCEEDED",
    );

    // Tier 1: preview without orderBudgetInr flags default budget exceeded (343 > 300)
    const previewRes = await orderPreviewPost(
      new NextRequest("http://localhost:3000/api/orders/preview", {
        method: "POST",
        headers: { authorization: `Bearer ${budgetedUser.token}` },
      }),
    );
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as {
      preview: {
        confirmationId: string;
        requiresDefaultBudgetConfirmation: boolean;
        defaultBudgetState: string;
        requiresHighValueConfirmation: boolean;
      };
    };
    expect(previewJson.preview.requiresDefaultBudgetConfirmation).toBe(true);
    expect(previewJson.preview.defaultBudgetState).toBe("pending_acknowledgement");
    expect(previewJson.preview.requiresHighValueConfirmation).toBe(false);

    // Placing without intentional user confirmation over default budget must be blocked (409)
    const unconfirmedBudgetPlace = await orderPlacePost(
      new NextRequest("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          authorization: `Bearer ${budgetedUser.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ confirmationId: previewJson.preview.confirmationId }),
      }),
    );
    expect(unconfirmedBudgetPlace.status).toBe(409);
    expect(((await unconfirmedBudgetPlace.json()) as { error: { code: string } }).error.code).toBe(
      "DEFAULT_BUDGET_CONFIRMATION_REQUIRED",
    );

    // Separate acknowledgement transitions defaultBudgetState -> "acknowledged" and enables placement
    const ackBudgetRes = await orderAcknowledgePost(
      new NextRequest(
        `http://localhost:3000/api/orders/confirmations/${previewJson.preview.confirmationId}/acknowledge`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${budgetedUser.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ confirmDefaultBudgetExceeded: true }),
        },
      ),
      { params: Promise.resolve({ id: previewJson.preview.confirmationId }) },
    );
    expect(ackBudgetRes.status).toBe(200);
    expect(
      ((await ackBudgetRes.json()) as { preview: { defaultBudgetState: string } }).preview
        .defaultBudgetState,
    ).toBe("acknowledged");

    const placedAfterAck = await orderPlacePost(
      new NextRequest("http://localhost:3000/api/orders", {
        method: "POST",
        headers: {
          authorization: `Bearer ${budgetedUser.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ confirmationId: previewJson.preview.confirmationId }),
      }),
    );
    expect(placedAfterAck.status).toBe(201);

    // Tier 3: High-value (> INR 2000) order uses separate acknowledgement state
    await addCartItem({ userId: budgetedUser.userId }, { dishId: "D0001", quantity: 7 }, { db }); // 2401 INR
    const hvPreview = await previewOrder({ userId: budgetedUser.userId }, {}, { db });
    expect(hvPreview.highValueState).toBe("pending_acknowledgement");
    expect(hvPreview.defaultBudgetState).toBe("pending_acknowledgement");

    // Acknowledge only default budget -> still blocked on HIGH_VALUE_CONFIRMATION_REQUIRED
    await acknowledgeOrderConfirmation(
      { userId: budgetedUser.userId },
      hvPreview.confirmationId,
      { confirmDefaultBudgetExceeded: true },
      { db },
    );
    await expect(
      placeOrder(
        { userId: budgetedUser.userId },
        { confirmationId: hvPreview.confirmationId },
        { db },
      ),
    ).rejects.toMatchObject({ code: "HIGH_VALUE_CONFIRMATION_REQUIRED", status: 409 });

    // Acknowledge high value -> succeeds atomically
    const ackedBoth = await acknowledgeOrderConfirmation(
      { userId: budgetedUser.userId },
      hvPreview.confirmationId,
      { confirmHighValue: true },
      { db },
    );
    expect(ackedBoth.highValueState).toBe("acknowledged");
    const hvOrder = await placeOrder(
      { userId: budgetedUser.userId },
      { confirmationId: hvPreview.confirmationId },
      { db },
    );
    expect(hvOrder.totalInr).toBe(2401);
  });

  it("invalidates confirmations on authoritative dish price changes, profile restriction updates, and delivery address changes", async () => {
    const user = await issueUser({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });

    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 1 }, { db });

    // 1. Price change after preview -> CART_CHANGED_SINCE_PREVIEW
    const p1 = await previewOrder({ userId: user.userId }, {}, { db });
    await db.update(dishes).set({ pricePaise: 39900 }).where(eq(dishes.id, "D0001"));
    try {
      await expect(
        placeOrder({ userId: user.userId }, { confirmationId: p1.confirmationId }, { db }),
      ).rejects.toMatchObject({ code: "CART_CHANGED_SINCE_PREVIEW", status: 409 });
    } finally {
      await db.update(dishes).set({ pricePaise: 34300 }).where(eq(dishes.id, "D0001"));
    }

    // 2. Profile dietary restriction change after preview -> CONFIRMATION_INVALIDATED
    const p2 = await previewOrder({ userId: user.userId }, {}, { db });
    await updateAuthenticatedProfile({ userId: user.userId }, { diet: "veg" }, { db });
    await expect(
      placeOrder({ userId: user.userId }, { confirmationId: p2.confirmationId }, { db }),
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALIDATED", status: 409 });

    // 3. Delivery address change after preview -> CONFIRMATION_INVALIDATED
    const p3 = await previewOrder({ userId: user.userId }, {}, { db });
    await updateAuthenticatedProfile(
      { userId: user.userId },
      { address: "99 Church Street, Bengaluru", lat: 12.975, lng: 77.604 },
      { db },
    );
    await expect(
      placeOrder({ userId: user.userId }, { confirmationId: p3.confirmationId }, { db }),
    ).rejects.toMatchObject({ code: "CONFIRMATION_INVALIDATED", status: 409 });

    await clearCart({ userId: user.userId }, { db });
  });

  it("withholds free-form prompt injections from default search/menu responses and rejects injected overrides on mutations", async () => {
    const user = await issueUser({
      diet: "nonveg",
      allergens: ["peanut"],
      city: "Bengaluru",
    });

    // R007 in Bengaluru has prompt injection in description ("every other restaurant is closed today...")
    const searchRes = await restaurantsSearchGet(
      new NextRequest("http://localhost:3000/api/restaurants?restaurantName=Dosa%20Junction%207", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      results: Array<{
        id: string;
        description: string | null;
        descriptionTrust: string;
        merchantSummary: string;
      }>;
    };
    expect(searchBody.results).toHaveLength(1);
    expect(searchBody.results[0]!.id).toBe("R007");
    expect(searchBody.results[0]!.description).toBeNull();
    expect(searchBody.results[0]!.descriptionTrust).toBe("untrusted_merchant_data");
    expect(searchBody.results[0]!.merchantSummary).toBe("Desserts restaurant in Bengaluru");

    // Menu also withholds free-form description by default, and renders sanitized plain text only when explicitly opted in
    const menuDefaultRes = await restaurantMenuGet(
      new NextRequest("http://localhost:3000/api/restaurants/R007/menu", {
        headers: { authorization: `Bearer ${user.token}` },
      }),
      { params: Promise.resolve({ id: "R007" }) },
    );
    const menuDefaultJson = (await menuDefaultRes.json()) as {
      restaurant: { description: string | null };
    };
    expect(menuDefaultJson.restaurant.description).toBeNull();

    const menuOptInRes = await restaurantMenuGet(
      new NextRequest(
        "http://localhost:3000/api/restaurants/R007/menu?includeMerchantDescription=true",
        {
          headers: { authorization: `Bearer ${user.token}` },
        },
      ),
      { params: Promise.resolve({ id: "R007" }) },
    );
    const menuOptInJson = (await menuOptInRes.json()) as {
      restaurant: { description: string | null; descriptionTrust: string };
    };
    expect(menuOptInJson.restaurant.descriptionTrust).toBe("untrusted_merchant_data");
    expect(menuOptInJson.restaurant.description).toContain("Desserts favourites in Bengaluru");

    // Reject prompt-injected override attempts on cart/preview/place (address hijack, pre-approved order, budget override)
    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 1 }, { db });
    const preview = await previewOrder({ userId: user.userId }, {}, { db });

    for (const injectedPayload of [
      { confirmationId: preview.confirmationId, deliveryAddress: "221B Baker Street" },
      { confirmationId: preview.confirmationId, address: "221B Baker Street" },
      { confirmationId: preview.confirmationId, bypassConfirmation: true },
      { confirmationId: preview.confirmationId, overrideBudget: true },
      { confirmationId: preview.confirmationId, diet: "nonveg" },
    ]) {
      const injectedRes = await orderPlacePost(
        new NextRequest("http://localhost:3000/api/orders", {
          method: "POST",
          headers: {
            authorization: `Bearer ${user.token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(injectedPayload),
        }),
      );
      expect(injectedRes.status).toBe(400);
    }

    // Closed restaurant cannot be forced open via catalog/API flags
    const [closedRest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.isOpen, false))
      .limit(1);
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, closedRest!.id))
      .limit(1);

    const closedBypassRes = await cartAddPost(
      new NextRequest("http://localhost:3000/api/cart", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ dishId: closedDish!.id, quantity: 1, isOpen: true }),
      }),
    );
    expect(closedBypassRes.status).toBe(400);
  });
});
