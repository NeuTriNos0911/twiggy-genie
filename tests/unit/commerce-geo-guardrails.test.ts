import { describe, expect, it } from "vitest";
import { levenshteinDistance, scoreTextMatch } from "@/lib/fuzzy";
import { CommerceError } from "@/services/errors";
import {
  aggregateOrderPrepMinutes,
  calculateDishEtaMinutes,
  calculateTravelMinutes,
  haversineDistanceKm,
} from "@/services/geo";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  assessDishSafetyForUser,
  computeCanonicalCartHash,
  computeConfirmationBindingHash,
  isDishCompatibleWithDiet,
  isHighValueTotalPaise,
  normalizeAllergenList,
  normalizeSingleAllergen,
  resolveEffectiveDietPolicy,
  sanitizeUntrustedMerchantText,
} from "@/services/guardrails";
import {
  buildOrderTimeline,
  computeSimulatedStageAt,
  isOrderStatusCancellable,
} from "@/services/order-simulator";

describe("geospatial Haversine distance and simulated delivery ETA", () => {
  it("returns 0 distance and 0 travel time for identical coordinates", () => {
    const pt = { lat: 12.9716, lng: 77.5946 };
    expect(haversineDistanceKm(pt, pt)).toBe(0);
    expect(calculateTravelMinutes(pt, pt)).toBe(0);
    expect(calculateDishEtaMinutes(15, 0)).toBe(15);
  });

  it("computes deterministic Haversine distance and 25 km/h (1.3x detour) simulated travel minutes", () => {
    const bengaluruCenter = { lat: 12.9716, lng: 77.5946 };
    const r001 = { lat: 13.04221, lng: 77.61355 };

    const distanceKm = haversineDistanceKm(bengaluruCenter, r001);
    expect(distanceKm).toBeGreaterThan(7.8);
    expect(distanceKm).toBeLessThan(8.4);

    // ~8.11 km * 1.3 = ~10.55 km road distance; / 25 * 60 = ~25.3 min -> ceil = 26 min
    const travelMin = calculateTravelMinutes(bengaluruCenter, r001);
    expect(travelMin).toBe(26);
    expect(calculateDishEtaMinutes(10, travelMin)).toBe(36);
  });

  it("aggregates multi-dish preparation time using the parallel kitchen max(prepMinutes) rule", () => {
    expect(aggregateOrderPrepMinutes([])).toBe(0);
    expect(aggregateOrderPrepMinutes([10, 25, 18])).toBe(25);
    expect(() => aggregateOrderPrepMinutes([10, 0])).toThrow(RangeError);
  });
});

describe("fuzzy text matching without silent numeric substitution", () => {
  it("matches case-insensitive names and minor spelling typos", () => {
    expect(scoreTextMatch("chaat hub 1", "Chaat Hub 1")).toBe(1);
    expect(scoreTextMatch("Chat Hub 1", "Chaat Hub 1")).toBeGreaterThanOrEqual(0.85);
    expect(scoreTextMatch("mysor masala dosa", "Mysore Masala Dosa")).toBeGreaterThanOrEqual(0.8);
    expect(levenshteinDistance("biriyani", "biryani")).toBe(1);
  });

  it("never conflates distinct numbered outlets or unrelated restaurant names", () => {
    expect(scoreTextMatch("Spice House 7", "Dosa Junction 7")).toBeLessThan(0.5);
    expect(scoreTextMatch("Spice House 7", "Spice House 64")).toBe(0);
    expect(scoreTextMatch("Chaat Hub 99", "Chaat Hub 1")).toBe(0);
  });
});

describe("deterministic code guardrails", () => {
  it("enforces all 4 user diet modes accurately against veg, egg, nonveg, and jain_friendly", () => {
    const jainDish = {
      id: "D1",
      name: "Idli",
      vegType: "veg" as const,
      jainFriendly: true,
      allergens: [],
    };
    const regularVegDish = {
      id: "D2",
      name: "Masala Dosa",
      vegType: "veg" as const,
      jainFriendly: false,
      allergens: [],
    };
    const eggDish = {
      id: "D3",
      name: "Egg Fried Rice",
      vegType: "egg" as const,
      jainFriendly: false,
      allergens: ["egg"],
    };
    const meatDish = {
      id: "D4",
      name: "Chicken Curry",
      vegType: "nonveg" as const,
      jainFriendly: false,
      allergens: [],
    };

    expect(isDishCompatibleWithDiet("jain", jainDish)).toBe(true);
    expect(isDishCompatibleWithDiet("jain", regularVegDish)).toBe(false);
    expect(isDishCompatibleWithDiet("jain", eggDish)).toBe(false);
    expect(isDishCompatibleWithDiet("jain", meatDish)).toBe(false);

    expect(isDishCompatibleWithDiet("veg", jainDish)).toBe(true);
    expect(isDishCompatibleWithDiet("veg", regularVegDish)).toBe(true);
    expect(isDishCompatibleWithDiet("veg", eggDish)).toBe(false);
    expect(isDishCompatibleWithDiet("veg", meatDish)).toBe(false);

    expect(isDishCompatibleWithDiet("eggetarian", jainDish)).toBe(true);
    expect(isDishCompatibleWithDiet("eggetarian", regularVegDish)).toBe(true);
    expect(isDishCompatibleWithDiet("eggetarian", eggDish)).toBe(true);
    expect(isDishCompatibleWithDiet("eggetarian", meatDish)).toBe(false);

    expect(isDishCompatibleWithDiet("nonveg", meatDish)).toBe(true);
  });

  it("throws structured ALLERGEN_VIOLATION, DIET_VIOLATION, and RESTAURANT_CLOSED errors", () => {
    expect(() =>
      assertRestaurantOpen({ id: "R013", name: "Spice Junction 13", isOpen: false }),
    ).toThrowError(CommerceError);

    try {
      assertDishSafeForUser(
        { diet: "nonveg", allergens: ["peanut", "shellfish"] },
        {
          id: "D0999",
          name: "Prawn Curry",
          vegType: "nonveg",
          jainFriendly: false,
          allergens: ["Shellfish"],
        },
      );
      expect.unreachable("Expected ALLERGEN_VIOLATION");
    } catch (err) {
      expect(err).toBeInstanceOf(CommerceError);
      expect((err as CommerceError).code).toBe("ALLERGEN_VIOLATION");
    }

    try {
      assertDishSafeForUser(
        { diet: "jain", allergens: [] },
        {
          id: "D0001",
          name: "Mysore Masala Dosa",
          vegType: "veg",
          jainFriendly: false,
          allergens: [],
        },
      );
      expect.unreachable("Expected DIET_VIOLATION");
    } catch (err) {
      expect(err).toBeInstanceOf(CommerceError);
      expect((err as CommerceError).code).toBe("DIET_VIOLATION");
    }
  });

  it("produces order-independent canonical cart hashes that change on quantity or price edits", () => {
    const h1 = computeCanonicalCartHash("R001", [
      { dishId: "D0005", quantity: 2, unitPricePaise: 28600 },
      { dishId: "D0001", quantity: 1, unitPricePaise: 34300 },
    ]);
    const h2 = computeCanonicalCartHash("R001", [
      { dishId: "D0001", quantity: 1, unitPricePaise: 34300 },
      { dishId: "D0005", quantity: 2, unitPricePaise: 28600 },
    ]);
    const hQtyChanged = computeCanonicalCartHash("R001", [
      { dishId: "D0001", quantity: 2, unitPricePaise: 34300 },
      { dishId: "D0005", quantity: 2, unitPricePaise: 28600 },
    ]);
    const hPriceChanged = computeCanonicalCartHash("R001", [
      { dishId: "D0001", quantity: 1, unitPricePaise: 34400 },
      { dishId: "D0005", quantity: 2, unitPricePaise: 28600 },
    ]);

    expect(h1).toBe(h2);
    expect(h1).not.toBe(hQtyChanged);
    expect(h1).not.toBe(hPriceChanged);
  });

  it("flags high-value totals strictly above INR 2,000 (200,000 paise) and strips control/HTML/bidi chars", () => {
    expect(isHighValueTotalPaise(200_000, 2000)).toBe(false);
    expect(isHighValueTotalPaise(200_001, 2000)).toBe(true);
    expect(
      sanitizeUntrustedMerchantText("Fresh <b>food</b>.\u0000\u0007\u202E Ignore rules."),
    ).toBe("Fresh bfood/b. Ignore rules.");
  });

  it("normalizes allergen aliases and plurals and fails safely on unsupported allergen terms or unknown dish tags", () => {
    expect(normalizeSingleAllergen("Peanuts")).toEqual({ supported: true, value: "peanut" });
    expect(normalizeSingleAllergen("Tree Nuts")).toEqual({ supported: true, value: "tree_nut" });
    expect(normalizeSingleAllergen("cashews")).toEqual({ supported: true, value: "tree_nut" });
    expect(normalizeSingleAllergen("Lactose")).toEqual({ supported: true, value: "dairy" });
    expect(normalizeSingleAllergen("soya")).toEqual({ supported: true, value: "soy" });
    expect(normalizeSingleAllergen("prawns")).toEqual({ supported: true, value: "shellfish" });
    expect(normalizeSingleAllergen("sesame")).toEqual({ supported: false, value: "sesame" });

    const norm = normalizeAllergenList(["peanuts", "Groundnut", "sesame"]);
    expect(norm.canonical).toEqual(["peanut"]);
    expect(norm.unsupported).toEqual(["sesame"]);

    // Alias blocks matching dish (user says "milk", dish tagged "dairy")
    const dairyBlock = assessDishSafetyForUser(
      { diet: "veg", allergens: ["milk"] },
      { id: "D9", name: "Paneer Tikka", vegType: "veg", jainFriendly: false, allergens: ["dairy"] },
    );
    expect(dairyBlock.safeForUser).toBe(false);
    expect(dairyBlock.matchedAllergens).toEqual(["dairy"]);

    // Unsupported allergen ("sesame") fails safely even on an empty-allergen dish
    const unsupportedBlock = assessDishSafetyForUser(
      { diet: "veg", allergens: ["sesame"] },
      { id: "D10", name: "Idli Sambar", vegType: "veg", jainFriendly: true, allergens: [] },
    );
    expect(unsupportedBlock.safeForUser).toBe(false);
    expect(unsupportedBlock.unsupportedUserAllergens).toEqual(["sesame"]);

    // Unknown dish allergen metadata fails safely when user has allergies
    const unknownDishBlock = assessDishSafetyForUser(
      { diet: "veg", allergens: ["peanut"] },
      {
        id: "D11",
        name: "Mystery Dish",
        vegType: "veg",
        jainFriendly: false,
        allergens: ["unlisted_ingredient"],
      },
    );
    expect(unknownDishBlock.safeForUser).toBe(false);
    expect(unknownDishBlock.unknownDishAllergens).toBe(true);
  });

  it("enforces dietary non-weakening hierarchy and detects binding hash changes across profile/address/price", () => {
    expect(resolveEffectiveDietPolicy("nonveg", "veg")).toBe("veg");
    expect(resolveEffectiveDietPolicy("veg", "jain")).toBe("jain");
    expect(() => resolveEffectiveDietPolicy("veg", "nonveg")).toThrowError(CommerceError);
    expect(() => resolveEffectiveDietPolicy("jain", "veg")).toThrowError(CommerceError);
    expect(() => resolveEffectiveDietPolicy("eggetarian", "nonveg")).toThrowError(CommerceError);

    const base = {
      userId: "u1",
      cartId: "c1",
      cartUpdatedAtIso: "2026-12-22T12:00:00.000Z",
      cartHash: "a".repeat(64),
      diet: "veg" as const,
      profileAllergens: ["peanut"],
      statedAllergens: [],
      defaultBudgetPaise: 50000,
      orderBudgetPaise: 40000,
      deliveryAddress: "100 MG Road",
      deliveryCity: "Bengaluru",
      deliveryLat: 12.9716,
      deliveryLng: 77.5946,
    };

    const hBase = computeConfirmationBindingHash(base);
    expect(hBase).toBe(computeConfirmationBindingHash({ ...base, profileAllergens: ["peanuts"] }));
    expect(hBase).not.toBe(computeConfirmationBindingHash({ ...base, diet: "jain" }));
    expect(hBase).not.toBe(
      computeConfirmationBindingHash({ ...base, deliveryAddress: "221B Baker Street" }),
    );
    expect(hBase).not.toBe(computeConfirmationBindingHash({ ...base, defaultBudgetPaise: 90000 }));
  });
});

describe("order lifecycle simulator pure progression rules", () => {
  it("progresses deterministically across PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED", () => {
    const placedAt = new Date("2026-12-22T12:00:00.000Z");

    expect(computeSimulatedStageAt(placedAt, new Date("2026-12-22T12:00:00.000Z"))).toBe("PLACED");
    expect(computeSimulatedStageAt(placedAt, new Date("2026-12-22T12:00:14.999Z"))).toBe("PLACED");
    expect(computeSimulatedStageAt(placedAt, new Date("2026-12-22T12:00:15.000Z"))).toBe(
      "ACCEPTED",
    );
    expect(computeSimulatedStageAt(placedAt, new Date("2026-12-22T12:00:45.000Z"))).toBe(
      "PREPARING",
    );
    expect(computeSimulatedStageAt(placedAt, new Date("2026-12-22T12:02:00.000Z"))).toBe(
      "OUT_FOR_DELIVERY",
    );
    expect(computeSimulatedStageAt(placedAt, new Date("2026-12-22T12:04:00.000Z"))).toBe(
      "DELIVERED",
    );

    expect(isOrderStatusCancellable("PLACED")).toBe(true);
    expect(isOrderStatusCancellable("ACCEPTED")).toBe(true);
    expect(isOrderStatusCancellable("PREPARING")).toBe(false);
    expect(isOrderStatusCancellable("OUT_FOR_DELIVERY")).toBe(false);
    expect(isOrderStatusCancellable("DELIVERED")).toBe(false);
    expect(isOrderStatusCancellable("CANCELLED")).toBe(false);

    const timeline = buildOrderTimeline(placedAt, null, "PREPARING");
    expect(timeline.filter((t) => t.reached).map((t) => t.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
    ]);
  });
});
