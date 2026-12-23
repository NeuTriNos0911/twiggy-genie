import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import { getGroupOrder, updateGroupOrderRestaurant } from "@/services/group-orders";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const group = await getGroupOrder(auth, code);
    return NextResponse.json({ group }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const body: unknown = await request.json().catch(() => ({}));
    const group = await updateGroupOrderRestaurant(auth, code, body);
    return NextResponse.json({ group }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
