import { NextResponse, type NextRequest } from "next/server";
import {
  clearSessionCookie,
  requireAuthenticatedRequest,
  toAuthErrorResponse,
} from "@/lib/http-auth";
import { logoutAccessToken } from "@/services/auth";

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    await logoutAccessToken(auth);

    const response = NextResponse.json(
      { status: "logged_out" },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
    clearSessionCookie(response);
    return response;
  } catch (error: unknown) {
    return toAuthErrorResponse(error);
  }
}
