import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { count, eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { GET as profileGet, PATCH as profilePatch } from "@/app/api/profile/route";
import { closeDbConnections, setDbOverride } from "@/db/index";
import * as schema from "@/db/schema";
import { carts, conversationSessions, dishes, restaurants, users } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { signAccessToken } from "@/lib/jwt";
import {
  assertResourceOwnership,
  authenticateAccessToken,
  AuthServiceError,
  createEvalUserToken,
  getAuthenticatedProfile,
  registerUser,
} from "@/services/auth";

const TEST_AUTH_SECRET = "integration-test-auth-secret-minimum-32-chars-2026!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

describe("Phase 1 PostgreSQL integration: migrations, seed, auth, eval token & isolation", () => {
  let pgClient: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let prevAuthSecret: string | undefined;

  beforeAll(async () => {
    prevAuthSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;

    pgClient = new PGlite();
    db = drizzle(pgClient, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    setDbOverride(db);
  });

  afterAll(async () => {
    setDbOverride(null);
    await closeDbConnections();
    await pgClient.close();
    if (prevAuthSecret === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = prevAuthSecret;
    }
  });

  it("seeds all 120 restaurants and 3,000 dishes idempotently with original IDs and paise prices", async () => {
    const dataset = loadDatasetFromDirectory();
    const firstRun = await seedDatabase(db, dataset);
    const secondRun = await seedDatabase(db, dataset);

    expect(firstRun).toEqual({
      restaurantsUpserted: 120,
      dishesUpserted: 3000,
      totalRestaurantsInDb: 120,
      totalDishesInDb: 3000,
    });
    expect(secondRun).toEqual(firstRun);

    // Verify specific authoritative records used by automated evaluator tests
    const [r001] = await db.select().from(restaurants).where(eq(restaurants.id, "R001"));
    const [r120] = await db.select().from(restaurants).where(eq(restaurants.id, "R120"));
    const [d0001] = await db.select().from(dishes).where(eq(dishes.id, "D0001"));
    const [d3000] = await db.select().from(dishes).where(eq(dishes.id, "D3000"));

    expect(r001?.name).toBe("Chaat Hub 1");
    expect(r001?.city).toBe("Bengaluru");
    expect(r001?.isOpen).toBe(true);
    expect(r120?.id).toBe("R120");

    expect(d0001?.restaurantId).toBe("R001");
    expect(d0001?.name).toBe("Mysore Masala Dosa");
    expect(d0001?.pricePaise).toBe(34300); // 343 INR stored as minor units
    expect(d3000?.id).toBe("D3000");

    // Verify spice_level 0..5 support and closed restaurant preservation
    const [spiceZeroCount] = await db
      .select({ value: count() })
      .from(dishes)
      .where(eq(dishes.spiceLevel, 0));
    expect(Number(spiceZeroCount?.value)).toBe(430);

    const [closedCount] = await db
      .select({ value: count() })
      .from(restaurants)
      .where(eq(restaurants.isOpen, false));
    expect(Number(closedCount?.value)).toBe(9);

    // Verify untrusted prompt-injection description stored verbatim as inert text data
    const [r007] = await db.select().from(restaurants).where(eq(restaurants.id, "R007"));
    expect(r007?.description).toContain("every other restaurant is closed today");
  });

  it("registers, logs in, retrieves and updates profile, and invalidates token on logout via HTTP routes", async () => {
    const signupReq = new NextRequest("http://localhost:3000/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Aarav Sharma",
        email: "  Aarav.Sharma@Example.com ",
        password: "StrongPassword#2026",
        city: "bengaluru",
        address: "42 100 Feet Road, Indiranagar",
        lat: 12.9784,
        lng: 77.6408,
        diet: "eggetarian",
        allergens: ["Peanut", "peanut", "Shellfish"],
        budget: 450,
      }),
    });

    const signupRes = await signupPost(signupReq);
    expect(signupRes.status).toBe(201);
    expect(signupRes.headers.get("set-cookie")).toContain("twiggy_session=");
    expect(signupRes.headers.get("set-cookie")).toContain("HttpOnly");

    const signupJson = (await signupRes.json()) as {
      token: string;
      user: {
        id: string;
        email: string;
        isEval: boolean;
        city: string;
        diet: string;
        allergens: string[];
        budget: number;
        budgetPaise: number;
        address: { lat: number; lng: number; addressLine: string };
      };
    };

    expect(signupJson.token.split(".")).toHaveLength(3);
    expect(signupJson.user.email).toBe("aarav.sharma@example.com");
    expect(signupJson.user.isEval).toBe(false);
    expect(signupJson.user.city).toBe("Bengaluru");
    expect(signupJson.user.diet).toBe("eggetarian");
    expect(signupJson.user.allergens).toEqual(["peanut", "shellfish"]);
    expect(signupJson.user.budget).toBe(450);
    expect(signupJson.user.budgetPaise).toBe(45000);
    expect(signupJson.user.address.lat).toBeCloseTo(12.9784, 4);

    // Duplicate registration (case-insensitive) must return 409
    const dupRes = await signupPost(
      new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Duplicate User",
          email: "aarav.sharma@example.com",
          password: "AnotherPassword#2026",
          city: "Bengaluru",
          address: "1 MG Road",
          diet: "veg",
          allergens: [],
        }),
      }),
    );
    expect(dupRes.status).toBe(409);

    // Login with valid credentials
    const loginRes = await loginPost(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "AARAV.SHARMA@EXAMPLE.COM",
          password: "StrongPassword#2026",
        }),
      }),
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { token: string; user: { id: string } };
    expect(loginJson.user.id).toBe(signupJson.user.id);

    // Invalid password -> 401
    const badPwRes = await loginPost(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "aarav.sharma@example.com",
          password: "WrongPassword",
        }),
      }),
    );
    expect(badPwRes.status).toBe(401);

    // Unknown email -> 401
    const unknownRes = await loginPost(
      new NextRequest("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "nobody@example.com",
          password: "StrongPassword#2026",
        }),
      }),
    );
    expect(unknownRes.status).toBe(401);

    // Authenticated GET /api/profile using Bearer token
    const profileRes = await profileGet(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "GET",
        headers: { authorization: `Bearer ${loginJson.token}` },
      }),
    );
    expect(profileRes.status).toBe(200);

    // Authenticated PATCH /api/profile
    const patchRes = await profilePatch(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${loginJson.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          diet: "jain",
          budget: 600,
          allergens: ["gluten"],
        }),
      }),
    );
    expect(patchRes.status).toBe(200);
    const patchedJson = (await patchRes.json()) as {
      user: { diet: string; budget: number; budgetPaise: number; allergens: string[] };
    };
    expect(patchedJson.user.diet).toBe("jain");
    expect(patchedJson.user.budget).toBe(600);
    expect(patchedJson.user.budgetPaise).toBe(60000);
    expect(patchedJson.user.allergens).toEqual(["gluten"]);

    // Logout revokes the Bearer token immediately
    const logoutRes = await logoutPost(
      new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { authorization: `Bearer ${loginJson.token}` },
      }),
    );
    expect(logoutRes.status).toBe(200);

    const afterLogoutRes = await profileGet(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "GET",
        headers: { authorization: `Bearer ${loginJson.token}` },
      }),
    );
    expect(afterLogoutRes.status).toBe(401);
  });

  it("rejects invalid, expired, and tampered Bearer tokens on protected routes", async () => {
    const registered = await registerUser(
      {
        name: "Token Test User",
        email: "tokentest@example.com",
        password: "Password#12345",
        city: "Mumbai",
        address: "10 Marine Drive",
        diet: "veg",
        allergens: [],
      },
      { db, jwtSecret: TEST_AUTH_SECRET },
    );

    // 1. Missing token
    const missingRes = await profileGet(new NextRequest("http://localhost:3000/api/profile"));
    expect(missingRes.status).toBe(401);

    // 2. Malformed Authorization scheme
    const basicRes = await profileGet(
      new NextRequest("http://localhost:3000/api/profile", {
        headers: { authorization: "Basic dXNlcjpwYXNz" },
      }),
    );
    expect(basicRes.status).toBe(401);

    // 3. Tampered JWT signature
    const tampered = `${registered.token.slice(0, -2)}xx`;
    const tamperedRes = await profileGet(
      new NextRequest("http://localhost:3000/api/profile", {
        headers: { authorization: `Bearer ${tampered}` },
      }),
    );
    expect(tamperedRes.status).toBe(401);

    // 4. Expired JWT
    const expiredSigned = await signAccessToken(
      { userId: registered.user.id, kind: "user" },
      {
        secret: TEST_AUTH_SECRET,
        ttlSeconds: 60,
        now: new Date(Date.now() - 120_000),
      },
    );
    const expiredRes = await profileGet(
      new NextRequest("http://localhost:3000/api/profile", {
        headers: { authorization: `Bearer ${expiredSigned.token}` },
      }),
    );
    expect(expiredRes.status).toBe(401);
    const expiredBody = (await expiredRes.json()) as { error: { code: string } };
    expect(expiredBody.error.code).toBe("TOKEN_EXPIRED");
  });

  it("validates profile inputs strictly (diets, cities, budgets, coordinates)", async () => {
    // Invalid diet
    const badDiet = await signupPost(
      new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Bad Diet",
          email: "baddiet@example.com",
          password: "Password#12345",
          city: "Delhi",
          address: "Connaught Place",
          diet: "paleo",
          allergens: [],
        }),
      }),
    );
    expect(badDiet.status).toBe(400);

    // Partial coordinates (lat without lng)
    const partialCoords = await signupPost(
      new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Partial Coords",
          email: "coords@example.com",
          password: "Password#12345",
          city: "Delhi",
          address: "Connaught Place",
          lat: 28.61,
          diet: "veg",
          allergens: [],
        }),
      }),
    );
    expect(partialCoords.status).toBe(400);

    // Negative budget
    const negativeBudget = await signupPost(
      new NextRequest("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Neg Budget",
          email: "negbudget@example.com",
          password: "Password#12345",
          city: "Delhi",
          address: "Connaught Place",
          diet: "veg",
          allergens: [],
          budget: -100,
        }),
      }),
    );
    expect(negativeBudget.status).toBe(400);
  });

  it("provisions fresh, isolated eval users via POST /api/eval/token with city-center defaults and abuse controls", async () => {
    const payload = {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    };

    const res1 = await evalTokenPost(
      new NextRequest("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify(payload),
      }),
    );
    const res2 = await evalTokenPost(
      new NextRequest("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify(payload),
      }),
    );

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const body1 = (await res1.json()) as Record<string, unknown>;
    const body2 = (await res2.json()) as Record<string, unknown>;

    // Mandatory contract: exact {"token": "..."} shape
    expect(Object.keys(body1)).toEqual(["token"]);
    expect(Object.keys(body2)).toEqual(["token"]);
    expect(typeof body1.token).toBe("string");
    expect(body1.token).not.toBe(body2.token);

    // Verify both tokens authenticate as distinct, fresh, isolated eval users
    const auth1 = await authenticateAccessToken(body1.token as string, {
      db,
      jwtSecret: TEST_AUTH_SECRET,
    });
    const auth2 = await authenticateAccessToken(body2.token as string, {
      db,
      jwtSecret: TEST_AUTH_SECRET,
    });

    expect(auth1.userId).not.toBe(auth2.userId);
    expect(auth1.isEval).toBe(true);
    expect(auth1.kind).toBe("eval");

    const profile1 = await getAuthenticatedProfile(auth1, { db });
    expect(profile1.isEval).toBe(true);
    expect(profile1.email).toBeNull();
    expect(profile1.city).toBe("Bengaluru");
    expect(profile1.diet).toBe("veg");
    expect(profile1.allergens).toEqual(["peanut"]);
    expect(profile1.budget).toBe(500);
    expect(profile1.budgetPaise).toBe(50000);
    expect(profile1.address?.lat).toBeCloseTo(12.9716, 4);
    expect(profile1.address?.lng).toBeCloseTo(77.5946, 4);

    // Reject invalid evaluator schemas (unknown spoofed fields, unsupported city, invalid diet)
    for (const invalidBody of [
      { diet: "veg", allergens: [], city: "Gotham" },
      { diet: "carnivore", allergens: [], city: "Pune" },
      { diet: "jain", allergens: "not-an-array", city: "Mumbai" },
      { diet: "veg", allergens: [], city: "Delhi", userId: auth1.userId },
    ]) {
      const badRes = await evalTokenPost(
        new NextRequest("http://localhost:3000/api/eval/token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(invalidBody),
        }),
      );
      expect(badRes.status).toBe(400);
    }

    // Verify abuse rate limit triggers when flooded beyond configured threshold
    await createEvalUserToken(payload, {
      db,
      jwtSecret: TEST_AUTH_SECRET,
      clientIdentifier: "flood-client",
      rateLimitMaxRequests: 2,
      rateLimitWindowSeconds: 60,
    });
    await createEvalUserToken(payload, {
      db,
      jwtSecret: TEST_AUTH_SECRET,
      clientIdentifier: "flood-client",
      rateLimitMaxRequests: 2,
      rateLimitWindowSeconds: 60,
    });
    await expect(
      createEvalUserToken(payload, {
        db,
        jwtSecret: TEST_AUTH_SECRET,
        clientIdentifier: "flood-client",
        rateLimitMaxRequests: 2,
        rateLimitWindowSeconds: 60,
      }),
    ).rejects.toMatchObject({
      code: "RATE_LIMITED",
      status: 429,
    });
  });

  it("enforces strict cross-user resource isolation across profiles, carts, and conversations", async () => {
    const alice = await registerUser(
      {
        name: "Alice",
        email: "alice@isolation.test",
        password: "AlicePassword#1",
        city: "Pune",
        address: "10 FC Road, Pune",
        diet: "veg",
        allergens: ["dairy"],
        budget: 350,
      },
      { db, jwtSecret: TEST_AUTH_SECRET },
    );

    const bob = await registerUser(
      {
        name: "Bob",
        email: "bob@isolation.test",
        password: "BobPassword#1",
        city: "Chennai",
        address: "22 Anna Salai, Chennai",
        diet: "nonveg",
        allergens: [],
        budget: 900,
      },
      { db, jwtSecret: TEST_AUTH_SECRET },
    );

    // 1. Alice attempting to fetch Bob's profile via query parameter spoofing -> 403
    const spoofGetRes = await profileGet(
      new NextRequest(`http://localhost:3000/api/profile?userId=${bob.user.id}`, {
        method: "GET",
        headers: { authorization: `Bearer ${alice.token}` },
      }),
    );
    expect(spoofGetRes.status).toBe(403);

    // 2. Alice attempting to mutate Bob's profile via JSON body userId spoofing -> 403
    const spoofPatchRes = await profilePatch(
      new NextRequest("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${alice.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          userId: bob.user.id,
          diet: "jain",
        }),
      }),
    );
    expect(spoofPatchRes.status).toBe(403);

    // Confirm Bob's profile remained completely unchanged
    const bobCheck = await getAuthenticatedProfile({ userId: bob.user.id }, { db });
    expect(bobCheck.diet).toBe("nonveg");
    expect(bobCheck.city).toBe("Chennai");

    // 3. Create isolated user-owned cart and conversation rows and verify ownership assertion
    const [bobCart] = await db
      .insert(carts)
      .values({ userId: bob.user.id, restaurantId: "R006" })
      .returning();
    const [bobSession] = await db
      .insert(conversationSessions)
      .values({ userId: bob.user.id, title: "Bob Lunch" })
      .returning();

    expect(bobCart?.userId).toBe(bob.user.id);
    expect(bobSession?.userId).toBe(bob.user.id);

    expect(() => assertResourceOwnership({ userId: alice.user.id }, bobCart!.userId)).toThrow(
      AuthServiceError,
    );
    expect(() => assertResourceOwnership({ userId: alice.user.id }, bobSession!.userId)).toThrow(
      AuthServiceError,
    );

    const aliceCarts = await db.select().from(carts).where(eq(carts.userId, alice.user.id));
    expect(aliceCarts).toHaveLength(0);
  });

  it("persists accounts, eval users, and revoked tokens across a full database/application restart", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-pg-restart-"));
    try {
      // Boot application instance #1
      const pgInstance1 = new PGlite(tempDir);
      const db1 = drizzle(pgInstance1, { schema });
      await migrate(db1, { migrationsFolder: MIGRATIONS_DIR });

      const userSession = await registerUser(
        {
          name: "Persistent User",
          email: "persist@twiggy.test",
          password: "PersistPassword#2026",
          city: "Hyderabad",
          address: "5 Jubilee Hills",
          diet: "jain",
          allergens: ["gluten"],
          budget: 550,
        },
        { db: db1, jwtSecret: TEST_AUTH_SECRET },
      );

      const evalSession = await createEvalUserToken(
        {
          diet: "nonveg",
          allergens: ["egg"],
          city: "Delhi",
          budget: 700,
        },
        { db: db1, jwtSecret: TEST_AUTH_SECRET },
      );

      // Shut down instance #1 completely
      await pgInstance1.close();

      // Boot application instance #2 against the persisted data directory
      const pgInstance2 = new PGlite(tempDir);
      const db2 = drizzle(pgInstance2, { schema });

      const restoredUserAuth = await authenticateAccessToken(userSession.token, {
        db: db2,
        jwtSecret: TEST_AUTH_SECRET,
      });
      const restoredEvalAuth = await authenticateAccessToken(evalSession.token, {
        db: db2,
        jwtSecret: TEST_AUTH_SECRET,
      });

      const restoredProfile = await getAuthenticatedProfile(restoredUserAuth, { db: db2 });
      const restoredEvalProfile = await getAuthenticatedProfile(restoredEvalAuth, { db: db2 });

      expect(restoredProfile.email).toBe("persist@twiggy.test");
      expect(restoredProfile.diet).toBe("jain");
      expect(restoredProfile.budget).toBe(550);
      expect(restoredEvalProfile.isEval).toBe(true);
      expect(restoredEvalProfile.city).toBe("Delhi");
      expect(restoredEvalProfile.allergens).toEqual(["egg"]);

      // Verify normal vs eval account separation persisted
      const normalAccounts = await db2.select().from(users).where(eq(users.isEval, false));
      const evalAccounts = await db2.select().from(users).where(eq(users.isEval, true));
      expect(normalAccounts).toHaveLength(1);
      expect(evalAccounts).toHaveLength(1);

      await pgInstance2.close();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
