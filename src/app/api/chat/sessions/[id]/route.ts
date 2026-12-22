import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getUserConversationSession } from "@/agent/state";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const { id } = await context.params;
    const session = await getUserConversationSession({ userId: auth.userId }, id);
    if (!session) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Conversation session not found." } },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { session },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
