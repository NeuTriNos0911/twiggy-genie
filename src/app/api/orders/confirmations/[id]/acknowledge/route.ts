import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { enforceNoSpoofedUserId, stripOwnedUserIdKeys } from "@/lib/query-params";
import { CommerceError } from "@/services/errors";
import { acknowledgeOrderConfirmation } from "@/services/orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new CommerceError("VALIDATION_ERROR", 400, "Request JSON body must be an object.");
    }

    const normalized = stripOwnedUserIdKeys(body as Record<string, unknown>);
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

    const { id } = await context.params;
    const preview = await acknowledgeOrderConfirmation(auth, id, normalized);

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
