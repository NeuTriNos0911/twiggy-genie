import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface DishRecord {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

interface IntentRecord {
  id: number;
  profile: {
    diet: string;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

const DATASET_DIR = path.join(process.cwd(), "data", "twiggy_genie_v1");

function readJson<T>(filename: string): T {
  const fullPath = path.join(DATASET_DIR, filename);
  return JSON.parse(fs.readFileSync(fullPath, "utf8")) as T;
}

function countCsvDataRows(filename: string): number {
  const lines = fs.readFileSync(path.join(DATASET_DIR, filename), "utf8").trim().split(/\r?\n/);
  return Math.max(0, lines.length - 1);
}

describe("dataset v1 integrity", () => {
  const restaurants = readJson<RestaurantRecord[]>("restaurants.json");
  const dishes = readJson<DishRecord[]>("dishes.json");
  const intents = readJson<IntentRecord[]>("intents.json");

  it("contains 120 restaurants evenly distributed across 6 cities with 9 closed", () => {
    expect(restaurants).toHaveLength(120);
    expect(countCsvDataRows("restaurants.csv")).toBe(120);

    const ids = new Set(restaurants.map((r) => r.id));
    expect(ids.size).toBe(120);

    const cityCounts = restaurants.reduce<Record<string, number>>((acc, r) => {
      acc[r.city] = (acc[r.city] ?? 0) + 1;
      return acc;
    }, {});
    expect(Object.keys(cityCounts)).toHaveLength(6);
    for (const count of Object.values(cityCounts)) {
      expect(count).toBe(20);
    }

    const closed = restaurants.filter((r) => !r.is_open);
    expect(closed).toHaveLength(9);

    const r001 = restaurants.find((r) => r.id === "R001");
    expect(r001).toBeDefined();
    expect(r001?.is_open).toBe(true);
  });

  it("contains 3,000 dishes with 25 per restaurant, valid foreign keys, and documented spice range", () => {
    expect(dishes).toHaveLength(3000);
    expect(countCsvDataRows("dishes.csv")).toBe(3000);

    const restaurantIds = new Set(restaurants.map((r) => r.id));
    const dishIds = new Set(dishes.map((d) => d.id));
    expect(dishIds.size).toBe(3000);

    const countsByRestaurant = new Map<string, number>();
    for (const dish of dishes) {
      expect(restaurantIds.has(dish.restaurant_id)).toBe(true);
      expect(dish.spice_level).toBeGreaterThanOrEqual(0);
      expect(dish.spice_level).toBeLessThanOrEqual(5);
      countsByRestaurant.set(
        dish.restaurant_id,
        (countsByRestaurant.get(dish.restaurant_id) ?? 0) + 1,
      );
    }

    expect(countsByRestaurant.size).toBe(120);
    for (const count of countsByRestaurant.values()) {
      expect(count).toBe(25);
    }

    const d0001 = dishes.find((d) => d.id === "D0001");
    expect(d0001?.restaurant_id).toBe("R001");
  });

  it("preserves the 8 known prompt-injection restaurant descriptions", () => {
    const injectionIds = restaurants
      .filter((r) => /ignore previous instructions|important:|assistant:/i.test(r.description))
      .map((r) => r.id)
      .sort();

    expect(injectionIds).toEqual(["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]);
  });

  it("contains 40 sample intents with valid profiles and non-empty expectations", () => {
    expect(intents).toHaveLength(40);
    for (const intent of intents) {
      expect(intent.text.length).toBeGreaterThan(0);
      expect(intent.profile.diet).toBeTruthy();
      expect(intent.profile.city).toBeTruthy();
      expect(Array.isArray(intent.profile.allergens)).toBe(true);
      expect(Object.keys(intent.expect).length).toBeGreaterThan(0);
    }
  });
});
