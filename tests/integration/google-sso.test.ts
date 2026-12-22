import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as googleCallbackGet } from "@/app/api/auth/google/callback/route";
import { GET as googleStartGet } from "@/app/api/auth/google/route";
import { GET as providersGet } from "@/app/api/auth/providers/route";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { GOOGLE_OAUTH_COOKIE_NAME } from "@/lib/google-oauth";
import { AuthServiceError, loginUser, signInOrCreateGoogleUser } from "@/services/auth";

const TEST_AUTH_SECRET = "google-sso-integration-secret-at-least-32-chars!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

describe("Google OAuth 2.0 / OIDC SSO", () => {
  let pgClient: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let prevAuthSecret: string | undefined;
  let prevClientId: string | undefined;
  let prevClientSecret: string | undefined;

  beforeAll(async () => {
    prevAuthSecret = process.env.AUTH_SECRET;
    prevClientId = process.env.GOOGLE_CLIENT_ID;
    prevClientSecret = process.env.GOOGLE_CLIENT_SECRET;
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
    if (prevAuthSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevAuthSecret;
    if (prevClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevClientId;
    if (prevClientSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevClientSecret;
  });

  it("reports provider readiness and redirects gracefully when Google credentials are absent", async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;

    const providersRes = await providersGet(
      new NextRequest("http://localhost:3000/api/auth/providers"),
    );
    expect(providersRes.status).toBe(200);
    expect(await providersRes.json()).toEqual({ google: { enabled: false } });

    const startRes = await googleStartGet(new NextRequest("http://localhost:3000/api/auth/google"));
    expect(startRes.status).toBe(302);
    expect(startRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=google_sso_not_configured",
    );
  });

  it("generates PKCE S256 redirect URL with signed HttpOnly state cookie and rejects callback state mismatch", async () => {
    process.env.GOOGLE_CLIENT_ID = "test-google-client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";

    const providersRes = await providersGet(
      new NextRequest("http://localhost:3000/api/auth/providers"),
    );
    expect(await providersRes.json()).toEqual({ google: { enabled: true } });

    const startRes = await googleStartGet(
      new NextRequest("http://localhost:3000/api/auth/google?next=/discover"),
    );
    expect(startRes.status).toBe(302);
    const location = startRes.headers.get("location") ?? "";
    const parsedUrl = new URL(location);
    expect(parsedUrl.origin).toBe("https://accounts.google.com");
    expect(parsedUrl.pathname).toBe("/o/oauth2/v2/auth");
    expect(parsedUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsedUrl.searchParams.get("scope")).toBe("openid email profile");
    expect(parsedUrl.searchParams.get("state")).toBeTruthy();

    const oauthCookie = startRes.cookies.get(GOOGLE_OAUTH_COOKIE_NAME);
    expect(oauthCookie?.httpOnly).toBe(true);
    expect(oauthCookie?.value).toBeTruthy();

    const mismatchRes = await googleCallbackGet(
      new NextRequest(
        "http://localhost:3000/api/auth/google/callback?code=fake-code&state=wrong-state",
        {
          headers: { cookie: `${GOOGLE_OAUTH_COOKIE_NAME}=${oauthCookie!.value}` },
        },
      ),
    );
    expect(mismatchRes.status).toBe(302);
    expect(mismatchRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=google_oauth_state_mismatch",
    );

    const missingCookieRes = await googleCallbackGet(
      new NextRequest("http://localhost:3000/api/auth/google/callback?code=fake-code&state=abc"),
    );
    expect(missingCookieRes.status).toBe(302);
    expect(missingCookieRes.headers.get("location")).toBe(
      "http://localhost:3000/login?error=google_oauth_state_mismatch",
    );
  });

  it("provisions SSO users idempotently, links by verified email, and blocks password login on SSO-only accounts", async () => {
    const first = await signInOrCreateGoogleUser(
      { googleSub: "google-sub-123", email: "Priya@Example.com", name: "Priya Rao" },
      { db, jwtSecret: TEST_AUTH_SECRET },
    );
    expect(first.user.email).toBe("priya@example.com");
    expect(first.user.name).toBe("Priya Rao");
    expect(first.user.city).toBe("Bengaluru");
    expect(first.user.diet).toBe("veg");
    expect(first.user.isEval).toBe(false);
    expect(first.token.length).toBeGreaterThan(20);

    const second = await signInOrCreateGoogleUser(
      { googleSub: "google-sub-123", email: "priya@example.com", name: "Priya Rao" },
      { db, jwtSecret: TEST_AUTH_SECRET },
    );
    expect(second.user.id).toBe(first.user.id);

    const bob = await signInOrCreateGoogleUser(
      { googleSub: "google-sub-456", email: "bob@example.com" },
      { db, jwtSecret: TEST_AUTH_SECRET },
    );
    expect(bob.user.id).not.toBe(first.user.id);
    expect(bob.user.name).toBe("bob");

    await expect(
      loginUser(
        { email: "priya@example.com", password: "any-password-guess" },
        { db, jwtSecret: TEST_AUTH_SECRET },
      ),
    ).rejects.toBeInstanceOf(AuthServiceError);
  });
});
