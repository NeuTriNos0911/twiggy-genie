import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { listUserConversationSessions } from "@/agent/state";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const sessions = await listUserConversationSessions({ userId: auth.userId });
    return NextResponse.json(
      { sessions },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
