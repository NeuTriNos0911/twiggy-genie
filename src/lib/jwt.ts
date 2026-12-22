import crypto from "node:crypto";
import { errors as joseErrors, jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { env, requireAuthSecret } from "@/lib/env";

export const SESSION_COOKIE_NAME = "twiggy_session";
export const JWT_ISSUER = "twiggy-genie";
export const JWT_AUDIENCE = "twiggy-genie-api";

export const TOKEN_KINDS = ["user", "eval"] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

export type JwtErrorCode = "TOKEN_MISSING" | "TOKEN_EXPIRED" | "TOKEN_INVALID";

export class JwtAuthError extends Error {
  readonly code: JwtErrorCode;

  constructor(code: JwtErrorCode, message: string) {
    super(message);
    this.name = "JwtAuthError";
    this.code = code;
  }
}

export interface SignAccessTokenInput {
  userId: string;
  kind: TokenKind;
}

export interface SignAccessTokenOptions {
  secret?: string;
  ttlSeconds?: number;
  now?: Date;
  jti?: string;
}

export interface SignedAccessToken {
  token: string;
  jti: string;
  issuedAt: Date;
  expiresAt: Date;
}

export interface VerifiedJwtClaims {
  userId: string;
  jti: string;
  kind: TokenKind;
  issuedAt: Date;
  expiresAt: Date;
}

const claimsSchema = z.object({
  sub: z.uuid(),
  jti: z.string().min(8).max(128),
  kind: z.enum(TOKEN_KINDS),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
});

function encodeSecret(secret?: string): Uint8Array {
  const resolved = secret ?? requireAuthSecret();
  if (resolved.length < 32) {
    throw new Error("JWT secret must be at least 32 characters.");
  }
  return new TextEncoder().encode(resolved);
}

export async function signAccessToken(
  input: SignAccessTokenInput,
  options: SignAccessTokenOptions = {},
): Promise<SignedAccessToken> {
  const now = options.now ?? new Date();
  const ttlSeconds = options.ttlSeconds ?? env.JWT_TTL_SECONDS;
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError("JWT ttlSeconds must be a positive integer.");
  }

  const iatSeconds = Math.floor(now.getTime() / 1000);
  const expSeconds = iatSeconds + ttlSeconds;
  const jti = options.jti ?? crypto.randomUUID();
  const key = encodeSecret(options.secret);

  const token = await new SignJWT({ kind: input.kind })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setSubject(input.userId)
    .setJti(jti)
    .setIssuedAt(iatSeconds)
    .setExpirationTime(expSeconds)
    .sign(key);

  return {
    token,
    jti,
    issuedAt: new Date(iatSeconds * 1000),
    expiresAt: new Date(expSeconds * 1000),
  };
}

export interface VerifyAccessTokenOptions {
  secret?: string;
  currentDate?: Date;
}

export async function verifyAccessToken(
  rawToken: string,
  options: VerifyAccessTokenOptions = {},
): Promise<VerifiedJwtClaims> {
  const trimmed = rawToken.trim();
  if (!trimmed) {
    throw new JwtAuthError("TOKEN_MISSING", "Authentication token is required.");
  }

  // Enforce canonical RFC 7515 base64url encoding on all 3 segments to prevent signature malleability
  const segments = trimmed.split(".");
  if (segments.length !== 3) {
    throw new JwtAuthError("TOKEN_INVALID", "Authentication token is malformed.");
  }
  for (const seg of segments) {
    if (!seg || Buffer.from(seg, "base64url").toString("base64url") !== seg) {
      throw new JwtAuthError("TOKEN_INVALID", "Authentication token encoding is non-canonical.");
    }
  }

  const key = encodeSecret(options.secret);

  try {
    const { payload } = await jwtVerify(trimmed, key, {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      currentDate: options.currentDate,
      clockTolerance: 0,
    });

    const parsed = claimsSchema.safeParse(payload);
    if (!parsed.success) {
      throw new JwtAuthError("TOKEN_INVALID", "Authentication token claims are invalid.");
    }

    return {
      userId: parsed.data.sub,
      jti: parsed.data.jti,
      kind: parsed.data.kind,
      issuedAt: new Date(parsed.data.iat * 1000),
      expiresAt: new Date(parsed.data.exp * 1000),
    };
  } catch (error: unknown) {
    if (error instanceof JwtAuthError) {
      throw error;
    }
    if (error instanceof joseErrors.JWTExpired) {
      throw new JwtAuthError("TOKEN_EXPIRED", "Authentication token has expired.");
    }
    throw new JwtAuthError("TOKEN_INVALID", "Authentication token is invalid.");
  }
}

export function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) {
    return null;
  }
  const match = authorizationHeader.match(/^Bearer\s+(\S+)$/i);
  return match?.[1] ?? null;
}
