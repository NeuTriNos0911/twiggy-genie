import { and, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, getHttpDb, type AppDatabase } from "@/db/index";
import {
  DIET_VALUES,
  carts,
  deliveryAddresses,
  evalRateLimits,
  revokedTokens,
  userProfiles,
  users,
  type DietType,
} from "@/db/schema";
import { getCityMetadata, normalizeCity, type SupportedCity } from "@/lib/cities";
import { hashPassword, sha256Hex, verifyDummyPassword, verifyPassword } from "@/lib/crypto";
import { env } from "@/lib/env";
import {
  JwtAuthError,
  signAccessToken,
  verifyAccessToken,
  type TokenKind,
  type VerifiedJwtClaims,
} from "@/lib/jwt";
import { paiseToRupees, rupeesToPaise } from "@/lib/money";
import { normalizeAllergenList, normalizeSingleAllergen } from "@/services/guardrails";

import { invalidatePendingConfirmations } from "@/services/cart-state";

export type AuthErrorCode =
  | "VALIDATION_ERROR"
  | "EMAIL_ALREADY_EXISTS"
  | "INVALID_CREDENTIALS"
  | "UNAUTHORIZED"
  | "TOKEN_EXPIRED"
  | "TOKEN_REVOKED"
  | "CROSS_USER_ACCESS_DENIED"
  | "EVAL_DISABLED"
  | "RATE_LIMITED"
  | "PAYLOAD_TOO_LARGE"
  | "NOT_FOUND";

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode;
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(code: AuthErrorCode, status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = "AuthServiceError";
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// ---------------------------------------------------------------------------
// Input Validation Schemas
// ---------------------------------------------------------------------------

const citySchema = z
  .string()
  .trim()
  .min(1, "City is required")
  .max(64)
  .transform((raw, ctx): SupportedCity => {
    const normalized = normalizeCity(raw);
    if (!normalized) {
      ctx.addIssue({
        code: "custom",
        message: `Unsupported city "${raw}". Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`,
      });
      return z.NEVER;
    }
    return normalized;
  });

const allergenItemSchema = z
  .string()
  .trim()
  .min(1, "Allergen entry cannot be empty")
  .max(64, "Allergen entry exceeds maximum length")
  .regex(
    /^[a-zA-Z0-9_\-\s]+$/,
    "Allergen must contain only letters, numbers, spaces, underscores, or hyphens",
  )
  .transform((val) => normalizeSingleAllergen(val).value);

const allergensArraySchema = z
  .array(allergenItemSchema)
  .max(25, "Too many allergens supplied")
  .transform((items) => Array.from(new Set(items)));

const budgetInrSchema = z
  .number()
  .int("Budget must be an integer rupee amount")
  .positive("Budget must be greater than 0")
  .max(1_000_000, "Budget exceeds maximum supported limit");

const latitudeSchema = z
  .number()
  .finite()
  .min(-90, "Latitude must be >= -90")
  .max(90, "Latitude must be <= 90");

const longitudeSchema = z
  .number()
  .finite()
  .min(-180, "Longitude must be >= -180")
  .max(180, "Longitude must be <= 180");

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Valid email address is required").max(254));

export const signupInputSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(120),
    email: emailSchema,
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128, "Password must be at most 128 characters"),
    city: citySchema,
    address: z.string().trim().min(3, "Delivery address is required").max(300),
    lat: latitudeSchema.optional(),
    lng: longitudeSchema.optional(),
    diet: z.enum(DIET_VALUES),
    allergens: allergensArraySchema.default([]),
    budget: budgetInrSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "Both lat and lng must be provided together when specifying coordinates.",
    path: ["lat"],
  });

export const loginInputSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, "Password is required").max(128),
  })
  .strict();

export const updateProfileInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    city: citySchema.optional(),
    address: z.string().trim().min(3).max(300).optional(),
    lat: latitudeSchema.optional(),
    lng: longitudeSchema.optional(),
    diet: z.enum(DIET_VALUES).optional(),
    allergens: allergensArraySchema.optional(),
    budget: budgetInrSchema.nullable().optional(),
  })
  .strict()
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "Both lat and lng must be provided together when specifying coordinates.",
    path: ["lat"],
  });

export const evalTokenInputSchema = z
  .object({
    diet: z.enum(DIET_VALUES),
    allergens: allergensArraySchema,
    city: citySchema,
    budget: budgetInrSchema.optional(),
    address: z.string().trim().min(3).max(300).optional(),
    lat: latitudeSchema.optional(),
    lng: longitudeSchema.optional(),
  })
  .strict()
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "Both lat and lng must be provided together when specifying coordinates.",
    path: ["lat"],
  });

export type SignupInput = z.input<typeof signupInputSchema>;
export type LoginInput = z.input<typeof loginInputSchema>;
export type UpdateProfileInput = z.input<typeof updateProfileInputSchema>;
export type EvalTokenInput = z.input<typeof evalTokenInputSchema>;

// ---------------------------------------------------------------------------
// DTOs & Auth Context
// ---------------------------------------------------------------------------

export interface DeliveryAddressDto {
  id: string;
  label: string;
  addressLine: string;
  city: string;
  lat: number;
  lng: number;
}

export interface UserProfileDto {
  id: string;
  name: string;
  email: string | null;
  isEval: boolean;
  city: string;
  diet: DietType;
  allergens: string[];
  budget: number | null;
  budgetPaise: number | null;
  address: DeliveryAddressDto | null;
  createdAt: string;
}

export interface AuthenticatedContext {
  userId: string;
  jti: string;
  kind: TokenKind;
  isEval: boolean;
  expiresAt: Date;
}

export interface AuthSessionResult {
  token: string;
  expiresAt: string;
  user: UserProfileDto;
}

export interface AuthServiceOptions {
  db?: AppDatabase;
  readDb?: AppDatabase;
  jwtSecret?: string;
  jwtTtlSeconds?: number;
  now?: Date;
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const field = firstIssue?.path.length ? `${firstIssue.path.join(".")}: ` : "";
    throw new AuthServiceError(
      "VALIDATION_ERROR",
      400,
      `${field}${firstIssue?.message ?? "Invalid request payload."}`,
    );
  }
  return result.data;
}

function isPostgresUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const maybeCode = (error as { code?: unknown }).code;
  if (maybeCode === "23505") {
    return true;
  }
  const maybeCause = (error as { cause?: unknown }).cause;
  if (typeof maybeCause === "object" && maybeCause !== null) {
    return (maybeCause as { code?: unknown }).code === "23505";
  }
  return false;
}

async function loadUserProfileDto(db: AppDatabase, userId: string): Promise<UserProfileDto | null> {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      isEval: users.isEval,
      createdAt: users.createdAt,
      city: userProfiles.city,
      diet: userProfiles.diet,
      allergens: userProfiles.allergens,
      checkoutAllergens: carts.statedAllergens,
      defaultBudgetPaise: userProfiles.defaultBudgetPaise,
      addressId: deliveryAddresses.id,
      addressLabel: deliveryAddresses.label,
      addressLine: deliveryAddresses.addressLine,
      addressCity: deliveryAddresses.city,
      addressLat: deliveryAddresses.lat,
      addressLng: deliveryAddresses.lng,
    })
    .from(users)
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .leftJoin(carts, eq(carts.userId, users.id))
    .leftJoin(deliveryAddresses, eq(deliveryAddresses.id, userProfiles.defaultAddressId))
    .where(eq(users.id, userId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isEval: row.isEval,
    city: row.city,
    diet: row.diet,
    allergens: normalizeAllergenList([...row.allergens, ...(row.checkoutAllergens ?? [])])
      .allNormalized,
    budget: row.defaultBudgetPaise !== null ? paiseToRupees(row.defaultBudgetPaise) : null,
    budgetPaise: row.defaultBudgetPaise,
    address:
      row.addressId !== null &&
      row.addressLabel !== null &&
      row.addressLine !== null &&
      row.addressCity !== null &&
      row.addressLat !== null &&
      row.addressLng !== null
        ? {
            id: row.addressId,
            label: row.addressLabel,
            addressLine: row.addressLine,
            city: row.addressCity,
            lat: row.addressLat,
            lng: row.addressLng,
          }
        : null,
    createdAt: row.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Core Operations
// ---------------------------------------------------------------------------

export async function registerUser(
  rawInput: unknown,
  options: AuthServiceOptions = {},
): Promise<AuthSessionResult> {
  const input = parseOrThrow(signupInputSchema, rawInput);
  const db = options.db ?? getDb();
  const cityMeta = getCityMetadata(input.city);
  const lat = input.lat ?? cityMeta.lat;
  const lng = input.lng ?? cityMeta.lng;
  const budgetPaise =
    input.budget !== undefined && input.budget !== null ? rupeesToPaise(input.budget) : null;
  const passwordHash = await hashPassword(input.password);

  let createdUserId: string;

  try {
    createdUserId = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);

      if (existing.length > 0) {
        throw new AuthServiceError(
          "EMAIL_ALREADY_EXISTS",
          409,
          "An account with this email address already exists.",
        );
      }

      const [insertedUser] = await tx
        .insert(users)
        .values({
          name: input.name,
          email: input.email,
          passwordHash,
          isEval: false,
        })
        .returning({ id: users.id });

      if (!insertedUser) {
        throw new Error("Failed to insert user record.");
      }

      const [insertedAddress] = await tx
        .insert(deliveryAddresses)
        .values({
          userId: insertedUser.id,
          label: "Primary",
          addressLine: input.address,
          city: input.city,
          lat,
          lng,
          isDefault: true,
        })
        .returning({ id: deliveryAddresses.id });

      if (!insertedAddress) {
        throw new Error("Failed to insert delivery address.");
      }

      await tx.insert(userProfiles).values({
        userId: insertedUser.id,
        diet: input.diet,
        allergens: input.allergens,
        defaultBudgetPaise: budgetPaise,
        city: input.city,
        defaultAddressId: insertedAddress.id,
      });

      return insertedUser.id;
    });
  } catch (error: unknown) {
    if (error instanceof AuthServiceError) {
      throw error;
    }
    if (isPostgresUniqueViolation(error)) {
      throw new AuthServiceError(
        "EMAIL_ALREADY_EXISTS",
        409,
        "An account with this email address already exists.",
      );
    }
    throw error;
  }

  const profile = await loadUserProfileDto(db, createdUserId);
  if (!profile) {
    throw new Error("Registered user profile could not be loaded.");
  }

  const signed = await signAccessToken(
    { userId: createdUserId, kind: "user" },
    {
      secret: options.jwtSecret,
      ttlSeconds: options.jwtTtlSeconds,
      now: options.now,
    },
  );

  return {
    token: signed.token,
    expiresAt: signed.expiresAt.toISOString(),
    user: profile,
  };
}

export async function loginUser(
  rawInput: unknown,
  options: AuthServiceOptions = {},
): Promise<AuthSessionResult> {
  const input = parseOrThrow(loginInputSchema, rawInput);
  const readDb = options.readDb ?? options.db ?? getHttpDb();

  const rows = await readDb
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      isEval: users.isEval,
    })
    .from(users)
    .where(and(eq(users.email, input.email), eq(users.isEval, false)))
    .limit(1);

  const userRow = rows[0];
  if (!userRow || !userRow.passwordHash) {
    await verifyDummyPassword(input.password);
    throw new AuthServiceError("INVALID_CREDENTIALS", 401, "Invalid email or password.");
  }

  const passwordValid = await verifyPassword(input.password, userRow.passwordHash);
  if (!passwordValid) {
    throw new AuthServiceError("INVALID_CREDENTIALS", 401, "Invalid email or password.");
  }

  const profile = await loadUserProfileDto(readDb, userRow.id);
  if (!profile) {
    throw new AuthServiceError("INVALID_CREDENTIALS", 401, "Invalid email or password.");
  }

  const signed = await signAccessToken(
    { userId: userRow.id, kind: "user" },
    {
      secret: options.jwtSecret,
      ttlSeconds: options.jwtTtlSeconds,
      now: options.now,
    },
  );

  return {
    token: signed.token,
    expiresAt: signed.expiresAt.toISOString(),
    user: profile,
  };
}

export async function authenticateAccessToken(
  rawToken: string | null | undefined,
  options: AuthServiceOptions = {},
): Promise<AuthenticatedContext> {
  if (!rawToken) {
    throw new AuthServiceError("UNAUTHORIZED", 401, "Authentication required.");
  }

  let claims: VerifiedJwtClaims;
  try {
    claims = await verifyAccessToken(rawToken, {
      secret: options.jwtSecret,
      currentDate: options.now,
    });
  } catch (error: unknown) {
    if (error instanceof JwtAuthError && error.code === "TOKEN_EXPIRED") {
      throw new AuthServiceError("TOKEN_EXPIRED", 401, "Authentication token has expired.");
    }
    throw new AuthServiceError("UNAUTHORIZED", 401, "Invalid authentication token.");
  }

  const readDb = options.readDb ?? options.db ?? getHttpDb();

  const [revokedRow] = await readDb
    .select({ jti: revokedTokens.jti })
    .from(revokedTokens)
    .where(eq(revokedTokens.jti, claims.jti))
    .limit(1);

  if (revokedRow) {
    throw new AuthServiceError("TOKEN_REVOKED", 401, "Authentication token has been logged out.");
  }

  const [userRow] = await readDb
    .select({ id: users.id, isEval: users.isEval })
    .from(users)
    .where(eq(users.id, claims.userId))
    .limit(1);

  if (!userRow) {
    throw new AuthServiceError("UNAUTHORIZED", 401, "Authenticated user no longer exists.");
  }

  const expectedKind: TokenKind = userRow.isEval ? "eval" : "user";
  if (claims.kind !== expectedKind) {
    throw new AuthServiceError("UNAUTHORIZED", 401, "Token account type mismatch.");
  }

  return {
    userId: userRow.id,
    jti: claims.jti,
    kind: claims.kind,
    isEval: userRow.isEval,
    expiresAt: claims.expiresAt,
  };
}

export async function logoutAccessToken(
  auth: AuthenticatedContext,
  options: AuthServiceOptions = {},
): Promise<void> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  await db
    .insert(revokedTokens)
    .values({
      jti: auth.jti,
      userId: auth.userId,
      expiresAt: auth.expiresAt,
      revokedAt: now,
    })
    .onConflictDoNothing({ target: revokedTokens.jti });

  // Opportunistic cleanup of expired revocation rows
  await db.delete(revokedTokens).where(lt(revokedTokens.expiresAt, now));
}

/**
 * Deterministic ownership guard ensuring User A can never access or mutate User B's resources.
 */
export function assertResourceOwnership(
  auth: Pick<AuthenticatedContext, "userId">,
  resourceOwnerUserId: string,
): void {
  if (auth.userId !== resourceOwnerUserId) {
    throw new AuthServiceError(
      "CROSS_USER_ACCESS_DENIED",
      403,
      "Access to another user's resource is forbidden.",
    );
  }
}

export async function getAuthenticatedProfile(
  auth: Pick<AuthenticatedContext, "userId">,
  options: AuthServiceOptions = {},
): Promise<UserProfileDto> {
  const readDb = options.readDb ?? options.db ?? getHttpDb();
  const profile = await loadUserProfileDto(readDb, auth.userId);
  if (!profile) {
    throw new AuthServiceError("NOT_FOUND", 404, "User profile not found.");
  }
  return profile;
}

export async function updateAuthenticatedProfile(
  auth: Pick<AuthenticatedContext, "userId">,
  rawInput: unknown,
  options: AuthServiceOptions = {},
): Promise<UserProfileDto> {
  if (
    typeof rawInput === "object" &&
    rawInput !== null &&
    "userId" in rawInput &&
    (rawInput as { userId?: unknown }).userId !== auth.userId
  ) {
    throw new AuthServiceError(
      "CROSS_USER_ACCESS_DENIED",
      403,
      "Cannot modify another user's profile.",
    );
  }

  const input = parseOrThrow(updateProfileInputSchema, rawInput);
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();

  await db.transaction(async (tx) => {
    const [existingProfile] = await tx
      .select({
        userId: userProfiles.userId,
        city: userProfiles.city,
        defaultAddressId: userProfiles.defaultAddressId,
      })
      .from(userProfiles)
      .where(eq(userProfiles.userId, auth.userId))
      .limit(1);

    if (!existingProfile) {
      throw new AuthServiceError("NOT_FOUND", 404, "User profile not found.");
    }

    if (input.name !== undefined) {
      await tx
        .update(users)
        .set({ name: input.name, updatedAt: now })
        .where(eq(users.id, auth.userId));
    }

    const nextCity = input.city ?? normalizeCity(existingProfile.city) ?? "Bengaluru";
    const cityMeta = getCityMetadata(nextCity);

    let defaultAddressId = existingProfile.defaultAddressId;

    if (
      input.address !== undefined ||
      input.lat !== undefined ||
      input.lng !== undefined ||
      input.city !== undefined
    ) {
      if (defaultAddressId) {
        const [currentAddr] = await tx
          .select()
          .from(deliveryAddresses)
          .where(
            and(
              eq(deliveryAddresses.id, defaultAddressId),
              eq(deliveryAddresses.userId, auth.userId),
            ),
          )
          .limit(1);

        const cityChangedWithoutCoords =
          input.city !== undefined &&
          input.city !== currentAddr?.city &&
          input.lat === undefined &&
          input.lng === undefined;

        await tx
          .update(deliveryAddresses)
          .set({
            addressLine:
              input.address ??
              (cityChangedWithoutCoords ? cityMeta.defaultAddressLine : currentAddr?.addressLine) ??
              cityMeta.defaultAddressLine,
            city: nextCity,
            lat:
              input.lat ??
              (cityChangedWithoutCoords ? cityMeta.lat : (currentAddr?.lat ?? cityMeta.lat)),
            lng:
              input.lng ??
              (cityChangedWithoutCoords ? cityMeta.lng : (currentAddr?.lng ?? cityMeta.lng)),
            updatedAt: now,
          })
          .where(
            and(
              eq(deliveryAddresses.id, defaultAddressId),
              eq(deliveryAddresses.userId, auth.userId),
            ),
          );
      } else {
        const [insertedAddress] = await tx
          .insert(deliveryAddresses)
          .values({
            userId: auth.userId,
            label: "Primary",
            addressLine: input.address ?? cityMeta.defaultAddressLine,
            city: nextCity,
            lat: input.lat ?? cityMeta.lat,
            lng: input.lng ?? cityMeta.lng,
            isDefault: true,
          })
          .returning({ id: deliveryAddresses.id });

        defaultAddressId = insertedAddress?.id ?? null;
      }
    }

    const profileUpdates: Partial<typeof userProfiles.$inferInsert> = {
      updatedAt: now,
      defaultAddressId,
    };

    if (input.city !== undefined) {
      profileUpdates.city = input.city;
    }
    if (input.diet !== undefined) {
      profileUpdates.diet = input.diet;
    }
    if (input.allergens !== undefined) {
      profileUpdates.allergens = input.allergens;
      await tx
        .update(carts)
        .set({ statedAllergens: [], updatedAt: now })
        .where(eq(carts.userId, auth.userId));
      await invalidatePendingConfirmations(tx, auth.userId);
    }
    if (input.budget !== undefined) {
      profileUpdates.defaultBudgetPaise =
        input.budget === null ? null : rupeesToPaise(input.budget);
    }

    await tx.update(userProfiles).set(profileUpdates).where(eq(userProfiles.userId, auth.userId));
  });

  return getAuthenticatedProfile(auth, { ...options, readDb: db });
}

// ---------------------------------------------------------------------------
// Mandatory Evaluator Provisioning (`POST /api/eval/token`)
// ---------------------------------------------------------------------------

export interface EvalRateLimitOptions {
  db?: AppDatabase;
  clientKey: string;
  maxRequests?: number;
  windowSeconds?: number;
  now?: Date;
}

export async function enforceEvalRateLimit(options: EvalRateLimitOptions): Promise<void> {
  const db = options.db ?? getDb();
  const now = options.now ?? new Date();
  const maxRequests = options.maxRequests ?? env.EVAL_RATE_LIMIT_PER_WINDOW;
  const windowSeconds = options.windowSeconds ?? env.EVAL_RATE_LIMIT_WINDOW_SECONDS;
  const windowMs = windowSeconds * 1000;
  const windowIndex = Math.floor(now.getTime() / windowMs);
  const windowExpiresAt = new Date((windowIndex + 1) * windowMs);

  const bucketKey = sha256Hex(`eval:${options.clientKey}:${windowIndex}`);

  const [counter] = await db
    .insert(evalRateLimits)
    .values({
      bucketKey,
      requestCount: 1,
      windowExpiresAt,
    })
    .onConflictDoUpdate({
      target: evalRateLimits.bucketKey,
      set: {
        requestCount: sql`${evalRateLimits.requestCount} + 1`,
      },
    })
    .returning({ requestCount: evalRateLimits.requestCount });

  if ((counter?.requestCount ?? 1) > maxRequests) {
    await db.delete(evalRateLimits).where(lt(evalRateLimits.windowExpiresAt, now));
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowExpiresAt.getTime() - now.getTime()) / 1000),
    );
    throw new AuthServiceError(
      "RATE_LIMITED",
      429,
      "Too many eval token requests. Please retry after the current rate-limit window.",
      retryAfterSeconds,
    );
  }
}

export interface CreateEvalTokenOptions extends AuthServiceOptions {
  evalEnabled?: boolean;
  clientIdentifier?: string;
  rateLimitMaxRequests?: number;
  rateLimitWindowSeconds?: number;
}

export interface EvalTokenProvisionResult {
  token: string;
  userId: string;
  expiresAt: string;
  profile: UserProfileDto;
}

export async function createEvalUserToken(
  rawInput: unknown,
  options: CreateEvalTokenOptions = {},
): Promise<EvalTokenProvisionResult> {
  const evalEnabled = options.evalEnabled ?? env.EVAL_ENABLED === "true";
  if (!evalEnabled) {
    throw new AuthServiceError("EVAL_DISABLED", 403, "Evaluator token endpoint is disabled.");
  }

  const db = options.db ?? getDb();

  if (options.clientIdentifier) {
    await enforceEvalRateLimit({
      db,
      clientKey: options.clientIdentifier,
      maxRequests: options.rateLimitMaxRequests,
      windowSeconds: options.rateLimitWindowSeconds,
      now: options.now,
    });
  }

  const input = parseOrThrow(evalTokenInputSchema, rawInput);
  const cityMeta = getCityMetadata(input.city);
  const lat = input.lat ?? cityMeta.lat;
  const lng = input.lng ?? cityMeta.lng;
  const addressLine = input.address ?? cityMeta.defaultAddressLine;
  const budgetPaise = input.budget !== undefined ? rupeesToPaise(input.budget) : null;

  const createdUserId = await db.transaction(async (tx) => {
    const [insertedUser] = await tx
      .insert(users)
      .values({
        name: `Eval User (${input.city}/${input.diet})`,
        email: null,
        passwordHash: null,
        isEval: true,
      })
      .returning({ id: users.id });

    if (!insertedUser) {
      throw new Error("Failed to create eval user.");
    }

    const [insertedAddress] = await tx
      .insert(deliveryAddresses)
      .values({
        userId: insertedUser.id,
        label: "Eval Simulated Center",
        addressLine,
        city: input.city,
        lat,
        lng,
        isDefault: true,
      })
      .returning({ id: deliveryAddresses.id });

    if (!insertedAddress) {
      throw new Error("Failed to create eval delivery address.");
    }

    await tx.insert(userProfiles).values({
      userId: insertedUser.id,
      diet: input.diet,
      allergens: input.allergens,
      defaultBudgetPaise: budgetPaise,
      city: input.city,
      defaultAddressId: insertedAddress.id,
    });

    return insertedUser.id;
  });

  const profile = await loadUserProfileDto(db, createdUserId);
  if (!profile) {
    throw new Error("Failed to load newly created eval user profile.");
  }

  const signed = await signAccessToken(
    { userId: createdUserId, kind: "eval" },
    {
      secret: options.jwtSecret,
      ttlSeconds: options.jwtTtlSeconds,
      now: options.now,
    },
  );

  return {
    token: signed.token,
    userId: createdUserId,
    expiresAt: signed.expiresAt.toISOString(),
    profile,
  };
}

/**
 * Signs in or provisions a non-eval account authenticated via verified Google OIDC ID token.
 * Stores a non-scrypt sentinel `"sso:google:<sha256(sub)>"` in `password_hash` so password
 * login can never authenticate an SSO-only user and no schema migration is required.
 */
export async function signInOrCreateGoogleUser(
  input: { googleSub: string; email: string; name?: string },
  options: AuthServiceOptions = {},
): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();
  const googleSub = input.googleSub.trim();
  if (!email || !googleSub) {
    throw new AuthServiceError("VALIDATION_ERROR", 400, "Verified Google email and sub required.");
  }

  const db = options.db ?? getDb();
  const defaultCity: SupportedCity = "Bengaluru";
  const cityMeta = getCityMetadata(defaultCity);
  const displayName =
    input.name && input.name.trim().length > 0
      ? input.name.trim().slice(0, 120)
      : (email.split("@")[0]?.slice(0, 120) ?? "Twiggy User");

  const resolvedUserId = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id, isEval: users.isEval })
      .from(users)
      .where(and(eq(users.email, email), eq(users.isEval, false)))
      .limit(1);

    if (existing) {
      return existing.id;
    }

    const [insertedUser] = await tx
      .insert(users)
      .values({
        name: displayName,
        email,
        passwordHash: `sso:google:${sha256Hex(googleSub)}`,
        isEval: false,
      })
      .returning({ id: users.id });

    if (!insertedUser) {
      throw new Error("Failed to insert Google SSO user.");
    }

    const [insertedAddress] = await tx
      .insert(deliveryAddresses)
      .values({
        userId: insertedUser.id,
        label: "Primary",
        addressLine: cityMeta.defaultAddressLine,
        city: defaultCity,
        lat: cityMeta.lat,
        lng: cityMeta.lng,
        isDefault: true,
      })
      .returning({ id: deliveryAddresses.id });

    if (!insertedAddress) {
      throw new Error("Failed to insert default address for Google SSO user.");
    }

    await tx.insert(userProfiles).values({
      userId: insertedUser.id,
      diet: "veg",
      allergens: [],
      defaultBudgetPaise: null,
      city: defaultCity,
      defaultAddressId: insertedAddress.id,
    });

    return insertedUser.id;
  });

  const profile = await loadUserProfileDto(db, resolvedUserId);
  if (!profile) {
    throw new Error("Failed to load Google SSO user profile.");
  }

  const signed = await signAccessToken(
    { userId: resolvedUserId, kind: "user" },
    {
      secret: options.jwtSecret,
      ttlSeconds: options.jwtTtlSeconds,
      now: options.now,
    },
  );

  return {
    token: signed.token,
    expiresAt: signed.expiresAt.toISOString(),
    user: profile,
  };
}
