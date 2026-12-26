import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { extractBearerToken, SESSION_COOKIE_NAME } from "@/lib/jwt";
import {
  authenticateAccessToken,
  AuthServiceError,
  type AuthenticatedContext,
  type AuthServiceOptions,
} from "@/services/auth";
import { CommerceError } from "@/services/errors";

export const DEFAULT_MAX_BODY_BYTES = 16_384;

export async function readBoundedBinaryBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array> {
  const tooLarge = () =>
    new AuthServiceError(
      "PAYLOAD_TOO_LARGE",
      413,
      "Voice recording is too large. Record a shorter message.",
    );
  if (Number(request.headers.get("content-length")) > maxBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function readBoundedJsonBody(
  request: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
): Promise<unknown> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new AuthServiceError(
        "PAYLOAD_TOO_LARGE",
        413,
        `Request payload exceeds ${maxBytes} bytes.`,
      );
    }
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new AuthServiceError(
      "PAYLOAD_TOO_LARGE",
      413,
      `Request payload exceeds ${maxBytes} bytes.`,
    );
  }

  if (!rawText.trim()) {
    throw new AuthServiceError("VALIDATION_ERROR", 400, "Request JSON body is required.");
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new AuthServiceError("VALIDATION_ERROR", 400, "Malformed JSON request body.");
  }
}

export function resolveRequestToken(request: NextRequest | Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== null) {
    const bearer = extractBearerToken(authHeader);
    if (!bearer) {
      throw new AuthServiceError(
        "UNAUTHORIZED",
        401,
        "Authorization header must use Bearer <token> format.",
      );
    }
    return bearer;
  }

  if ("cookies" in request && typeof request.cookies?.get === "function") {
    return request.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  }

  const cookieHeader = request.headers.get("cookie");
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === SESSION_COOKIE_NAME) {
      const value = rest.join("=").trim();
      return value ? decodeURIComponent(value) : null;
    }
  }

  return null;
}

export async function requireAuthenticatedRequest(
  request: NextRequest | Request,
  options: AuthServiceOptions = {},
): Promise<AuthenticatedContext> {
  const token = resolveRequestToken(request);
  return authenticateAccessToken(token, options);
}

export function extractClientIdentifier(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  return realIp && realIp.length > 0 ? realIp : "local-client";
}

export function setSessionCookie(
  response: NextResponse,
  token: string,
  expiresAtIso: string,
): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    expires: new Date(expiresAtIso),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function toApiErrorResponse(error: unknown): NextResponse {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
  };

  if (error instanceof AuthServiceError) {
    if (error.status === 401) {
      headers["WWW-Authenticate"] = "Bearer";
    }
    if (error.status === 429 && error.retryAfterSeconds !== undefined) {
      headers["Retry-After"] = String(error.retryAfterSeconds);
    }
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.status, headers },
    );
  }

  if (error instanceof CommerceError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      { status: error.status, headers },
    );
  }

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
      },
    },
    { status: 500, headers },
  );
}

export const toAuthErrorResponse = toApiErrorResponse;
