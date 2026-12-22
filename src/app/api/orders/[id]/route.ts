import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import { enforceNoSpoofedUserId } from "@/lib/query-params";
import { getOrder } from "@/services/orders";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);

    const { id } = await context.params;
    const order = await getOrder(auth, id);

    return NextResponse.json(
      { order },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
