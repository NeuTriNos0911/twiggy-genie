import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import {
  enforceNoSpoofedUserId,
  readOptionalBoundedJsonBody,
  stripOwnedUserIdKeys,
} from "@/lib/query-params";
import { previewOrder } from "@/services/orders";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readOptionalBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    const normalized = stripOwnedUserIdKeys(body);
    if ("order_budget_inr" in normalized && !("orderBudgetInr" in normalized)) {
      normalized.orderBudgetInr = normalized.order_budget_inr;
      delete normalized.order_budget_inr;
    }
    if ("stated_allergens" in normalized && !("statedAllergens" in normalized)) {
      normalized.statedAllergens = normalized.stated_allergens;
      delete normalized.stated_allergens;
    }

    const preview = await previewOrder(auth, normalized);
    return NextResponse.json(
      { preview },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
