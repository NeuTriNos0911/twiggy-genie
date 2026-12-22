import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { enforceNoSpoofedUserId, stripOwnedUserIdKeys } from "@/lib/query-params";
import { addCartItem, clearCart, getActiveCart } from "@/services/cart";
import { CommerceError } from "@/services/errors";

function normalizeAddCartBody(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new CommerceError("VALIDATION_ERROR", 400, "Request JSON body must be an object.");
  }
  const stripped = stripOwnedUserIdKeys(raw as Record<string, unknown>);
  const normalized: Record<string, unknown> = { ...stripped };

  if ("dish_id" in normalized && !("dishId" in normalized)) {
    normalized.dishId = normalized.dish_id;
    delete normalized.dish_id;
  }
  if ("replace_cart" in normalized && !("replaceCart" in normalized)) {
    normalized.replaceCart = normalized.replace_cart;
    delete normalized.replace_cart;
  }
  if ("stated_allergens" in normalized && !("statedAllergens" in normalized)) {
    normalized.statedAllergens = normalized.stated_allergens;
    delete normalized.stated_allergens;
  }

  return normalized;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);
    const cart = await getActiveCart(auth);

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

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    const cart = await addCartItem(auth, normalizeAddCartBody(body));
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

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);
    const cart = await clearCart(auth);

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
