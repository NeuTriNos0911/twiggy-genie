import { describe, expect, it } from "vitest";
import { buildHealthPayload } from "@/app/api/health/route";
import { getConfigSummary, parseServerEnv } from "@/lib/env";

describe("health payload", () => {
  it("reports non-configured optional services without throwing", () => {
    const summary = getConfigSummary(parseServerEnv({}));
    const payload = buildHealthPayload(summary, new Date("2026-12-22T09:00:00.000Z"));

    expect(payload).toEqual({
      status: "ok",
      service: "twiggy-genie",
      version: "0.1.0",
      phase: "phase-6-frontend-live",
      timestamp: "2026-12-22T09:00:00.000Z",
      checks: {
        env: "ok",
        database: "not_configured",
        auth: "not_configured",
        llm: {
          provider: "google",
          configured: false,
        },
      },
    });
  });

  it("reports configured flags without leaking raw secrets", () => {
    const secretDb = "postgresql://secret-user:super-secret@host/db";
    const secretAuth = "s".repeat(40);
    const secretKey = "sk-super-secret-value";
    const summary = getConfigSummary(
      parseServerEnv({
        DATABASE_URL: secretDb,
        AUTH_SECRET: secretAuth,
        LLM_PROVIDER: "openai",
        OPENAI_API_KEY: secretKey,
      }),
    );

    const payload = buildHealthPayload(summary, new Date("2026-12-22T09:00:00.000Z"));
    const serialized = JSON.stringify(payload);

    expect(payload.checks.database).toBe("configured");
    expect(payload.checks.auth).toBe("configured");
    expect(payload.checks.llm).toEqual({ provider: "openai", configured: true });
    expect(serialized).not.toContain(secretDb);
    expect(serialized).not.toContain(secretAuth);
    expect(serialized).not.toContain(secretKey);
    expect(serialized).not.toContain("super-secret");
  });
});
