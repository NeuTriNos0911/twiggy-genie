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
import { getRestaurantMenu } from "@/services/commerce";

const ALLOWED_MENU_PARAMS = new Set([
  "query",
  "q",
  "vegType",
  "veg_type",
  "jainFriendly",
  "jain_friendly",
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
  "includeIncompatible",
  "include_incompatible",
  "includeMerchantDescription",
  "include_merchant_description",
  "statedAllergens",
  "stated_allergens",
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);

    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    assertAllowedQueryParams(searchParams, ALLOWED_MENU_PARAMS);

    const exactSpice = parseIntParam(
      getParamAlias(searchParams, "spiceLevel", "spice_level"),
      "spiceLevel",
    );

    const rawMenuInput = {
      restaurantId: id,
      query: getParamAlias(searchParams, "query", "q"),
      vegType: getParamAlias(searchParams, "vegType", "veg_type"),
      jainFriendly: parseBooleanParam(
        getParamAlias(searchParams, "jainFriendly", "jain_friendly"),
        "jainFriendly",
      ),
      maxPrice: parseNumberParam(getParamAlias(searchParams, "maxPrice", "max_price"), "maxPrice"),
      minSpiceLevel:
        parseIntParam(
          getParamAlias(searchParams, "minSpiceLevel", "min_spice_level"),
          "minSpiceLevel",
        ) ?? exactSpice,
      maxSpiceLevel:
        parseIntParam(
          getParamAlias(searchParams, "maxSpiceLevel", "max_spice_level"),
          "maxSpiceLevel",
        ) ?? exactSpice,
      maxEtaMinutes: parseIntParam(
        getParamAlias(searchParams, "maxEtaMinutes", "max_eta_minutes"),
        "maxEtaMinutes",
      ),
      includeIncompatible: parseBooleanParam(
        getParamAlias(searchParams, "includeIncompatible", "include_incompatible"),
        "includeIncompatible",
      ),
      includeMerchantDescription: parseBooleanParam(
        getParamAlias(searchParams, "includeMerchantDescription", "include_merchant_description"),
        "includeMerchantDescription",
      ),
      statedAllergens: parseCsvListParam(
        getParamAlias(searchParams, "statedAllergens", "stated_allergens"),
      ),
    };

    const cleanedInput = Object.fromEntries(
      Object.entries(rawMenuInput).filter(([, value]) => value !== undefined),
    );

    const menu = await getRestaurantMenu(auth, cleanedInput);
    return NextResponse.json(menu, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
