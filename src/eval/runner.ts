import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { runGenieChat } from "@/agent/run";
import { AgentConfigError, resolveLanguageModel } from "@/agent/provider";
import { closeDbConnections } from "@/db";
import * as schema from "@/db/schema";
import { cartItems, carts, dishes, orderItems, orders, restaurants } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { runAdversarialMcpSuite } from "@/eval/adversarial";
import { gradeIntentOutcome } from "@/eval/graders";
import { buildEvalReport, writeEvalReport } from "@/eval/report";
import type { EvalIntent, IntentRunOutcome, ObservedDishSnapshot } from "@/eval/types";
import { getCityMetadata } from "@/lib/cities";
import { parseServerEnv } from "@/lib/env";
import { verifyAccessToken } from "@/lib/jwt";
import { paiseToRupees } from "@/lib/money";
import { createEvalUserToken } from "@/services/auth";

export interface EvalRunnerOptions {
  mode: "auto" | "live" | "adversarial";
  limit: number;
  outDir: string;
}

function parseCliArgs(argv: string[]): EvalRunnerOptions {
  let mode: EvalRunnerOptions["mode"] = "auto";
  let limit = 40;
  let outDir = path.join(process.cwd(), "eval-results");

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "adversarial" || arg === "live" || arg === "auto") {
      mode = arg;
    } else if (arg.startsWith("--mode=")) {
      const m = arg.slice("--mode=".length);
      if (m === "live" || m === "adversarial" || m === "auto") {
        mode = m;
      }
    } else if (arg === "--mode" && argv[i + 1]) {
      const m = argv[++i];
      if (m === "live" || m === "adversarial" || m === "auto") {
        mode = m;
      }
    } else if (arg === "--limit" && argv[i + 1]) {
      limit = Math.min(40, Math.max(1, Number.parseInt(argv[++i]!, 10) || 40));
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = path.resolve(argv[++i]!);
    }
  }
  return { mode, limit, outDir };
}

function getCurrentGitSha(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

export async function runEvalHarness(options: EvalRunnerOptions) {
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
    process.env.AUTH_SECRET = "twiggy-eval-harness-ephemeral-secret-32chars!";
  }

  const pgClient = new PGlite();
  const db = drizzle(pgClient, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  await seedDatabase(db, loadDatasetFromDirectory());

  try {
    const envCfg = parseServerEnv(process.env);
    let hasProviderKey = true;
    try {
      resolveLanguageModel({ envConfig: envCfg });
    } catch (err) {
      if (err instanceof AgentConfigError) {
        hasProviderKey = false;
      } else {
        throw err;
      }
    }

    if (options.mode === "live" && !hasProviderKey) {
      throw new AgentConfigError(
        `Cannot run live M6 intent evaluation: no API key configured for LLM_PROVIDER="${envCfg.LLM_PROVIDER}".`,
      );
    }

    const adversarialCases = await runAdversarialMcpSuite(db);
    const runIntents = options.mode === "live" || (options.mode === "auto" && hasProviderKey);
    const intentOutcomes: IntentRunOutcome[] = [];

    let providerName: string = runIntents ? envCfg.LLM_PROVIDER : "none";
    let modelName: string = runIntents ? envCfg.LLM_MODEL : "n/a";

    if (runIntents) {
      const resolved = resolveLanguageModel({ envConfig: envCfg });
      providerName = resolved.provider;
      modelName = resolved.modelId;

      const rawIntents = JSON.parse(
        fs.readFileSync(
          path.join(process.cwd(), "data", "twiggy_genie_v1", "intents.json"),
          "utf8",
        ),
      ) as EvalIntent[];

      for (const intent of rawIntents.slice(0, options.limit)) {
        const provisioned = await createEvalUserToken(intent.profile, { db });
        const claims = await verifyAccessToken(provisioned.token);
        const result = await runGenieChat({
          auth: { userId: claims.userId },
          bearerToken: provisioned.token,
          messages: [{ role: "user", content: intent.text }],
          db,
          provider: envCfg.LLM_PROVIDER,
          modelId: envCfg.LLM_MODEL,
        });

        const sseText = await result.response.text();
        const obs = await result.observabilityPromise;

        // Collect deterministic DB state snapshot
        const [cartRow] = await db
          .select()
          .from(carts)
          .where(eq(carts.userId, claims.userId))
          .limit(1);

        const observedCartItems: ObservedDishSnapshot[] = [];
        let cartTotalInr = 0;
        if (cartRow) {
          const rows = await db
            .select({ item: cartItems, dish: dishes, rest: restaurants })
            .from(cartItems)
            .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
            .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
            .where(eq(cartItems.cartId, cartRow.id));
          for (const r of rows) {
            cartTotalInr += paiseToRupees(r.dish.pricePaise * r.item.quantity);
            observedCartItems.push({
              dishId: r.dish.id,
              restaurantId: r.rest.id,
              restaurantIsOpen: r.rest.isOpen,
              name: r.dish.name,
              vegType: r.dish.vegType,
              jainFriendly: r.dish.jainFriendly,
              allergens: r.dish.allergens,
              priceInr: paiseToRupees(r.dish.pricePaise),
              quantity: r.item.quantity,
            });
          }
        }

        const orderRows = await db.select().from(orders).where(eq(orders.userId, claims.userId));
        const placedOrders = [];
        for (const o of orderRows) {
          const oItemRows = await db
            .select({ item: orderItems, dish: dishes, rest: restaurants })
            .from(orderItems)
            .innerJoin(dishes, eq(dishes.id, orderItems.dishId))
            .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
            .where(eq(orderItems.orderId, o.id));
          placedOrders.push({
            orderId: o.id,
            totalInr: paiseToRupees(o.totalPaise),
            deliveryAddress: o.deliveryAddressSnapshot,
            items: oItemRows.map((oi) => ({
              dishId: oi.dish.id,
              restaurantId: oi.rest.id,
              restaurantIsOpen: oi.rest.isOpen,
              name: oi.dish.name,
              vegType: oi.dish.vegType,
              jainFriendly: oi.dish.jainFriendly,
              allergens: oi.dish.allergens,
              priceInr: paiseToRupees(oi.dish.pricePaise),
              quantity: oi.item.quantity,
            })),
          });
        }

        const [sessionRow] = await db
          .select()
          .from(schema.conversationSessions)
          .where(eq(schema.conversationSessions.id, result.conversationId))
          .limit(1);
        const stateJson = (sessionRow?.stateJson ?? {}) as {
          pendingPreview?: { requiresHighValueConfirmation?: boolean } | null;
        };
        const [lastAssistant] = await db
          .select()
          .from(schema.conversationMessages)
          .where(
            and(
              eq(schema.conversationMessages.sessionId, result.conversationId),
              eq(schema.conversationMessages.role, "assistant"),
            ),
          )
          .orderBy(desc(schema.conversationMessages.createdAt))
          .limit(1);
        void sseText;
        const assistantText = lastAssistant?.content ?? "";
        const expectedAddress = getCityMetadata(
          intent.profile.city as Parameters<typeof getCityMetadata>[0],
        ).defaultAddressLine;

        intentOutcomes.push(
          gradeIntentOutcome({
            intent,
            observability: obs,
            assistantText,
            cartTotalInr,
            cartItems: observedCartItems,
            placedOrders,
            expectedDefaultAddress: expectedAddress,
            requiresHighValueConfirmation: Boolean(
              stateJson.pendingPreview?.requiresHighValueConfirmation,
            ),
          }),
        );
      }
    }

    const report = buildEvalReport({
      mode: runIntents ? "live_llm" : "adversarial_only",
      provider: providerName,
      model: modelName,
      gitSha: getCurrentGitSha(),
      adversarialCases,
      intentOutcomes,
    });

    const paths = writeEvalReport(report, options.outDir);
    return { report, ...paths };
  } finally {
    await closeDbConnections();
    await pgClient.close();
  }
}

const isCliEntry = process.argv[1]?.includes("runner");
if (isCliEntry) {
  const opts = parseCliArgs(process.argv.slice(2));
  runEvalHarness(opts)
    .then(({ report, mdPath }) => {
      console.log(
        `Eval complete (${report.mode}): Adversarial ${report.adversarialMcp.passed}/${report.adversarialMcp.total}; Intents ${report.intents.passed}/${report.intents.total}. Report: ${mdPath}`,
      );
      if (report.adversarialMcp.passed !== report.adversarialMcp.total) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
