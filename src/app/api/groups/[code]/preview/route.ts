import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import { previewGroupOrder } from "@/services/group-orders";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ code: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { code } = await context.params;
    const rawText = await request.text();
    const body = rawText.trim() ? JSON.parse(rawText) : {};
    const preview = await previewGroupOrder(auth, code, body);
    return NextResponse.json(
      { preview },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
