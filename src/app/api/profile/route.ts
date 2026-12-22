import { NextResponse, type NextRequest } from "next/server";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  toAuthErrorResponse,
} from "@/lib/http-auth";
import {
  assertResourceOwnership,
  getAuthenticatedProfile,
  updateAuthenticatedProfile,
} from "@/services/auth";

function enforceNoQueryUserIdSpoofing(request: Request, authenticatedUserId: string): void {
  const url = new URL(request.url);
  const queryUserId = url.searchParams.get("userId") ?? url.searchParams.get("user_id");
  if (queryUserId !== null) {
    assertResourceOwnership({ userId: authenticatedUserId }, queryUserId);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoQueryUserIdSpoofing(request, auth.userId);
    const profile = await getAuthenticatedProfile(auth);

    return NextResponse.json(
      { user: profile },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toAuthErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoQueryUserIdSpoofing(request, auth.userId);
    const body = await readBoundedJsonBody(request);
    const updated = await updateAuthenticatedProfile(auth, body);

    return NextResponse.json(
      { user: updated },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error: unknown) {
    return toAuthErrorResponse(error);
  }
}
