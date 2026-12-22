import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { enforceNoSpoofedUserId, stripOwnedUserIdKeys } from "@/lib/query-params";
import { replaceCartItem } from "@/services/cart";
import { CommerceError } from "@/services/errors";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new CommerceError("VALIDATION_ERROR", 400, "Request JSON body must be an object.");
    }

    const stripped = stripOwnedUserIdKeys(body as Record<string, unknown>);
    const normalized: Record<string, unknown> = { ...stripped };
    if ("old_dish_id" in normalized && !("oldDishId" in normalized)) {
      normalized.oldDishId = normalized.old_dish_id;
      delete normalized.old_dish_id;
    }
    if ("new_dish_id" in normalized && !("newDishId" in normalized)) {
      normalized.newDishId = normalized.new_dish_id;
      delete normalized.new_dish_id;
    }
    if ("stated_allergens" in normalized && !("statedAllergens" in normalized)) {
      normalized.statedAllergens = normalized.stated_allergens;
      delete normalized.stated_allergens;
    }

    const cart = await replaceCartItem(auth, normalized);
    return NextResponse.json(
      { cart },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
