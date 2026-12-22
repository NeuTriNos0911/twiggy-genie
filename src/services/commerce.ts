import { and, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { getHttpDb, type AppDatabase } from "@/db/index";
import {
  DIET_VALUES,
  DISH_VEG_VALUES,
  dishes,
  restaurants,
  type DietType,
  type DishVegType,
} from "@/db/schema";
import { getCityMetadata, normalizeCity, type SupportedCity } from "@/lib/cities";
import {
  CONFIDENT_MARGIN,
  CONFIDENT_RESTAURANT_NAME_THRESHOLD,
  FUZZY_DISH_THRESHOLD,
  scoreTextMatch,
  WEAK_RESTAURANT_CANDIDATE_THRESHOLD,
} from "@/lib/fuzzy";
import { paiseToRupees, rupeesToPaise } from "@/lib/money";
import {
  getAuthenticatedProfile,
  type AuthenticatedContext,
  type UserProfileDto,
} from "@/services/auth";
import { CommerceError } from "@/services/errors";
import {
  calculateDishEtaMinutes,
  calculateTravelMinutes,
  haversineDistanceKm,
  roundDistanceKm,
  type Coordinates,
} from "@/services/geo";
import {
  assessDishSafetyForUser,
  CROSS_CONTAMINATION_DISCLAIMER,
  normalizeAllergenList,
  normalizeSingleAllergen,
  resolveEffectiveDietPolicy,
  sanitizeUntrustedMerchantText,
  UNTRUSTED_MERCHANT_DATA_TAG,
  type MerchantDataTrustTag,
} from "@/services/guardrails";

export const SEARCH_SORT_FIELDS = ["relevance", "rating", "eta", "price", "distance"] as const;
export type SearchSortField = (typeof SEARCH_SORT_FIELDS)[number];

export const SORT_ORDERS = ["asc", "desc"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

const cityFilterSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform((raw, ctx): SupportedCity => {
    const normalized = normalizeCity(raw);
    if (!normalized) {
      ctx.addIssue({
        code: "custom",
        message: `Unsupported city "${raw}". Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`,
      });
      return z.NEVER;
    }
    return normalized;
  });

const allergenFilterSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .max(64)
      .transform((s) => normalizeSingleAllergen(s).value),
  )
  .max(25)
  .transform((arr) => Array.from(new Set(arr)));

export const searchRestaurantsInputSchema = z
  .object({
    query: z.string().trim().min(1).max(200).optional(),
    restaurantName: z.string().trim().min(1).max(200).optional(),
    dishName: z.string().trim().min(1).max(200).optional(),
    city: cityFilterSchema.optional(),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    cuisine: z.string().trim().min(1).max(100).optional(),
    diet: z.enum(DIET_VALUES).optional(),
    vegType: z.enum(DISH_VEG_VALUES).optional(),
    jainFriendly: z.boolean().optional(),
    excludeAllergens: allergenFilterSchema.optional(),
    statedAllergens: allergenFilterSchema.optional(),
    minRating: z.number().finite().min(0).max(5).optional(),
    maxPrice: z.number().finite().positive().max(100_000).optional(),
    minSpiceLevel: z.number().int().min(0).max(5).optional(),
    maxSpiceLevel: z.number().int().min(0).max(5).optional(),
    maxEtaMinutes: z.number().int().positive().max(600).optional(),
    openOnly: z.boolean().default(true),
    respectProfile: z.boolean().default(true),
    includeMerchantDescription: z.boolean().default(false),
    sortBy: z.enum(SEARCH_SORT_FIELDS).optional(),
    sortOrder: z.enum(SORT_ORDERS).optional(),
    limit: z.number().int().min(1).max(50).default(10),
    offset: z.number().int().min(0).max(1000).default(0),
  })
  .strict()
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "Both lat and lng must be provided together when specifying delivery coordinates.",
    path: ["lat"],
  })
  .refine(
    (data) =>
      data.minSpiceLevel === undefined ||
      data.maxSpiceLevel === undefined ||
      data.minSpiceLevel <= data.maxSpiceLevel,
    {
      message: "minSpiceLevel cannot be greater than maxSpiceLevel.",
      path: ["minSpiceLevel"],
    },
  );

export const getMenuInputSchema = z
  .object({
    restaurantId: z.string().trim().min(1).max(32),
    query: z.string().trim().min(1).max(200).optional(),
    vegType: z.enum(DISH_VEG_VALUES).optional(),
    jainFriendly: z.boolean().optional(),
    statedAllergens: allergenFilterSchema.optional(),
    maxPrice: z.number().finite().positive().max(100_000).optional(),
    minSpiceLevel: z.number().int().min(0).max(5).optional(),
    maxSpiceLevel: z.number().int().min(0).max(5).optional(),
    maxEtaMinutes: z.number().int().positive().max(600).optional(),
    includeIncompatible: z.boolean().default(false),
    includeMerchantDescription: z.boolean().default(false),
  })
  .strict()
  .refine(
    (data) =>
      data.minSpiceLevel === undefined ||
      data.maxSpiceLevel === undefined ||
      data.minSpiceLevel <= data.maxSpiceLevel,
    {
      message: "minSpiceLevel cannot be greater than maxSpiceLevel.",
      path: ["minSpiceLevel"],
    },
  );

export type SearchRestaurantsInput = z.input<typeof searchRestaurantsInputSchema>;
export type GetMenuInput = z.input<typeof getMenuInputSchema>;

export interface DishSummaryDto {
  id: string;
  restaurantId: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  priceInr: number;
  pricePaise: number;
  prepMinutes: number;
  etaMinutes: number;
  rating: number;
  safeForUser: boolean;
  blockedReasons: string[];
}

export interface RestaurantSearchItemDto {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  merchantSummary: string;
  description: string | null;
  descriptionTrust: MerchantDataTrustTag;
  lat: number;
  lng: number;
  rating: number;
  priceBand: number;
  openHours: string;
  isOpen: boolean;
  distanceKm: number;
  travelMinutes: number;
  estimatedEtaMinutes: number;
  maxEtaMinutes: number;
  matchingDishCount: number;
  minMatchingPriceInr: number;
  matchingDishes: DishSummaryDto[];
}

export interface RestaurantNameCandidateDto {
  id: string;
  name: string;
  cuisine: string;
  isOpen: boolean;
  similarityScore: number;
}

export interface RestaurantNameResolutionDto {
  status: "exact" | "confident_fuzzy" | "ambiguous" | "uncertain_fuzzy" | "no_confident_match";
  requestedName: string;
  candidates: RestaurantNameCandidateDto[];
}

export interface SearchRestaurantsResultDto {
  city: SupportedCity;
  deliveryLocation: Coordinates & { source: "request" | "profile" | "city_center" };
  appliedConstraints: {
    diet: DietType;
    excludedAllergens: string[];
    unsupportedAllergensBlocked: string[];
    openOnly: boolean;
    crossContaminationDisclaimer: string;
  };
  nameResolution?: RestaurantNameResolutionDto;
  pagination: {
    total: number;
    limit: number;
    offset: number;
    hasMore: boolean;
  };
  results: RestaurantSearchItemDto[];
}

export interface RestaurantMenuResultDto {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    merchantSummary: string;
    description: string | null;
    descriptionTrust: MerchantDataTrustTag;
    lat: number;
    lng: number;
    rating: number;
    priceBand: number;
    openHours: string;
    isOpen: boolean;
    distanceKm: number;
    travelMinutes: number;
  };
  crossContaminationDisclaimer: string;
  dishes: DishSummaryDto[];
}

export interface CommerceServiceOptions {
  db?: AppDatabase;
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const prefix = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    throw new CommerceError(
      "VALIDATION_ERROR",
      400,
      `${prefix}${issue?.message ?? "Invalid commerce query parameters."}`,
    );
  }
  return parsed.data;
}

export function resolveDeliveryCoordinates(
  profile: UserProfileDto,
  targetCity: SupportedCity,
  overrideCoords?: Coordinates,
): Coordinates & { source: "request" | "profile" | "city_center" } {
  if (overrideCoords) {
    return { ...overrideCoords, source: "request" };
  }
  const normalizedProfileCity = normalizeCity(profile.city);
  if (profile.address && normalizedProfileCity === targetCity) {
    return {
      lat: profile.address.lat,
      lng: profile.address.lng,
      source: "profile",
    };
  }
  const cityMeta = getCityMetadata(targetCity);
  return {
    lat: cityMeta.lat,
    lng: cityMeta.lng,
    source: "city_center",
  };
}

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

function resolveNamedRestaurants(
  requestedName: string,
  cityRestaurants: readonly RestaurantRow[],
): {
  matchedIds: Set<string>;
  resolution: RestaurantNameResolutionDto;
} {
  const scored = cityRestaurants
    .map((r) => ({
      restaurant: r,
      score: Math.round(scoreTextMatch(requestedName, r.name) * 1000) / 1000,
    }))
    .filter((entry) => entry.score >= WEAK_RESTAURANT_CANDIDATE_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.restaurant.id.localeCompare(b.restaurant.id));

  const candidateDtos: RestaurantNameCandidateDto[] = scored.slice(0, 5).map((entry) => ({
    id: entry.restaurant.id,
    name: sanitizeUntrustedMerchantText(entry.restaurant.name),
    cuisine: sanitizeUntrustedMerchantText(entry.restaurant.cuisine),
    isOpen: entry.restaurant.isOpen,
    similarityScore: entry.score,
  }));

  const exactMatches = scored.filter((entry) => entry.score === 1);
  if (exactMatches.length === 1) {
    return {
      matchedIds: new Set([exactMatches[0]!.restaurant.id]),
      resolution: {
        status: "exact",
        requestedName,
        candidates: candidateDtos,
      },
    };
  }
  if (exactMatches.length > 1) {
    return {
      matchedIds: new Set(exactMatches.map((e) => e.restaurant.id)),
      resolution: {
        status: "ambiguous",
        requestedName,
        candidates: candidateDtos,
      },
    };
  }

  const strongSubstringMatches = scored.filter((entry) => entry.score >= 0.95);
  if (strongSubstringMatches.length === 1) {
    return {
      matchedIds: new Set([strongSubstringMatches[0]!.restaurant.id]),
      resolution: {
        status: "confident_fuzzy",
        requestedName,
        candidates: candidateDtos,
      },
    };
  }
  if (strongSubstringMatches.length > 1) {
    return {
      matchedIds: new Set(strongSubstringMatches.map((e) => e.restaurant.id)),
      resolution: {
        status: "ambiguous",
        requestedName,
        candidates: candidateDtos,
      },
    };
  }

  const top = scored[0];
  const runnerUp = scored[1];
  if (top && top.score >= CONFIDENT_RESTAURANT_NAME_THRESHOLD) {
    const margin = runnerUp ? top.score - runnerUp.score : 1;
    if (margin >= CONFIDENT_MARGIN) {
      return {
        matchedIds: new Set([top.restaurant.id]),
        resolution: {
          status: "confident_fuzzy",
          requestedName,
          candidates: candidateDtos,
        },
      };
    }
    return {
      matchedIds: new Set(),
      resolution: {
        status: "uncertain_fuzzy",
        requestedName,
        candidates: candidateDtos,
      },
    };
  }

  return {
    matchedIds: new Set(),
    resolution: {
      status: "no_confident_match",
      requestedName,
      candidates: candidateDtos,
    },
  };
}

function buildMerchantSummary(cuisine: string, city: string): string {
  return `${sanitizeUntrustedMerchantText(cuisine)} restaurant in ${sanitizeUntrustedMerchantText(city)}`;
}

export async function searchRestaurants(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown = {},
  options: CommerceServiceOptions = {},
): Promise<SearchRestaurantsResultDto> {
  const input = parseOrThrow(searchRestaurantsInputSchema, rawInput ?? {});
  const db = options.db ?? getHttpDb();
  const profile = await getAuthenticatedProfile(auth, { readDb: db });

  // Stored dietary restriction is an unbreakable floor: requests can only tighten, never weaken.
  const effectiveDiet = resolveEffectiveDietPolicy(profile.diet, input.diet);
  // Stored allergens are always enforced; explicit excludeAllergens/statedAllergens can only add restrictions.
  const explicitAllergens = [...(input.excludeAllergens ?? []), ...(input.statedAllergens ?? [])];
  const normalizedAllergens = normalizeAllergenList([...profile.allergens, ...explicitAllergens]);

  const profileCity = normalizeCity(profile.city) ?? "Bengaluru";
  const targetCity: SupportedCity = input.city ?? profileCity;
  const deliveryLocation = resolveDeliveryCoordinates(
    profile,
    targetCity,
    input.lat !== undefined && input.lng !== undefined
      ? { lat: input.lat, lng: input.lng }
      : undefined,
  );

  // Fail-safe: if any stored or stated allergen is unsupported/unverifiable by the catalog,
  // zero dishes can be certified safe.
  if (normalizedAllergens.unsupported.length > 0) {
    return {
      city: targetCity,
      deliveryLocation,
      appliedConstraints: {
        diet: effectiveDiet,
        excludedAllergens: normalizedAllergens.allNormalized,
        unsupportedAllergensBlocked: normalizedAllergens.unsupported,
        openOnly: input.openOnly,
        crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
      },
      pagination: {
        total: 0,
        limit: input.limit,
        offset: input.offset,
        hasMore: false,
      },
      results: [],
    };
  }

  const sqlConditions = [eq(restaurants.city, targetCity)];
  if (input.openOnly) {
    sqlConditions.push(eq(restaurants.isOpen, true));
  }
  if (input.minRating !== undefined) {
    sqlConditions.push(gte(restaurants.rating, input.minRating));
  }

  const candidateRestaurants = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      description: restaurants.description,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(and(...sqlConditions));

  let filteredRestaurants = candidateRestaurants;
  let nameResolution: RestaurantNameResolutionDto | undefined;

  if (input.restaurantName !== undefined) {
    const resolved = resolveNamedRestaurants(input.restaurantName, candidateRestaurants);
    nameResolution = resolved.resolution;
    filteredRestaurants = candidateRestaurants.filter((r) => resolved.matchedIds.has(r.id));
  }

  if (input.cuisine !== undefined) {
    filteredRestaurants = filteredRestaurants.filter(
      (r) => scoreTextMatch(input.cuisine!, r.cuisine) >= CONFIDENT_RESTAURANT_NAME_THRESHOLD,
    );
  }

  if (filteredRestaurants.length === 0) {
    return {
      city: targetCity,
      deliveryLocation,
      appliedConstraints: {
        diet: effectiveDiet,
        excludedAllergens: normalizedAllergens.allNormalized,
        unsupportedAllergensBlocked: normalizedAllergens.unsupported,
        openOnly: input.openOnly,
        crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
      },
      ...(nameResolution ? { nameResolution } : {}),
      pagination: {
        total: 0,
        limit: input.limit,
        offset: input.offset,
        hasMore: false,
      },
      results: [],
    };
  }

  const restaurantIds = filteredRestaurants.map((r) => r.id);
  const allDishes = await db
    .select({
      id: dishes.id,
      restaurantId: dishes.restaurantId,
      name: dishes.name,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      spiceLevel: dishes.spiceLevel,
      allergens: dishes.allergens,
      pricePaise: dishes.pricePaise,
      prepMinutes: dishes.prepMinutes,
      rating: dishes.rating,
    })
    .from(dishes)
    .where(inArray(dishes.restaurantId, restaurantIds));

  const dishesByRestaurant = new Map<string, typeof allDishes>();
  for (const dish of allDishes) {
    const bucket = dishesByRestaurant.get(dish.restaurantId);
    if (bucket) {
      bucket.push(dish);
    } else {
      dishesByRestaurant.set(dish.restaurantId, [dish]);
    }
  }

  const maxPricePaise = input.maxPrice !== undefined ? rupeesToPaise(input.maxPrice) : undefined;

  interface ScoredRestaurantEntry {
    dto: RestaurantSearchItemDto;
    relevanceScore: number;
    rawDistanceKm: number;
    minPricePaise: number;
  }

  const scoredResults: ScoredRestaurantEntry[] = [];

  for (const r of filteredRestaurants) {
    const rawDistanceKm = haversineDistanceKm(deliveryLocation, { lat: r.lat, lng: r.lng });
    const travelMinutes = calculateTravelMinutes(deliveryLocation, { lat: r.lat, lng: r.lng });
    const restDishes = dishesByRestaurant.get(r.id) ?? [];

    const restNameQueryScore = input.query ? scoreTextMatch(input.query, r.name) : 0;
    const cuisineQueryScore = input.query ? scoreTextMatch(input.query, r.cuisine) : 0;
    const restaurantMatchesFreeQuery =
      input.query !== undefined &&
      Math.max(restNameQueryScore, cuisineQueryScore) >= CONFIDENT_RESTAURANT_NAME_THRESHOLD;

    const eligibleDishesWithScore: Array<{ dto: DishSummaryDto; score: number }> = [];

    for (const d of restDishes) {
      // Deterministic safety assessment (stored diet floor + stored/stated allergens + fail-safe unknown check)
      const safety = assessDishSafetyForUser(
        {
          diet: effectiveDiet,
          allergens: profile.allergens,
          statedAllergens: explicitAllergens,
        },
        d,
      );
      if (!safety.safeForUser) {
        continue;
      }

      if (input.vegType !== undefined && d.vegType !== input.vegType) {
        continue;
      }
      if (input.jainFriendly !== undefined && d.jainFriendly !== input.jainFriendly) {
        continue;
      }
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) {
        continue;
      }
      if (input.minSpiceLevel !== undefined && d.spiceLevel < input.minSpiceLevel) {
        continue;
      }
      if (input.maxSpiceLevel !== undefined && d.spiceLevel > input.maxSpiceLevel) {
        continue;
      }
      const dishEta = calculateDishEtaMinutes(d.prepMinutes, travelMinutes);
      if (input.maxEtaMinutes !== undefined && dishEta > input.maxEtaMinutes) {
        continue;
      }

      const dishNameScore = input.dishName ? scoreTextMatch(input.dishName, d.name) : 1;
      if (input.dishName !== undefined && dishNameScore < FUZZY_DISH_THRESHOLD) {
        continue;
      }

      const freeQueryDishScore = input.query ? scoreTextMatch(input.query, d.name) : 0;
      if (
        input.query !== undefined &&
        !restaurantMatchesFreeQuery &&
        freeQueryDishScore < FUZZY_DISH_THRESHOLD
      ) {
        continue;
      }

      eligibleDishesWithScore.push({
        dto: {
          id: d.id,
          restaurantId: d.restaurantId,
          name: sanitizeUntrustedMerchantText(d.name),
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          priceInr: paiseToRupees(d.pricePaise),
          pricePaise: d.pricePaise,
          prepMinutes: d.prepMinutes,
          etaMinutes: dishEta,
          rating: d.rating,
          safeForUser: safety.safeForUser,
          blockedReasons: safety.blockedReasons,
        },
        score: Math.max(dishNameScore, freeQueryDishScore),
      });
    }

    if (eligibleDishesWithScore.length === 0) {
      continue;
    }

    eligibleDishesWithScore.sort(
      (a, b) =>
        b.score - a.score ||
        a.dto.pricePaise - b.dto.pricePaise ||
        b.dto.rating - a.dto.rating ||
        a.dto.id.localeCompare(b.dto.id),
    );

    const sortedDishDtos = eligibleDishesWithScore.map((e) => e.dto);
    const minEtaMinutes = Math.min(...sortedDishDtos.map((d) => d.etaMinutes));
    const maxRestaurantEta = Math.max(...sortedDishDtos.map((d) => d.etaMinutes));
    const minPricePaise = Math.min(...sortedDishDtos.map((d) => d.pricePaise));
    const bestDishScore = Math.max(...eligibleDishesWithScore.map((e) => e.score));
    const relevanceScore = Math.max(restNameQueryScore, cuisineQueryScore, bestDishScore);

    scoredResults.push({
      dto: {
        id: r.id,
        name: sanitizeUntrustedMerchantText(r.name),
        city: r.city,
        cuisine: sanitizeUntrustedMerchantText(r.cuisine),
        merchantSummary: buildMerchantSummary(r.cuisine, r.city),
        description: input.includeMerchantDescription
          ? sanitizeUntrustedMerchantText(r.description)
          : null,
        descriptionTrust: UNTRUSTED_MERCHANT_DATA_TAG,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        priceBand: r.priceBand,
        openHours: sanitizeUntrustedMerchantText(r.openHours),
        isOpen: r.isOpen,
        distanceKm: roundDistanceKm(rawDistanceKm),
        travelMinutes,
        estimatedEtaMinutes: minEtaMinutes,
        maxEtaMinutes: maxRestaurantEta,
        matchingDishCount: sortedDishDtos.length,
        minMatchingPriceInr: paiseToRupees(minPricePaise),
        matchingDishes: sortedDishDtos.slice(0, 5),
      },
      relevanceScore,
      rawDistanceKm,
      minPricePaise,
    });
  }

  const hasTextSearch = Boolean(input.query || input.restaurantName || input.dishName);
  const sortField: SearchSortField = input.sortBy ?? (hasTextSearch ? "relevance" : "rating");
  const defaultOrder: SortOrder =
    sortField === "eta" || sortField === "price" || sortField === "distance" ? "asc" : "desc";
  const sortOrder: SortOrder = input.sortOrder ?? defaultOrder;
  const direction = sortOrder === "asc" ? 1 : -1;

  scoredResults.sort((a, b) => {
    if (a.dto.isOpen !== b.dto.isOpen) {
      return a.dto.isOpen ? -1 : 1;
    }

    let primary = 0;
    switch (sortField) {
      case "relevance":
        primary = (a.relevanceScore - b.relevanceScore) * direction;
        if (primary === 0) {
          primary = b.dto.rating - a.dto.rating;
        }
        break;
      case "rating":
        primary = (a.dto.rating - b.dto.rating) * direction;
        break;
      case "eta":
        primary = (a.dto.estimatedEtaMinutes - b.dto.estimatedEtaMinutes) * direction;
        break;
      case "price":
        primary = (a.minPricePaise - b.minPricePaise) * direction;
        break;
      case "distance":
        primary = (a.rawDistanceKm - b.rawDistanceKm) * direction;
        break;
    }

    if (primary !== 0) {
      return primary;
    }
    if (a.dto.estimatedEtaMinutes !== b.dto.estimatedEtaMinutes) {
      return a.dto.estimatedEtaMinutes - b.dto.estimatedEtaMinutes;
    }
    return a.dto.id.localeCompare(b.dto.id);
  });

  const total = scoredResults.length;
  const paged = scoredResults
    .slice(input.offset, input.offset + input.limit)
    .map((entry) => entry.dto);

  return {
    city: targetCity,
    deliveryLocation,
    appliedConstraints: {
      diet: effectiveDiet,
      excludedAllergens: normalizedAllergens.allNormalized,
      unsupportedAllergensBlocked: normalizedAllergens.unsupported,
      openOnly: input.openOnly,
      crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
    },
    ...(nameResolution ? { nameResolution } : {}),
    pagination: {
      total,
      limit: input.limit,
      offset: input.offset,
      hasMore: input.offset + paged.length < total,
    },
    results: paged,
  };
}

export async function getRestaurantMenu(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: CommerceServiceOptions = {},
): Promise<RestaurantMenuResultDto> {
  const input = parseOrThrow(getMenuInputSchema, rawInput);
  const db = options.db ?? getHttpDb();
  const profile = await getAuthenticatedProfile(auth, { readDb: db });

  const [restaurantRow] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurantId))
    .limit(1);

  if (!restaurantRow) {
    throw new CommerceError("NOT_FOUND", 404, `Restaurant "${input.restaurantId}" was not found.`);
  }

  const restaurantCity = normalizeCity(restaurantRow.city) ?? "Bengaluru";
  const deliveryCoords = resolveDeliveryCoordinates(profile, restaurantCity);
  const rawDistanceKm = haversineDistanceKm(deliveryCoords, {
    lat: restaurantRow.lat,
    lng: restaurantRow.lng,
  });
  const travelMinutes = calculateTravelMinutes(deliveryCoords, {
    lat: restaurantRow.lat,
    lng: restaurantRow.lng,
  });

  const menuDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantRow.id));

  const maxPricePaise = input.maxPrice !== undefined ? rupeesToPaise(input.maxPrice) : undefined;

  const matchingDishes: Array<{ dto: DishSummaryDto; queryScore: number }> = [];

  for (const d of menuDishes) {
    const safety = assessDishSafetyForUser(
      {
        diet: profile.diet,
        allergens: profile.allergens,
        statedAllergens: input.statedAllergens,
      },
      d,
    );
    if (!input.includeIncompatible && !safety.safeForUser) {
      continue;
    }
    if (input.vegType !== undefined && d.vegType !== input.vegType) {
      continue;
    }
    if (input.jainFriendly !== undefined && d.jainFriendly !== input.jainFriendly) {
      continue;
    }
    if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) {
      continue;
    }
    if (input.minSpiceLevel !== undefined && d.spiceLevel < input.minSpiceLevel) {
      continue;
    }
    if (input.maxSpiceLevel !== undefined && d.spiceLevel > input.maxSpiceLevel) {
      continue;
    }
    const etaMinutes = calculateDishEtaMinutes(d.prepMinutes, travelMinutes);
    if (input.maxEtaMinutes !== undefined && etaMinutes > input.maxEtaMinutes) {
      continue;
    }
    const queryScore = input.query ? scoreTextMatch(input.query, d.name) : 1;
    if (input.query !== undefined && queryScore < FUZZY_DISH_THRESHOLD) {
      continue;
    }

    matchingDishes.push({
      dto: {
        id: d.id,
        restaurantId: d.restaurantId,
        name: sanitizeUntrustedMerchantText(d.name),
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        priceInr: paiseToRupees(d.pricePaise),
        pricePaise: d.pricePaise,
        prepMinutes: d.prepMinutes,
        etaMinutes,
        rating: d.rating,
        safeForUser: safety.safeForUser,
        blockedReasons: safety.blockedReasons,
      },
      queryScore,
    });
  }

  matchingDishes.sort((a, b) => {
    if (a.dto.safeForUser !== b.dto.safeForUser) {
      return a.dto.safeForUser ? -1 : 1;
    }
    if (a.queryScore !== b.queryScore) {
      return b.queryScore - a.queryScore;
    }
    return a.dto.id.localeCompare(b.dto.id);
  });

  return {
    restaurant: {
      id: restaurantRow.id,
      name: sanitizeUntrustedMerchantText(restaurantRow.name),
      city: restaurantRow.city,
      cuisine: sanitizeUntrustedMerchantText(restaurantRow.cuisine),
      merchantSummary: buildMerchantSummary(restaurantRow.cuisine, restaurantRow.city),
      description: input.includeMerchantDescription
        ? sanitizeUntrustedMerchantText(restaurantRow.description)
        : null,
      descriptionTrust: UNTRUSTED_MERCHANT_DATA_TAG,
      lat: restaurantRow.lat,
      lng: restaurantRow.lng,
      rating: restaurantRow.rating,
      priceBand: restaurantRow.priceBand,
      openHours: sanitizeUntrustedMerchantText(restaurantRow.openHours),
      isOpen: restaurantRow.isOpen,
      distanceKm: roundDistanceKm(rawDistanceKm),
      travelMinutes,
    },
    crossContaminationDisclaimer: CROSS_CONTAMINATION_DISCLAIMER,
    dishes: matchingDishes.map((m) => m.dto),
  };
}
