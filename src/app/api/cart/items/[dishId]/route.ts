import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { enforceNoSpoofedUserId, stripOwnedUserIdKeys } from "@/lib/query-params";
import { removeCartItem, updateCartItemQuantity } from "@/services/cart";
import { CommerceError } from "@/services/errors";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ dishId: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new CommerceError("VALIDATION_ERROR", 400, "Request JSON body must be an object.");
    }

    const { dishId } = await context.params;
    const stripped = stripOwnedUserIdKeys(body as Record<string, unknown>);
    if ("stated_allergens" in stripped && !("statedAllergens" in stripped)) {
      stripped.statedAllergens = stripped.stated_allergens;
      delete stripped.stated_allergens;
    }
    const cart = await updateCartItemQuantity(auth, {
      ...stripped,
      dishId,
    });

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

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ dishId: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);

    const { dishId } = await context.params;
    const cart = await removeCartItem(auth, dishId);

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
