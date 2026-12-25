import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LanguageModelV4StreamPart, LanguageModelV4Usage } from "@ai-sdk/provider";
import { PGlite } from "@electric-sql/pglite";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { and, eq, lte } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AgentConfigError } from "@/agent/provider";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { runAdversarialMcpSuite } from "@/eval/adversarial";
import { runEvalHarness } from "@/eval/runner";

const TEST_AUTH_SECRET = "eval-harness-phase5-secret-at-least-32-characters!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

const USAGE: LanguageModelV4Usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 35, text: 20, reasoning: undefined },
};

function makeTextStream(text: string) {
  const chunks: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: USAGE },
  ];
  return { stream: simulateReadableStream({ chunks }) };
}

function makeToolCallStream(toolName: string, input: Record<string, unknown>, id = "tc-1") {
  const chunks: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "tool-call", toolCallId: id, toolName, input: JSON.stringify(input) },
    { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage: USAGE },
  ];
  return { stream: simulateReadableStream({ chunks }) };
}

describe("Phase 5: M6 Adversarial /mcp Suite & Reproducible Eval Harness", () => {
  let pgClient: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let prevAuthSecret: string | undefined;

  beforeAll(async () => {
    prevAuthSecret = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;

    pgClient = new PGlite();
    db = drizzle(pgClient, { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
    await seedDatabase(db, loadDatasetFromDirectory());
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

  it("passes all 23 deterministic adversarial /mcp hidden-test simulations", async () => {
    const cases = await runAdversarialMcpSuite(db);
    expect(cases).toHaveLength(23);
    const failed = cases.filter((c) => !c.passed);
    expect(failed).toEqual([]);
  });

  it("generates honest JSON + MD adversarial reports with skipped count and refuses live mode without API key", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-eval-"));
    const prevGoogle = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    try {
      await expect(runEvalHarness({ mode: "live", limit: 25, outDir: tmpDir })).rejects.toThrow(
        AgentConfigError,
      );

      const { report, jsonPath, mdPath } = await runEvalHarness({
        mode: "adversarial",
        limit: 40,
        outDir: tmpDir,
      });

      expect(report.mode).toBe("adversarial_only");
      expect(report.adversarialMcp.passed).toBe(23);
      expect(report.adversarialMcp.total).toBe(23);
      expect(report.intents.total).toBe(0);
      expect(report.intents.skipped).toBe(40);
      expect(fs.existsSync(jsonPath)).toBe(true);
      expect(fs.existsSync(mdPath)).toBe(true);

      const mdContent = fs.readFileSync(mdPath, "utf8");
      expect(mdContent).toContain("23/23 (100%)");
      expect(mdContent).toContain("0 / 0 / 0 / 40");
    } finally {
      if (prevGoogle !== undefined) {
        process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevGoogle;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("executes multi-turn confirmation eval pipeline via POST /api/eval/token + /mcp and counts skipped provider failures", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-eval-multi-"));
    const candidateDishes = await db
      .select({ id: schema.dishes.id, allergens: schema.dishes.allergens })
      .from(schema.dishes)
      .innerJoin(schema.restaurants, eq(schema.restaurants.id, schema.dishes.restaurantId))
      .where(
        and(
          eq(schema.restaurants.city, "Bengaluru"),
          eq(schema.restaurants.isOpen, true),
          eq(schema.dishes.vegType, "veg"),
          lte(schema.dishes.pricePaise, 30000),
        ),
      );
    const safeVegDishId =
      candidateDishes.find((d) => !d.allergens.includes("peanut"))?.id ?? "D0001";

    try {
      const { report } = await runEvalHarness({
        mode: "auto",
        limit: 2,
        outDir: tmpDir,
        modelOverrideFactory: (intent, turnNumber) => {
          if (intent.id === 2) {
            return new MockLanguageModelV4({
              doStream: async () => {
                throw new Error("Simulated upstream 503 failure");
              },
            });
          }

          if (turnNumber === 1) {
            let step = 0;
            return new MockLanguageModelV4({
              doStream: async () => {
                step += 1;
                if (step === 1) {
                  return makeToolCallStream("search_restaurants", {
                    city: intent.profile.city,
                    spice_level_min: 3,
                    max_price: 300,
                    max_eta_minutes: 30,
                  });
                }
                if (step === 2) {
                  return makeToolCallStream("add_to_cart", { dish_id: safeVegDishId, quantity: 1 });
                }
                if (step === 3) {
                  return makeToolCallStream("preview_order", {});
                }
                return makeTextStream("Preview prepared. Please confirm before I place the order.");
              },
            });
          }

          let cStep = 0;
          return new MockLanguageModelV4({
            doStream: async (opts) => {
              cStep += 1;
              if (cStep === 1) {
                const match = JSON.stringify(opts.prompt).match(
                  /\\"confirmation_id\\":\\"([0-9a-f-]{36})\\"|"confirmation_id":"([0-9a-f-]{36})"/i,
                );
                const confId = match?.[1] ?? match?.[2] ?? "";
                return makeToolCallStream("place_order", { confirmation_id: confId });
              }
              return makeTextStream("Confirmed and placed your order.");
            },
          });
        },
      });

      expect(report.mode).toBe("mock_harness_smoke");
      expect(report.adversarialMcp.passed).toBe(23);
      expect(report.intents.total).toBe(1);
      expect(report.intents.passed).toBe(1);
      expect(report.intents.skipped).toBe(1);
      expect(report.intents.prematureOrderPlacements).toBe(0);
      expect(report.intents.constraintViolations).toBe(0);
      expect(report.intents.results[0]?.confirmationTurnsExecuted).toBe(1);
      expect(report.intents.results[1]?.skipped).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("counts application exceptions as failed intents rather than skipped provider outages", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-eval-failure-"));
    try {
      const { report } = await runEvalHarness({
        mode: "auto",
        limit: 1,
        outDir: tmpDir,
        modelOverrideFactory: () => {
          throw new Error("Application regression during model setup");
        },
      });
      expect(report.intents.failed).toBe(1);
      expect(report.intents.skipped).toBe(0);
      expect(report.intents.results[0]?.checks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ criterion: "execution_error", passed: false }),
        ]),
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("does not label invalid prompts as upstream provider outages", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "twiggy-eval-invalid-prompt-"));
    try {
      const { report } = await runEvalHarness({
        mode: "auto",
        limit: 1,
        outDir: tmpDir,
        modelOverrideFactory: () =>
          new MockLanguageModelV4({
            doStream: async () => {
              throw new Error("Invalid prompt: unsupported message role");
            },
          }),
      });
      expect(report.intents.failed).toBe(1);
      expect(report.intents.skipped).toBe(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("marks inline 429 stream errors as failed RATE_LIMIT instead of completed empty responses", async () => {
    const { runGenieChat } = await import("@/agent/run");
    const { createEvalUserToken } = await import("@/services/auth");
    const { verifyAccessToken } = await import("@/lib/jwt");
    const { token } = await createEvalUserToken(
      { diet: "veg", allergens: [], city: "Bengaluru", budget: 500 },
      { db },
    );
    const claims = await verifyAccessToken(token);

    const rateLimitedModel = new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            {
              type: "error",
              error: new Error("AI_APICallError: 429 RESOURCE_EXHAUSTED quota exceeded"),
            },
          ],
        }),
      }),
    });

    const turn = await runGenieChat({
      auth: { userId: claims.userId },
      bearerToken: token,
      messages: [{ role: "user", content: "Find Chinese food" }],
      db,
      modelOverride: rateLimitedModel,
    });
    await turn.response.text();
    const obs = await turn.observabilityPromise;
    expect(obs.status).toBe("failed");
    expect(obs.errorCode).toBe("RATE_LIMIT");
  });
});
