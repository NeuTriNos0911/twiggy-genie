import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  DatasetValidationError,
  validateDatasetPayload,
  type RawDish,
  type RawRestaurant,
} from "@/db/seed";
import { hashPassword, verifyPassword } from "@/lib/crypto";
import {
  JWT_AUDIENCE,
  JWT_ISSUER,
  JwtAuthError,
  signAccessToken,
  verifyAccessToken,
} from "@/lib/jwt";
import { paiseToRupees, rupeesToPaise } from "@/lib/money";

const TEST_SECRET = "test-jwt-secret-with-at-least-32-characters-long!";

function sampleRestaurant(overrides: Partial<RawRestaurant> = {}): RawRestaurant {
  return {
    id: "R001",
    name: "Chaat Hub 1",
    city: "Bengaluru",
    cuisine: "South Indian",
    description: "South Indian favourites in Bengaluru, cooked fresh.",
    lat: 13.04221,
    lng: 77.61355,
    rating: 4.7,
    open_hours: "10:00-23:00",
    is_open: true,
    price_band: 2,
    ...overrides,
  };
}

function sampleDish(overrides: Partial<RawDish> = {}): RawDish {
  return {
    id: "D0001",
    restaurant_id: "R001",
    name: "Mysore Masala Dosa",
    veg_type: "veg",
    jain_friendly: false,
    spice_level: 0,
    allergens: ["Peanut", "dairy"],
    price: 343,
    prep_minutes: 10,
    rating: 4.1,
    ...overrides,
  };
}

describe("monetary minor-unit conversions", () => {
  it("converts integer and two-decimal rupees to paise and back accurately", () => {
    expect(rupeesToPaise(0)).toBe(0);
    expect(rupeesToPaise(343)).toBe(34300);
    expect(rupeesToPaise(199.99)).toBe(19999);
    expect(paiseToRupees(34300)).toBe(343);
    expect(paiseToRupees(50000)).toBe(500);
  });

  it("rejects negative, non-finite, or sub-paisa float amounts", () => {
    expect(() => rupeesToPaise(-1)).toThrow(RangeError);
    expect(() => rupeesToPaise(Number.NaN)).toThrow(RangeError);
    expect(() => rupeesToPaise(10.999)).toThrow(RangeError);
    expect(() => paiseToRupees(-100)).toThrow(RangeError);
    expect(() => paiseToRupees(12.5)).toThrow(RangeError);
  });
});

describe("password hashing (scrypt)", () => {
  it("hashes with unique per-call salts and verifies matching passwords", async () => {
    const h1 = await hashPassword("CorrectHorseBatteryStaple!");
    const h2 = await hashPassword("CorrectHorseBatteryStaple!");

    expect(h1).not.toBe(h2);
    expect(h1.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("CorrectHorseBatteryStaple!", h1)).toBe(true);
    expect(await verifyPassword("WrongPassword!", h1)).toBe(false);
  });

  it("rejects malformed or corrupted password hashes safely", async () => {
    expect(await verifyPassword("password123", "not-a-valid-hash")).toBe(false);
    expect(await verifyPassword("password123", "scrypt$16384$8$1$$")).toBe(false);
  });
});

describe("JWT signing and verification", () => {
  it("signs and verifies user and eval tokens with strict claims", async () => {
    const userId = crypto.randomUUID();
    const now = new Date("2026-12-22T10:00:00.000Z");
    const signed = await signAccessToken(
      { userId, kind: "eval" },
      { secret: TEST_SECRET, ttlSeconds: 600, now },
    );

    const verified = await verifyAccessToken(signed.token, {
      secret: TEST_SECRET,
      currentDate: new Date("2026-12-22T10:05:00.000Z"),
    });

    expect(verified.userId).toBe(userId);
    expect(verified.jti).toBe(signed.jti);
    expect(verified.kind).toBe("eval");
  });

  it("rejects expired tokens with TOKEN_EXPIRED", async () => {
    const userId = crypto.randomUUID();
    const issued = new Date("2026-12-22T10:00:00.000Z");
    const signed = await signAccessToken(
      { userId, kind: "user" },
      { secret: TEST_SECRET, ttlSeconds: 300, now: issued },
    );

    await expect(
      verifyAccessToken(signed.token, {
        secret: TEST_SECRET,
        currentDate: new Date("2026-12-22T10:05:01.000Z"),
      }),
    ).rejects.toMatchObject({
      name: "JwtAuthError",
      code: "TOKEN_EXPIRED",
    });
  });

  it("rejects tampered payloads, tampered signatures, wrong secrets, and alg=none tokens", async () => {
    const userId = crypto.randomUUID();
    const victimId = crypto.randomUUID();
    const signed = await signAccessToken(
      { userId, kind: "user" },
      { secret: TEST_SECRET, ttlSeconds: 600 },
    );

    const [headerB64, payloadB64, signatureB64] = signed.token.split(".");
    expect(headerB64 && payloadB64 && signatureB64).toBeTruthy();

    // 1. Tamper payload `sub` claim while keeping original signature
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        iss: JWT_ISSUER,
        aud: JWT_AUDIENCE,
        sub: victimId,
        jti: signed.jti,
        kind: "user",
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    ).toString("base64url");
    const payloadTamperedToken = `${headerB64}.${tamperedPayload}.${signatureB64}`;

    await expect(
      verifyAccessToken(payloadTamperedToken, { secret: TEST_SECRET }),
    ).rejects.toBeInstanceOf(JwtAuthError);

    // 2a. Tamper middle byte of signature
    const midIdx = 10;
    const replacementChar = signatureB64![midIdx] === "A" ? "B" : "A";
    const midSigTamperedToken = `${headerB64}.${payloadB64}.${signatureB64!.slice(0, midIdx)}${replacementChar}${signatureB64!.slice(midIdx + 1)}`;
    await expect(
      verifyAccessToken(midSigTamperedToken, { secret: TEST_SECRET }),
    ).rejects.toMatchObject({ code: "TOKEN_INVALID" });

    // 2b. Tamper trailing padding bits of signature (anti-malleability check)
    const flippedLastChar = signatureB64!.endsWith("a") ? "b" : "a";
    const sigTamperedToken = `${headerB64}.${payloadB64}.${signatureB64!.slice(0, -1)}${flippedLastChar}`;
    await expect(
      verifyAccessToken(sigTamperedToken, { secret: TEST_SECRET }),
    ).rejects.toMatchObject({ code: "TOKEN_INVALID" });

    // 3. Wrong secret
    await expect(
      verifyAccessToken(signed.token, {
        secret: "different-secret-that-is-also-at-least-32-chars!!",
      }),
    ).rejects.toMatchObject({ code: "TOKEN_INVALID" });

    // 4. Unsigned alg: "none" attack token
    const noneHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString(
      "base64url",
    );
    const unsignedToken = `${noneHeader}.${tamperedPayload}.`;
    await expect(verifyAccessToken(unsignedToken, { secret: TEST_SECRET })).rejects.toMatchObject({
      code: "TOKEN_INVALID",
    });
  });
});

describe("dataset ingestion validator", () => {
  it("accepts spice_level 0..5 and normalizes allergens", () => {
    const validated = validateDatasetPayload(
      [sampleRestaurant()],
      [
        sampleDish({ id: "D0001", spice_level: 0 }),
        sampleDish({ id: "D0002", spice_level: 5, allergens: ["SOY", "soy", "Gluten"] }),
      ],
      { enforceCanonicalCounts: false },
    );

    expect(validated.dishes[0]?.spice_level).toBe(0);
    expect(validated.dishes[1]?.spice_level).toBe(5);
    expect(validated.dishes[1]?.allergens).toEqual(["soy", "gluten"]);
  });

  it("rejects duplicate IDs, orphan foreign keys, out-of-range spice levels, and invalid jain nonveg", () => {
    // Duplicate restaurant IDs
    expect(() =>
      validateDatasetPayload([sampleRestaurant(), sampleRestaurant()], [sampleDish()], {
        enforceCanonicalCounts: false,
      }),
    ).toThrow(DatasetValidationError);

    // Duplicate dish IDs
    expect(() =>
      validateDatasetPayload([sampleRestaurant()], [sampleDish(), sampleDish()], {
        enforceCanonicalCounts: false,
      }),
    ).toThrow(/Duplicate dish ID/i);

    // Orphan foreign key
    expect(() =>
      validateDatasetPayload(
        [sampleRestaurant({ id: "R001" })],
        [sampleDish({ restaurant_id: "R999" })],
        { enforceCanonicalCounts: false },
      ),
    ).toThrow(/unknown restaurant_id/i);

    // Out-of-range spice level
    expect(() =>
      validateDatasetPayload([sampleRestaurant()], [sampleDish({ spice_level: 6 })], {
        enforceCanonicalCounts: false,
      }),
    ).toThrow(DatasetValidationError);

    // Jain-friendly nonveg contradiction
    expect(() =>
      validateDatasetPayload(
        [sampleRestaurant()],
        [sampleDish({ veg_type: "nonveg", jain_friendly: true })],
        { enforceCanonicalCounts: false },
      ),
    ).toThrow(/jain_friendly/i);

    // Canonical count mismatch when enforced
    expect(() =>
      validateDatasetPayload([sampleRestaurant()], [sampleDish()], {
        enforceCanonicalCounts: true,
      }),
    ).toThrow(/Expected 120 restaurants/i);
  });
});
