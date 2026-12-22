import { DEFAULT_MAX_BODY_BYTES, readBoundedJsonBody } from "@/lib/http-auth";
import { assertResourceOwnership, AuthServiceError } from "@/services/auth";
import { CommerceError } from "@/services/errors";

export function enforceNoSpoofedUserId(
  request: Request,
  authenticatedUserId: string,
  body?: unknown,
): void {
  const url = new URL(request.url);
  const queryUserId = url.searchParams.get("userId") ?? url.searchParams.get("user_id");
  if (queryUserId !== null) {
    assertResourceOwnership({ userId: authenticatedUserId }, queryUserId);
  }

  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    const bodyUserId = record.userId ?? record.user_id;
    if (typeof bodyUserId === "string") {
      assertResourceOwnership({ userId: authenticatedUserId }, bodyUserId);
    } else if (bodyUserId !== undefined) {
      throw new CommerceError("CROSS_USER_ACCESS_DENIED", 403, "Invalid userId supplied.");
    }
  }
}

export async function readOptionalBoundedJsonBody(
  request: Request,
  maxBytes: number = DEFAULT_MAX_BODY_BYTES,
): Promise<Record<string, unknown>> {
  const contentLength = request.headers.get("content-length");
  if (contentLength === "0") {
    return {};
  }

  const cloneText = await request.clone().text();
  if (!cloneText.trim()) {
    return {};
  }

  const parsed = await readBoundedJsonBody(request, maxBytes);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new AuthServiceError("VALIDATION_ERROR", 400, "Request JSON body must be an object.");
  }
  return parsed as Record<string, unknown>;
}

export function assertAllowedQueryParams(
  searchParams: URLSearchParams,
  allowedKeys: ReadonlySet<string>,
): void {
  for (const key of searchParams.keys()) {
    if (key === "userId" || key === "user_id") {
      continue;
    }
    if (!allowedKeys.has(key)) {
      throw new CommerceError("VALIDATION_ERROR", 400, `Unsupported query parameter "${key}".`);
    }
  }
}

export function getParamAlias(
  searchParams: URLSearchParams,
  ...names: string[]
): string | undefined {
  for (const name of names) {
    const val = searchParams.get(name);
    if (val !== null && val !== "") {
      return val;
    }
  }
  return undefined;
}

export function parseNumberParam(raw: string | undefined, label: string): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      400,
      `Query parameter "${label}" must be a valid number.`,
    );
  }
  return num;
}

export function parseIntParam(raw: string | undefined, label: string): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const num = Number(raw);
  if (!Number.isInteger(num)) {
    throw new CommerceError(
      "VALIDATION_ERROR",
      400,
      `Query parameter "${label}" must be an integer.`,
    );
  }
  return num;
}

export function parseBooleanParam(raw: string | undefined, label: string): boolean | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") {
    return true;
  }
  if (normalized === "false" || normalized === "0") {
    return false;
  }
  throw new CommerceError(
    "VALIDATION_ERROR",
    400,
    `Query parameter "${label}" must be "true" or "false".`,
  );
}

export function parseCsvListParam(raw: string | undefined): string[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function stripOwnedUserIdKeys(body: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === "userId" || k === "user_id") {
      continue;
    }
    next[k] = v;
  }
  return next;
}
