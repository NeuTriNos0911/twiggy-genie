import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedRequest, toAuthErrorResponse } from "@/lib/http-auth";
import { assertResourceOwnership } from "@/services/auth";
import { getUserOrderPreferences } from "@/services/preferences";

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const url = new URL(request.url);
    const queryUserId = url.searchParams.get("userId") ?? url.searchParams.get("user_id");
    if (queryUserId !== null) {
      assertResourceOwnership({ userId: auth.userId }, queryUserId);
    }

    const preferences = await getUserOrderPreferences(auth);
    return NextResponse.json(
      { preferences },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toAuthErrorResponse(error);
  }
}
