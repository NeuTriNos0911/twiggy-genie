import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { placeGroupOrder } from "@/services/group-orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const body = await readBoundedJsonBody(request);
    const order = await placeGroupOrder(auth, code, body);
    return NextResponse.json({ order }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
