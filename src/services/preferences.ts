import { and, desc, eq, ne } from "drizzle-orm";
import { getDb, type AppDatabase } from "@/db/index";
import { dishes, orderItems, orders, restaurants } from "@/db/schema";
import { paiseToRupees } from "@/lib/money";
import { getAuthenticatedProfile, type AuthenticatedContext } from "@/services/auth";
import { assessDishSafetyForUser, sanitizeUntrustedMerchantText } from "@/services/guardrails";

export interface FavoriteRestaurantPreference {
  restaurantId: string;
  name: string;
  city: string;
  cuisine: string;
  isOpen: boolean;
  orderCount: number;
  lastOrderedAt: string;
}

export interface FavoriteDishPreference {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  priceInr: number;
  lastPaidPriceInr: number;
  priceChanged: boolean;
  orderCount: number;
  totalQuantityOrdered: number;
  restaurantIsOpen: boolean;
  safeForUser: boolean;
  blockedReasons: string[];
}

export interface UserOrderPreferencesSummary {
  totalPastOrders: number;
  averageOrderTotalInr: number | null;
  favoriteCuisines: string[];
  favoriteRestaurants: FavoriteRestaurantPreference[];
  favoriteDishes: FavoriteDishPreference[];
  promptSummary: string | null;
}

/**
 * Aggregates authenticated past non-cancelled order preferences (G2: Preference Memory).
 * Never exposes another user's orders and always revalidates stored diet/allergen eligibility.
 */
export async function getUserOrderPreferences(
  auth: Pick<AuthenticatedContext, "userId">,
  options: { db?: AppDatabase; maxOrders?: number } = {},
): Promise<UserOrderPreferencesSummary> {
  const db = options.db ?? getDb();
  const limit = Math.min(Math.max(options.maxOrders ?? 25, 1), 100);

  const [profile, recentOrders] = await Promise.all([
    getAuthenticatedProfile(auth, { readDb: db }),
    db
      .select({
        orderId: orders.id,
        restaurantId: orders.restaurantId,
        restaurantName: restaurants.name,
        restaurantCity: restaurants.city,
        restaurantCuisine: restaurants.cuisine,
        restaurantIsOpen: restaurants.isOpen,
        totalPaise: orders.totalPaise,
        placedAt: orders.placedAt,
      })
      .from(orders)
      .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
      .where(and(eq(orders.userId, auth.userId), ne(orders.status, "CANCELLED")))
      .orderBy(desc(orders.placedAt))
      .limit(limit),
  ]);

  if (recentOrders.length === 0) {
    return {
      totalPastOrders: 0,
      averageOrderTotalInr: null,
      favoriteCuisines: [],
      favoriteRestaurants: [],
      favoriteDishes: [],
      promptSummary: null,
    };
  }

  let totalPaiseSum = 0;
  const cuisineCounts = new Map<string, number>();
  const restaurantMap = new Map<string, FavoriteRestaurantPreference>();

  for (const row of recentOrders) {
    totalPaiseSum += row.totalPaise;
    cuisineCounts.set(row.restaurantCuisine, (cuisineCounts.get(row.restaurantCuisine) ?? 0) + 1);

    const existingRest = restaurantMap.get(row.restaurantId);
    const placedIso = row.placedAt.toISOString();
    if (!existingRest) {
      restaurantMap.set(row.restaurantId, {
        restaurantId: row.restaurantId,
        name: sanitizeUntrustedMerchantText(row.restaurantName).slice(0, 100),
        city: row.restaurantCity,
        cuisine: row.restaurantCuisine,
        isOpen: row.restaurantIsOpen,
        orderCount: 1,
        lastOrderedAt: placedIso,
      });
    } else {
      existingRest.orderCount += 1;
      if (placedIso > existingRest.lastOrderedAt) {
        existingRest.lastOrderedAt = placedIso;
      }
    }
  }

  const orderedItemsRows = await db
    .select({
      orderId: orderItems.orderId,
      dishId: orderItems.dishId,
      dishName: dishes.name,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      allergens: dishes.allergens,
      pricePaise: dishes.pricePaise,
      lastUnitPricePaise: orderItems.unitPricePaise,
      placedAt: orders.placedAt,
      quantity: orderItems.quantity,
      restaurantId: restaurants.id,
      restaurantName: restaurants.name,
      cuisine: restaurants.cuisine,
      restaurantIsOpen: restaurants.isOpen,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(dishes, eq(orderItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(and(eq(orders.userId, auth.userId), ne(orders.status, "CANCELLED")))
    .orderBy(desc(orders.placedAt));

  const dishStats = new Map<
    string,
    {
      dishId: string;
      name: string;
      vegType: "veg" | "egg" | "nonveg";
      jainFriendly: boolean;
      allergens: string[];
      pricePaise: number;
      lastPaidPricePaise: number;
      lastPlacedAtIso: string;
      restaurantId: string;
      restaurantName: string;
      cuisine: string;
      restaurantIsOpen: boolean;
      orderIds: Set<string>;
      totalQuantity: number;
    }
  >();

  for (const item of orderedItemsRows) {
    const placedIso = item.placedAt.toISOString();
    const existing = dishStats.get(item.dishId);
    if (!existing) {
      dishStats.set(item.dishId, {
        dishId: item.dishId,
        name: sanitizeUntrustedMerchantText(item.dishName).slice(0, 100),
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
        pricePaise: item.pricePaise,
        lastPaidPricePaise: item.lastUnitPricePaise,
        lastPlacedAtIso: placedIso,
        restaurantId: item.restaurantId,
        restaurantName: sanitizeUntrustedMerchantText(item.restaurantName).slice(0, 100),
        cuisine: item.cuisine,
        restaurantIsOpen: item.restaurantIsOpen,
        orderIds: new Set([item.orderId]),
        totalQuantity: item.quantity,
      });
    } else {
      existing.orderIds.add(item.orderId);
      existing.totalQuantity += item.quantity;
      if (placedIso > existing.lastPlacedAtIso) {
        existing.lastPlacedAtIso = placedIso;
        existing.lastPaidPricePaise = item.lastUnitPricePaise;
      }
    }
  }

  const favoriteCuisines = [...cuisineCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cuisine]) => cuisine);

  const favoriteRestaurants = [...restaurantMap.values()]
    .sort((a, b) => b.orderCount - a.orderCount || b.lastOrderedAt.localeCompare(a.lastOrderedAt))
    .slice(0, 3);

  const favoriteDishes: FavoriteDishPreference[] = [...dishStats.values()]
    .map((entry) => {
      const safety = assessDishSafetyForUser(
        {
          diet: profile.diet,
          allergens: profile.allergens,
        },
        {
          id: entry.dishId,
          name: entry.name,
          vegType: entry.vegType,
          jainFriendly: entry.jainFriendly,
          allergens: entry.allergens,
        },
      );
      return {
        dishId: entry.dishId,
        name: entry.name,
        restaurantId: entry.restaurantId,
        restaurantName: entry.restaurantName,
        cuisine: entry.cuisine,
        priceInr: paiseToRupees(entry.pricePaise),
        lastPaidPriceInr: paiseToRupees(entry.lastPaidPricePaise),
        priceChanged: entry.lastPaidPricePaise !== entry.pricePaise,
        orderCount: entry.orderIds.size,
        totalQuantityOrdered: entry.totalQuantity,
        restaurantIsOpen: entry.restaurantIsOpen,
        safeForUser: safety.safeForUser,
        blockedReasons: safety.blockedReasons,
      };
    })
    .sort((a, b) => b.orderCount - a.orderCount || b.totalQuantityOrdered - a.totalQuantityOrdered)
    .slice(0, 5);

  const averageOrderTotalInr = Math.round(paiseToRupees(totalPaiseSum) / recentOrders.length);

  const eligibleDishes = favoriteDishes.filter((d) => d.safeForUser && d.restaurantIsOpen);
  const topRestsText = favoriteRestaurants
    .filter((r) => r.isOpen)
    .map((r) => `${r.name} (${r.restaurantId}, ${r.cuisine}, ${r.orderCount}x)`)
    .join("; ");
  const topDishesText = eligibleDishes
    .slice(0, 3)
    .map((d) => {
      const priceNote = d.priceChanged
        ? `₹${d.priceInr}, price updated from ₹${d.lastPaidPriceInr}`
        : `₹${d.priceInr}`;
      return `${d.name} (${d.dishId} at ${d.restaurantName}, ${priceNote}, ${d.orderCount}x)`;
    })
    .join("; ");

  const promptSummary = [
    `Past orders: ${recentOrders.length} (avg ₹${averageOrderTotalInr})`,
    favoriteCuisines.length > 0 ? `Top cuisines: ${favoriteCuisines.join(", ")}` : null,
    topRestsText ? `Frequent restaurants: ${topRestsText}` : null,
    topDishesText ? `Eligible 'your usual' dishes: ${topDishesText}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  return {
    totalPastOrders: recentOrders.length,
    averageOrderTotalInr,
    favoriteCuisines,
    favoriteRestaurants,
    favoriteDishes,
    promptSummary,
  };
}
