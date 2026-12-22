import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import {
  enforceNoSpoofedUserId,
  readOptionalBoundedJsonBody,
  stripOwnedUserIdKeys,
} from "@/lib/query-params";
import { cancelOrder } from "@/services/orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const body = await readOptionalBoundedJsonBody(request);
    enforceNoSpoofedUserId(request, auth.userId, body);

    const { id } = await context.params;
    const result = await cancelOrder(auth, id, stripOwnedUserIdKeys(body));

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
