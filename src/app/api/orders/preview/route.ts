import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import {
  enforceNoSpoofedUserId,
  readOptionalBoundedJsonBody,
  stripOwnedUserIdKeys,
} from "@/lib/query-params";
import { CommerceError } from "@/services/errors";
import { previewOrder } from "@/services/orders";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readOptionalBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    const remainingKeys = Object.keys(stripOwnedUserIdKeys(body));
    if (remainingKeys.length > 0) {
      throw new CommerceError(
        "VALIDATION_ERROR",
        400,
        `Unexpected fields in preview request: ${remainingKeys.join(", ")}.`,
      );
    }

    const preview = await previewOrder(auth);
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
