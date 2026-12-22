import crypto from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { requireAuthSecret } from "@/lib/env";

export const GOOGLE_OAUTH_COOKIE_NAME = "twiggy_google_oauth";
const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export interface SignedOAuthStatePayload {
  state: string;
  codeVerifier: string;
  next: string;
  iat: number;
}

export interface VerifiedGoogleIdentity {
  googleSub: string;
  email: string;
  name?: string;
}

export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return null;
  }
  return { clientId, clientSecret };
}

export function isGoogleSsoConfigured(): boolean {
  return getGoogleOAuthConfig() !== null;
}

export function sanitizeNextPath(rawNext: string | null | undefined): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//") || rawNext.includes("\\")) {
    return "/chat";
  }
  return rawNext;
}

export function generateOAuthState(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

function hmacSign(encodedPayload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

export function signOAuthStatePayload(
  payload: Omit<SignedOAuthStatePayload, "iat">,
  secret?: string,
): string {
  const resolvedSecret = secret ?? requireAuthSecret();
  const body: SignedOAuthStatePayload = {
    state: payload.state,
    codeVerifier: payload.codeVerifier,
    next: sanitizeNextPath(payload.next),
    iat: Math.floor(Date.now() / 1000),
  };
  const encoded = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const signature = hmacSign(encoded, resolvedSecret);
  return `${encoded}.${signature}`;
}

export function verifyOAuthStatePayload(
  cookieValue: string | undefined | null,
  secret?: string,
): SignedOAuthStatePayload | null {
  if (!cookieValue) return null;
  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const resolvedSecret = secret ?? requireAuthSecret();
  const expectedSig = hmacSign(encoded, resolvedSecret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<SignedOAuthStatePayload>;
    if (
      typeof parsed.state !== "string" ||
      typeof parsed.codeVerifier !== "string" ||
      typeof parsed.next !== "string" ||
      typeof parsed.iat !== "number"
    ) {
      return null;
    }
    const ageSeconds = Math.floor(Date.now() / 1000) - parsed.iat;
    if (ageSeconds < -30 || ageSeconds > 600) {
      return null;
    }
    return {
      state: parsed.state,
      codeVerifier: parsed.codeVerifier,
      next: sanitizeNextPath(parsed.next),
      iat: parsed.iat,
    };
  } catch {
    return null;
  }
}

export function timingSafeStateEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

export async function exchangeGoogleCodeAndVerifyIdToken(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<VerifiedGoogleIdentity> {
  const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
      code_verifier: params.codeVerifier,
    }).toString(),
  });

  if (!tokenRes.ok) {
    throw new Error(`Google token exchange failed (${tokenRes.status}).`);
  }

  const tokenJson = (await tokenRes.json()) as { id_token?: unknown };
  if (typeof tokenJson.id_token !== "string" || !tokenJson.id_token) {
    throw new Error("Google token response did not include an id_token.");
  }

  const { payload } = await jwtVerify(tokenJson.id_token, GOOGLE_JWKS, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: params.clientId,
  });

  if (
    typeof payload.sub !== "string" ||
    !payload.sub ||
    typeof payload.email !== "string" ||
    !payload.email ||
    payload.email_verified !== true
  ) {
    throw new Error("Google ID token missing verified email or subject.");
  }

  return {
    googleSub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : undefined,
  };
}
