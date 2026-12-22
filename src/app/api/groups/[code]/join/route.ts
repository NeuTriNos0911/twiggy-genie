import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import { joinGroupOrder } from "@/services/group-orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const group = await joinGroupOrder(auth, code);
    return NextResponse.json({ group }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
