import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import {
  buildGoogleAuthUrl,
  generateOAuthState,
  generatePkcePair,
  getGoogleOAuthConfig,
  GOOGLE_OAUTH_COOKIE_NAME,
  sanitizeNextPath,
  signOAuthStatePayload,
} from "@/lib/google-oauth";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const origin = request.nextUrl.origin;
  const config = getGoogleOAuthConfig();

  if (!config) {
    return NextResponse.redirect(`${origin}/login?error=google_sso_not_configured`, 302);
  }

  const nextPath = sanitizeNextPath(request.nextUrl.searchParams.get("next"));
  const state = generateOAuthState();
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const redirectUri = `${origin}/api/auth/google/callback`;

  const signedState = signOAuthStatePayload({
    state,
    codeVerifier,
    next: nextPath,
  });

  const authUrl = buildGoogleAuthUrl({
    clientId: config.clientId,
    redirectUri,
    state,
    codeChallenge,
  });

  const response = NextResponse.redirect(authUrl, 302);
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set({
    name: GOOGLE_OAUTH_COOKIE_NAME,
    value: signedState,
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  return response;
}
