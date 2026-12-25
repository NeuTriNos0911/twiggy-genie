import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDbConnections, getDb, getHttpDb } from "@/db/index";
import { dishes, restaurants, users } from "@/db/schema";
import {
  authenticateAccessToken,
  createEvalUserToken,
  getAuthenticatedProfile,
  logoutAccessToken,
  registerUser,
} from "@/services/auth";

const envLocalPath = path.join(process.cwd(), ".env.local");
const liveEnabled = process.env.RUN_LIVE_NEON_TESTS === "true";
if (liveEnabled && !process.env.DATABASE_URL && fs.existsSync(envLocalPath)) {
  process.loadEnvFile(envLocalPath);
}

const hasLiveNeon = liveEnabled && Boolean(process.env.DATABASE_URL && process.env.AUTH_SECRET);

describe.skipIf(!hasLiveNeon)("Live Neon PostgreSQL verification", () => {
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      const db = getDb();
      for (const id of createdUserIds) {
        await db.delete(users).where(eq(users.id, id));
      }
    }
    await closeDbConnections();
  });

  it("verifies seeded 120 restaurants and 3,000 dishes directly over Neon HTTP", async () => {
    const httpDb = getHttpDb();
    const [rCount] = await httpDb.select({ value: count() }).from(restaurants);
    const [dCount] = await httpDb.select({ value: count() }).from(dishes);
    const [d0001] = await httpDb.select().from(dishes).where(eq(dishes.id, "D0001"));

    expect(Number(rCount?.value)).toBe(120);
    expect(Number(dCount?.value)).toBe(3000);
    expect(d0001?.restaurantId).toBe("R001");
    expect(d0001?.pricePaise).toBe(34300);
  });

  it("persists registered and eval users across Neon connection restarts and cleans up", async () => {
    const uniqueEmail = `neon-verify-${crypto.randomUUID()}@twiggy.test`;
    const registered = await registerUser({
      name: "Neon Live Verify",
      email: uniqueEmail,
      password: "NeonVerifyPassword#2026",
      city: "Bengaluru",
      address: "100 Residency Road, Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 400,
    });
    createdUserIds.push(registered.user.id);

    const evalProvisioned = await createEvalUserToken({
      diet: "jain",
      allergens: ["gluten"],
      city: "Mumbai",
      budget: 500,
    });
    createdUserIds.push(evalProvisioned.userId);

    // Simulate serverless cold-start / restart by closing all cached pools and HTTP handles
    await closeDbConnections();

    const verifiedUser = await authenticateAccessToken(registered.token);
    const profile = await getAuthenticatedProfile(verifiedUser);
    expect(profile.email).toBe(uniqueEmail);
    expect(profile.budgetPaise).toBe(40000);

    const verifiedEval = await authenticateAccessToken(evalProvisioned.token);
    const evalProfile = await getAuthenticatedProfile(verifiedEval);
    expect(evalProfile.isEval).toBe(true);
    expect(evalProfile.city).toBe("Mumbai");
    expect(evalProfile.address?.lat).toBeCloseTo(19.076, 3);

    await logoutAccessToken(verifiedUser);
    await expect(authenticateAccessToken(registered.token)).rejects.toMatchObject({
      code: "TOKEN_REVOKED",
    });
  });
});
