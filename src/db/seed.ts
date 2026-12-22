import fs from "node:fs";
import path from "node:path";
import { Pool } from "@neondatabase/serverless";
import { loadEnvConfig } from "@next/env";
import { count, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { z } from "zod";
import type { AppDatabase } from "@/db/index";
import * as schema from "@/db/schema";
import { dishes, DISH_VEG_VALUES, restaurants } from "@/db/schema";
import { normalizeCity } from "@/lib/cities";
import { parseServerEnv, requireDirectDatabaseUrl } from "@/lib/env";
import { rupeesToPaise } from "@/lib/money";

export const CANONICAL_RESTAURANT_COUNT = 120;
export const CANONICAL_DISH_COUNT = 3000;
const DISH_BATCH_SIZE = 250;

function stripNullBytes(untrusted: string): string {
  return untrusted.replace(/\0/g, "").trim();
}

export const rawRestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/, "Restaurant ID must match R001..R999 format"),
  name: z.string().min(1).max(200).transform(stripNullBytes),
  city: z
    .string()
    .min(1)
    .transform((val, ctx) => {
      const normalized = normalizeCity(val);
      if (!normalized) {
        ctx.addIssue({
          code: "custom",
          message: `Unsupported restaurant city: ${val}`,
        });
        return z.NEVER;
      }
      return normalized;
    }),
  cuisine: z.string().min(1).max(100).transform(stripNullBytes),
  description: z.string().min(1).max(2000).transform(stripNullBytes),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().min(1).max(64).transform(stripNullBytes),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

export const rawDishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/, "Dish ID must match D0001..D9999 format"),
  restaurant_id: z.string().regex(/^R\d{3}$/, "Dish restaurant_id must match R001..R999 format"),
  name: z.string().min(1).max(200).transform(stripNullBytes),
  veg_type: z.enum(DISH_VEG_VALUES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z
    .array(z.string().min(1).max(64))
    .transform((items) =>
      Array.from(new Set(items.map((item) => stripNullBytes(item).toLowerCase()))).filter(Boolean),
    ),
  price: z.number().int().nonnegative(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export type RawRestaurant = z.input<typeof rawRestaurantSchema>;
export type ValidatedRestaurant = z.output<typeof rawRestaurantSchema>;
export type RawDish = z.input<typeof rawDishSchema>;
export type ValidatedDish = z.output<typeof rawDishSchema>;

export interface ValidateDatasetOptions {
  enforceCanonicalCounts?: boolean;
}

export interface ValidatedDataset {
  restaurants: ValidatedRestaurant[];
  dishes: ValidatedDish[];
}

export class DatasetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatasetValidationError";
  }
}

export function validateDatasetPayload(
  rawRestaurants: unknown,
  rawDishes: unknown,
  options: ValidateDatasetOptions = {},
): ValidatedDataset {
  const enforceCanonicalCounts = options.enforceCanonicalCounts ?? true;

  const parsedRestaurants = z.array(rawRestaurantSchema).safeParse(rawRestaurants);
  if (!parsedRestaurants.success) {
    throw new DatasetValidationError(
      `Invalid restaurants payload: ${parsedRestaurants.error.issues[0]?.message ?? "schema failure"}`,
    );
  }

  const parsedDishes = z.array(rawDishSchema).safeParse(rawDishes);
  if (!parsedDishes.success) {
    throw new DatasetValidationError(
      `Invalid dishes payload: ${parsedDishes.error.issues[0]?.message ?? "schema failure"}`,
    );
  }

  const restaurantList = parsedRestaurants.data;
  const dishList = parsedDishes.data;

  if (enforceCanonicalCounts) {
    if (restaurantList.length !== CANONICAL_RESTAURANT_COUNT) {
      throw new DatasetValidationError(
        `Expected ${CANONICAL_RESTAURANT_COUNT} restaurants, received ${restaurantList.length}.`,
      );
    }
    if (dishList.length !== CANONICAL_DISH_COUNT) {
      throw new DatasetValidationError(
        `Expected ${CANONICAL_DISH_COUNT} dishes, received ${dishList.length}.`,
      );
    }
  }

  const restaurantIds = new Set<string>();
  for (const r of restaurantList) {
    if (restaurantIds.has(r.id)) {
      throw new DatasetValidationError(`Duplicate restaurant ID detected: ${r.id}`);
    }
    restaurantIds.add(r.id);
  }

  const dishIds = new Set<string>();
  for (const d of dishList) {
    if (dishIds.has(d.id)) {
      throw new DatasetValidationError(`Duplicate dish ID detected: ${d.id}`);
    }
    dishIds.add(d.id);

    if (!restaurantIds.has(d.restaurant_id)) {
      throw new DatasetValidationError(
        `Dish ${d.id} references unknown restaurant_id ${d.restaurant_id}.`,
      );
    }

    if (d.jain_friendly && d.veg_type !== "veg") {
      throw new DatasetValidationError(
        `Dish ${d.id} cannot be jain_friendly=true with veg_type=${d.veg_type}.`,
      );
    }
  }

  return {
    restaurants: restaurantList,
    dishes: dishList,
  };
}

export function loadDatasetFromDirectory(
  datasetDir: string = path.join(process.cwd(), "data", "twiggy_genie_v1"),
  options: ValidateDatasetOptions = {},
): ValidatedDataset {
  const restaurantsPath = path.join(datasetDir, "restaurants.json");
  const dishesPath = path.join(datasetDir, "dishes.json");

  const rawRestaurants: unknown = JSON.parse(fs.readFileSync(restaurantsPath, "utf8"));
  const rawDishes: unknown = JSON.parse(fs.readFileSync(dishesPath, "utf8"));

  return validateDatasetPayload(rawRestaurants, rawDishes, options);
}

export interface SeedResult {
  restaurantsUpserted: number;
  dishesUpserted: number;
  totalRestaurantsInDb: number;
  totalDishesInDb: number;
}

export async function seedDatabase(
  db: AppDatabase,
  dataset: ValidatedDataset = loadDatasetFromDirectory(),
): Promise<SeedResult> {
  const now = new Date();

  await db.transaction(async (tx) => {
    if (dataset.restaurants.length > 0) {
      await tx
        .insert(restaurants)
        .values(
          dataset.restaurants.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
            updatedAt: now,
          })),
        )
        .onConflictDoUpdate({
          target: restaurants.id,
          set: {
            name: sql`excluded.name`,
            city: sql`excluded.city`,
            cuisine: sql`excluded.cuisine`,
            description: sql`excluded.description`,
            lat: sql`excluded.lat`,
            lng: sql`excluded.lng`,
            rating: sql`excluded.rating`,
            openHours: sql`excluded.open_hours`,
            isOpen: sql`excluded.is_open`,
            priceBand: sql`excluded.price_band`,
            updatedAt: now,
          },
        });
    }

    for (let offset = 0; offset < dataset.dishes.length; offset += DISH_BATCH_SIZE) {
      const batch = dataset.dishes.slice(offset, offset + DISH_BATCH_SIZE);
      await tx
        .insert(dishes)
        .values(
          batch.map((d) => ({
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens,
            pricePaise: rupeesToPaise(d.price),
            prepMinutes: d.prep_minutes,
            rating: d.rating,
            updatedAt: now,
          })),
        )
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: sql`excluded.restaurant_id`,
            name: sql`excluded.name`,
            vegType: sql`excluded.veg_type`,
            jainFriendly: sql`excluded.jain_friendly`,
            spiceLevel: sql`excluded.spice_level`,
            allergens: sql`excluded.allergens`,
            pricePaise: sql`excluded.price_paise`,
            prepMinutes: sql`excluded.prep_minutes`,
            rating: sql`excluded.rating`,
            updatedAt: now,
          },
        });
    }
  });

  const [restaurantCountRow] = await db.select({ value: count() }).from(restaurants);
  const [dishCountRow] = await db.select({ value: count() }).from(dishes);

  return {
    restaurantsUpserted: dataset.restaurants.length,
    dishesUpserted: dataset.dishes.length,
    totalRestaurantsInDb: Number(restaurantCountRow?.value ?? 0),
    totalDishesInDb: Number(dishCountRow?.value ?? 0),
  };
}

async function main(): Promise<void> {
  loadEnvConfig(process.cwd());
  const url = requireDirectDatabaseUrl(
    parseServerEnv(process.env as Record<string, string | undefined>),
  );
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    const db = drizzle(pool, { schema });
    const dataset = loadDatasetFromDirectory();
    const summary = await seedDatabase(db, dataset);
    console.info(
      `[db:seed] Seeded ${summary.restaurantsUpserted} restaurants (DB total: ${summary.totalRestaurantsInDb}) and ${summary.dishesUpserted} dishes (DB total: ${summary.totalDishesInDb}).`,
    );
  } finally {
    await pool.end();
  }
}

const isEntryPoint =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]?.replace(/\\/g, "/").endsWith("src/db/seed.ts"));

if (isEntryPoint) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown seed error";
    console.error(`[db:seed] Failed: ${message}`);
    process.exit(1);
  });
}
