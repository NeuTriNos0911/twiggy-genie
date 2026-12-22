import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { acknowledgeGroupOrderConfirmation } from "@/services/group-orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const body = await readBoundedJsonBody(request);
    const result = await acknowledgeGroupOrderConfirmation(auth, code, body);
    return NextResponse.json(result, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
