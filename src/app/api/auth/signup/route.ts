import { NextResponse } from "next/server";
import { readBoundedJsonBody, setSessionCookie, toAuthErrorResponse } from "@/lib/http-auth";
import { registerUser } from "@/services/auth";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await readBoundedJsonBody(request);
    const session = await registerUser(body);

    const response = NextResponse.json(session, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
    setSessionCookie(response, session.token, session.expiresAt);
    return response;
  } catch (error: unknown) {
    return toAuthErrorResponse(error);
  }
}
