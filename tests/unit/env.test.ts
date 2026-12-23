import { describe, expect, it } from "vitest";
import { getConfigSummary, parseClientEnv, parseServerEnv } from "@/lib/env";

describe("environment validation", () => {
  it("applies safe Phase 0 defaults when optional values are omitted", () => {
    const parsed = parseServerEnv({});
    expect(parsed.NODE_ENV).toBe("development");
    expect(parsed.LLM_PROVIDER).toBe("google");
    expect(parsed.LLM_MODEL).toBe("gemini-3.5-flash-lite");
    expect(parsed.CONFIRMATION_TTL_SECONDS).toBe(300);
    expect(parsed.ORDER_HIGH_VALUE_THRESHOLD_INR).toBe(2000);
    expect(parsed.EVAL_ENABLED).toBe("true");
    expect(parsed.DATABASE_URL).toBeUndefined();
    expect(parsed.AUTH_SECRET).toBeUndefined();
  });

  it("treats empty strings as undefined", () => {
    const parsed = parseServerEnv({
      DATABASE_URL: "",
      AUTH_SECRET: "",
      GOOGLE_GENERATIVE_AI_API_KEY: "",
      LLM_PROVIDER: "",
    });
    expect(parsed.DATABASE_URL).toBeUndefined();
    expect(parsed.AUTH_SECRET).toBeUndefined();
    expect(parsed.GOOGLE_GENERATIVE_AI_API_KEY).toBeUndefined();
    expect(parsed.LLM_PROVIDER).toBe("google");
  });

  it("accepts a valid postgresql URL and strong secret", () => {
    const parsed = parseServerEnv({
      DATABASE_URL: "postgresql://user:pass@ep-demo.neon.tech/twiggy?sslmode=require",
      AUTH_SECRET: "a".repeat(32),
      LLM_PROVIDER: "groq",
      GROQ_API_KEY: "gsk_test_placeholder",
      CONFIRMATION_TTL_SECONDS: "600",
    });
    expect(parsed.DATABASE_URL).toContain("postgresql://");
    expect(parsed.CONFIRMATION_TTL_SECONDS).toBe(600);
    expect(getConfigSummary(parsed)).toEqual({
      databaseConfigured: true,
      authSecretConfigured: true,
      llmProvider: "groq",
      llmModel: "gemini-3.5-flash-lite",
      llmApiKeyConfigured: true,
      confirmationTtlSeconds: 600,
      highValueThresholdInr: 2000,
      evalEnabled: true,
    });
  });

  it("rejects non-postgres DATABASE_URL values", () => {
    expect(() =>
      parseServerEnv({
        DATABASE_URL: "https://example.com/not-postgres",
      }),
    ).toThrow(/postgres/i);
  });

  it("rejects AUTH_SECRET shorter than 32 characters", () => {
    expect(() =>
      parseServerEnv({
        AUTH_SECRET: "too-short",
      }),
    ).toThrow(/32 characters/i);
  });

  it("rejects unsupported LLM_PROVIDER values", () => {
    expect(() =>
      parseServerEnv({
        LLM_PROVIDER: "invalid-provider",
      }),
    ).toThrow();
  });

  it("rejects out-of-range CONFIRMATION_TTL_SECONDS", () => {
    expect(() => parseServerEnv({ CONFIRMATION_TTL_SECONDS: "10" })).toThrow();
    expect(() => parseServerEnv({ CONFIRMATION_TTL_SECONDS: "9999" })).toThrow();
  });

  it("validates client env defaults and rejects invalid app URLs", () => {
    const defaults = parseClientEnv({});
    expect(defaults.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
    expect(defaults.NEXT_PUBLIC_APP_NAME).toBe("Twiggy Genie");
    expect(() => parseClientEnv({ NEXT_PUBLIC_APP_URL: "not-a-url" })).toThrow();
  });
});
