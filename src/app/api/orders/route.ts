import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import {
  assertAllowedQueryParams,
  enforceNoSpoofedUserId,
  getParamAlias,
  parseIntParam,
  stripOwnedUserIdKeys,
} from "@/lib/query-params";
import { CommerceError } from "@/services/errors";
import { listOrders, placeOrder } from "@/services/orders";

const ALLOWED_LIST_ORDERS_PARAMS = new Set(["limit", "offset"]);

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);

    const { searchParams } = new URL(request.url);
    assertAllowedQueryParams(searchParams, ALLOWED_LIST_ORDERS_PARAMS);

    const rawListInput = {
      limit: parseIntParam(getParamAlias(searchParams, "limit"), "limit"),
      offset: parseIntParam(getParamAlias(searchParams, "offset"), "offset"),
    };
    const cleanedInput = Object.fromEntries(
      Object.entries(rawListInput).filter(([, value]) => value !== undefined),
    );

    const result = await listOrders(auth, cleanedInput);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

/**
 * Places an order strictly through `placeOrder`, which requires a valid, unexpired,
 * unconsumed, cart-hash-verified `confirmationId` issued by `previewOrder`.
 * No unconfirmed checkout path exists.
 */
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
    if ("confirmation_id" in normalized && !("confirmationId" in normalized)) {
      normalized.confirmationId = normalized.confirmation_id;
      delete normalized.confirmation_id;
    }
    if ("confirm_high_value" in normalized && !("confirmHighValue" in normalized)) {
      normalized.confirmHighValue = normalized.confirm_high_value;
      delete normalized.confirm_high_value;
    }
    if (
      "confirm_default_budget_exceeded" in normalized &&
      !("confirmDefaultBudgetExceeded" in normalized)
    ) {
      normalized.confirmDefaultBudgetExceeded = normalized.confirm_default_budget_exceeded;
      delete normalized.confirm_default_budget_exceeded;
    }
    if ("order_budget_inr" in normalized && !("orderBudgetInr" in normalized)) {
      normalized.orderBudgetInr = normalized.order_budget_inr;
      delete normalized.order_budget_inr;
    }
    if ("stated_allergens" in normalized && !("statedAllergens" in normalized)) {
      normalized.statedAllergens = normalized.stated_allergens;
      delete normalized.stated_allergens;
    }

    const order = await placeOrder(auth, normalized);
    return NextResponse.json(
      { order },
      {
        status: 201,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
