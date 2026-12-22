import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import {
  exchangeGoogleCodeAndVerifyIdToken,
  getGoogleOAuthConfig,
  GOOGLE_OAUTH_COOKIE_NAME,
  sanitizeNextPath,
  timingSafeStateEqual,
  verifyOAuthStatePayload,
} from "@/lib/google-oauth";
import { setSessionCookie } from "@/lib/http-auth";
import { signInOrCreateGoogleUser } from "@/services/auth";

function clearOAuthCookie(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set({
    name: GOOGLE_OAUTH_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const origin = request.nextUrl.origin;

  const oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError) {
    return clearOAuthCookie(
      NextResponse.redirect(`${origin}/login?error=google_oauth_cancelled`, 302),
    );
  }

  const code = request.nextUrl.searchParams.get("code");
  const returnedState = request.nextUrl.searchParams.get("state");
  const stateCookie = request.cookies.get(GOOGLE_OAUTH_COOKIE_NAME)?.value;

  const verifiedState = verifyOAuthStatePayload(stateCookie);
  if (
    !code ||
    !returnedState ||
    !verifiedState ||
    !timingSafeStateEqual(returnedState, verifiedState.state)
  ) {
    return clearOAuthCookie(
      NextResponse.redirect(`${origin}/login?error=google_oauth_state_mismatch`, 302),
    );
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    return clearOAuthCookie(
      NextResponse.redirect(`${origin}/login?error=google_sso_not_configured`, 302),
    );
  }

  try {
    const identity = await exchangeGoogleCodeAndVerifyIdToken({
      code,
      codeVerifier: verifiedState.codeVerifier,
      redirectUri: `${origin}/api/auth/google/callback`,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });

    const session = await signInOrCreateGoogleUser(identity);
    const nextPath = sanitizeNextPath(verifiedState.next);
    const response = clearOAuthCookie(NextResponse.redirect(`${origin}${nextPath}`, 302));
    setSessionCookie(response, session.token, session.expiresAt);
    return response;
  } catch {
    return clearOAuthCookie(
      NextResponse.redirect(`${origin}/login?error=google_oauth_failed`, 302),
    );
  }
}
