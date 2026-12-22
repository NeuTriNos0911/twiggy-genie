import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import {
  assertAllowedQueryParams,
  enforceNoSpoofedUserId,
  getParamAlias,
  parseBooleanParam,
  parseCsvListParam,
  parseIntParam,
  parseNumberParam,
} from "@/lib/query-params";
import { searchRestaurants } from "@/services/commerce";

const ALLOWED_RESTAURANT_SEARCH_PARAMS = new Set([
  "query",
  "q",
  "restaurantName",
  "restaurant_name",
  "dishName",
  "dish_name",
  "city",
  "lat",
  "lng",
  "cuisine",
  "diet",
  "vegType",
  "veg_type",
  "jainFriendly",
  "jain_friendly",
  "excludeAllergens",
  "exclude_allergens",
  "statedAllergens",
  "stated_allergens",
  "minRating",
  "min_rating",
  "maxPrice",
  "max_price",
  "spiceLevel",
  "spice_level",
  "minSpiceLevel",
  "min_spice_level",
  "maxSpiceLevel",
  "max_spice_level",
  "maxEtaMinutes",
  "max_eta_minutes",
  "openOnly",
  "open_only",
  "respectProfile",
  "respect_profile",
  "includeMerchantDescription",
  "include_merchant_description",
  "sortBy",
  "sort_by",
  "sortOrder",
  "sort_order",
  "limit",
  "offset",
]);

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);

    const { searchParams } = new URL(request.url);
    assertAllowedQueryParams(searchParams, ALLOWED_RESTAURANT_SEARCH_PARAMS);

    const exactSpice = parseIntParam(
      getParamAlias(searchParams, "spiceLevel", "spice_level"),
      "spiceLevel",
    );
    const minSpiceLevel =
      parseIntParam(
        getParamAlias(searchParams, "minSpiceLevel", "min_spice_level"),
        "minSpiceLevel",
      ) ?? exactSpice;
    const maxSpiceLevel =
      parseIntParam(
        getParamAlias(searchParams, "maxSpiceLevel", "max_spice_level"),
        "maxSpiceLevel",
      ) ?? exactSpice;

    const searchInput = {
      query: getParamAlias(searchParams, "query", "q"),
      restaurantName: getParamAlias(searchParams, "restaurantName", "restaurant_name"),
      dishName: getParamAlias(searchParams, "dishName", "dish_name"),
      city: getParamAlias(searchParams, "city"),
      lat: parseNumberParam(getParamAlias(searchParams, "lat"), "lat"),
      lng: parseNumberParam(getParamAlias(searchParams, "lng"), "lng"),
      cuisine: getParamAlias(searchParams, "cuisine"),
      diet: getParamAlias(searchParams, "diet"),
      vegType: getParamAlias(searchParams, "vegType", "veg_type"),
      jainFriendly: parseBooleanParam(
        getParamAlias(searchParams, "jainFriendly", "jain_friendly"),
        "jainFriendly",
      ),
      excludeAllergens: parseCsvListParam(
        getParamAlias(searchParams, "excludeAllergens", "exclude_allergens"),
      ),
      statedAllergens: parseCsvListParam(
        getParamAlias(searchParams, "statedAllergens", "stated_allergens"),
      ),
      minRating: parseNumberParam(
        getParamAlias(searchParams, "minRating", "min_rating"),
        "minRating",
      ),
      maxPrice: parseNumberParam(getParamAlias(searchParams, "maxPrice", "max_price"), "maxPrice"),
      minSpiceLevel,
      maxSpiceLevel,
      maxEtaMinutes: parseIntParam(
        getParamAlias(searchParams, "maxEtaMinutes", "max_eta_minutes"),
        "maxEtaMinutes",
      ),
      openOnly: parseBooleanParam(getParamAlias(searchParams, "openOnly", "open_only"), "openOnly"),
      respectProfile: parseBooleanParam(
        getParamAlias(searchParams, "respectProfile", "respect_profile"),
        "respectProfile",
      ),
      includeMerchantDescription: parseBooleanParam(
        getParamAlias(searchParams, "includeMerchantDescription", "include_merchant_description"),
        "includeMerchantDescription",
      ),
      sortBy: getParamAlias(searchParams, "sortBy", "sort_by"),
      sortOrder: getParamAlias(searchParams, "sortOrder", "sort_order"),
      limit: parseIntParam(getParamAlias(searchParams, "limit"), "limit"),
      offset: parseIntParam(getParamAlias(searchParams, "offset"), "offset"),
    };

    const cleanedInput = Object.fromEntries(
      Object.entries(searchInput).filter(([, value]) => value !== undefined),
    );

    const result = await searchRestaurants(auth, cleanedInput);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
