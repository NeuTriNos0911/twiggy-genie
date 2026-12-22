import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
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

  it("passes all 15 deterministic adversarial /mcp hidden-test simulations", async () => {
    const cases = await runAdversarialMcpSuite(db);
    expect(cases).toHaveLength(15);
    const failed = cases.filter((c) => !c.passed);
    expect(failed).toEqual([]);
  });

  it("generates JSON + Markdown eval artifacts cleanly and refuses live mode without an API key", async () => {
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
      expect(report.adversarialMcp.passed).toBe(15);
      expect(report.adversarialMcp.total).toBe(15);
      expect(fs.existsSync(jsonPath)).toBe(true);
      expect(fs.existsSync(mdPath)).toBe(true);

      const mdContent = fs.readFileSync(mdPath, "utf8");
      expect(mdContent).toContain("15/15 (100%)");
    } finally {
      if (prevGoogle !== undefined) {
        process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevGoogle;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
