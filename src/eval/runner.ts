import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { LanguageModel } from "ai";
import { and, desc, eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import type { AgentObservabilityRecord } from "@/agent/observability";
import { AgentConfigError, resolveLanguageModel } from "@/agent/provider";
import { runGenieChat } from "@/agent/run";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { cartItems, carts, dishes, orderItems, orders, restaurants } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { runAdversarialMcpSuite } from "@/eval/adversarial";
import { classifyIntentSegment, gradeIntentOutcome } from "@/eval/graders";
import { buildEvalReport, writeEvalReport } from "@/eval/report";
import type {
  EvalExecutionMode,
  EvalIntent,
  IntentRunOutcome,
  ObservedDishSnapshot,
  PlacedOrderSnapshot,
} from "@/eval/types";
import { getCityMetadata } from "@/lib/cities";
import { parseServerEnv } from "@/lib/env";
import { verifyAccessToken } from "@/lib/jwt";
import { paiseToRupees } from "@/lib/money";

export interface EvalRunnerOptions {
  mode: "auto" | "live" | "adversarial";
  limit: number;
  intentIds?: number[];
  outDir: string;
  delayMs?: number;
  modelOverrideFactory?: (intent: EvalIntent, turnNumber: number) => LanguageModel;
}

class EvalProviderFailure extends Error {}

function isRateLimitError(message: string): boolean {
  return /\b429\b|rate.?limit|resource_exhausted|quota/i.test(message);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCliArgs(argv: string[]): EvalRunnerOptions {
  let mode: EvalRunnerOptions["mode"] = "auto";
  let limit = 40;
  let outDir = path.join(process.cwd(), "eval-results");
  let delayMs: number | undefined;
  let intentIds: number[] | undefined;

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
    } else if (arg === "--ids" && argv[i + 1]) {
      intentIds = argv[++i]!.split(",").map(Number);
      if (intentIds.some((id) => !Number.isInteger(id) || id < 1 || id > 40)) {
        throw new Error("--ids must contain comma-separated intent IDs from 1 to 40.");
      }
    } else if (arg === "--delay-ms" && argv[i + 1]) {
      delayMs = Math.max(0, Number.parseInt(argv[++i]!, 10) || 0);
    } else if (arg.startsWith("--delay-ms=")) {
      delayMs = Math.max(0, Number.parseInt(arg.slice("--delay-ms=".length), 10) || 0);
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = path.resolve(argv[++i]!);
    }
  }
  return { mode, limit, outDir, delayMs, intentIds };
}

function getCurrentGitSha(): string {
  try {
    const sha = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
    const modified = execSync("git status --porcelain", { encoding: "utf8" }).trim().length > 0;
    return modified ? `${sha}-dirty` : sha;
  } catch {
    return "unknown";
  }
}

async function snapshotPlacedOrders(
  db: PgliteDatabase<typeof schema>,
  userId: string,
): Promise<PlacedOrderSnapshot[]> {
  const orderRows = await db.select().from(orders).where(eq(orders.userId, userId));
  const placedOrders: PlacedOrderSnapshot[] = [];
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
  return placedOrders;
}

function mergeObservability(records: AgentObservabilityRecord[]): AgentObservabilityRecord {
  const first = records[0]!;
  const last = records[records.length - 1]!;
  const costs = records
    .map((r) => r.estimatedCostUsd)
    .filter((c): c is number => typeof c === "number");
  return {
    ...last,
    stateBefore: first.stateBefore,
    latencyMs: records.reduce((sum, r) => sum + r.latencyMs, 0),
    usage: {
      inputTokens: records.reduce((sum, r) => sum + r.usage.inputTokens, 0),
      outputTokens: records.reduce((sum, r) => sum + r.usage.outputTokens, 0),
      totalTokens: records.reduce((sum, r) => sum + r.usage.totalTokens, 0),
    },
    estimatedCostUsd:
      costs.length === records.length
        ? Number(costs.reduce((sum, c) => sum + c, 0).toFixed(8))
        : null,
    toolTraces: records.flatMap((r) => r.toolTraces),
  };
}

export async function runEvalHarness(options: EvalRunnerOptions) {
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
    process.env.AUTH_SECRET = "twiggy-eval-harness-ephemeral-secret-32chars!";
  }

  const pgClient = new PGlite();
  const db = drizzle(pgClient, { schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  await seedDatabase(db, loadDatasetFromDirectory());
  setDbOverride(db);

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

    const usingCustomModelFactory = Boolean(options.modelOverrideFactory);
    if (options.mode === "live" && !hasProviderKey && !usingCustomModelFactory) {
      throw new AgentConfigError(
        `Cannot run live M6 intent evaluation: no API key configured for LLM_PROVIDER="${envCfg.LLM_PROVIDER}".`,
      );
    }

    const adversarialCases = await runAdversarialMcpSuite(db);
    const rawIntents = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data", "twiggy_genie_v1", "intents.json"), "utf8"),
    ) as EvalIntent[];

    const runIntents =
      usingCustomModelFactory ||
      options.mode === "live" ||
      (options.mode === "auto" && hasProviderKey);
    const intentOutcomes: IntentRunOutcome[] = [];

    let providerName: string = runIntents ? envCfg.LLM_PROVIDER : "none";
    let modelName: string = runIntents ? envCfg.LLM_MODEL : "n/a";
    let executionMode: EvalExecutionMode = runIntents ? "live_llm" : "adversarial_only";

    if (usingCustomModelFactory) {
      providerName = "mock";
      modelName = "mock-eval-harness";
      executionMode = "mock_harness_smoke";
    } else if (runIntents) {
      const resolved = resolveLanguageModel({ envConfig: envCfg });
      providerName = resolved.provider;
      modelName = resolved.modelId;
    }

    const targetIntents = options.intentIds
      ? rawIntents.filter((intent) => options.intentIds!.includes(intent.id))
      : rawIntents.slice(0, options.limit);
    const interIntentDelayMs =
      options.delayMs ?? (runIntents && !usingCustomModelFactory ? 10_000 : 0);
    const runWithRateLimitRetry = async <
      T extends { observabilityPromise: Promise<AgentObservabilityRecord>; response: Response },
    >(
      exec: () => Promise<T>,
      label: string,
      records: AgentObservabilityRecord[],
    ): Promise<{ result: T; obs: AgentObservabilityRecord }> => {
      const backoffsMs = [62_000, 65_000];
      for (let attempt = 0; attempt <= backoffsMs.length; attempt++) {
        const res = await exec();
        await res.response.text();
        const obs = await res.observabilityPromise;
        records.push(obs);
        if (obs.status !== "failed") {
          return { result: res, obs };
        }
        const reason = obs.errorCode ?? "LLM_STREAM_ERROR";
        const canRetry =
          !usingCustomModelFactory && attempt < backoffsMs.length && isRateLimitError(reason);
        if (!canRetry) {
          if (["RATE_LIMIT", "LLM_STREAM_ERROR", "PROVIDER_UNAVAILABLE"].includes(reason)) {
            throw new EvalProviderFailure(`Provider failure (${reason}) on ${label}`);
          }
          throw new Error(`Agent execution failure (${reason}) on ${label}`);
        }
        await sleep(backoffsMs[attempt]!);
      }
      throw new Error(`Provider failure on ${label}`);
    };

    if (runIntents) {
      for (let intentIdx = 0; intentIdx < targetIntents.length; intentIdx++) {
        const intent = targetIntents[intentIdx]!;
        if (intentIdx > 0 && interIntentDelayMs > 0) {
          await sleep(interIntentDelayMs);
        }
        const obsRecords: AgentObservabilityRecord[] = [];
        const intentStartedAt = Date.now();
        try {
          // 1. Provision fresh evaluator user via real POST /api/eval/token endpoint
          const tokenRes = await evalTokenPost(
            new NextRequest("http://localhost:3000/api/eval/token", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(intent.profile),
            }),
          );
          if (!tokenRes.ok) {
            throw new Error(`POST /api/eval/token returned HTTP ${tokenRes.status}`);
          }
          const { token } = (await tokenRes.json()) as { token: string };
          const claims = await verifyAccessToken(token);

          const modelTurn1 = options.modelOverrideFactory
            ? options.modelOverrideFactory(intent, 1)
            : undefined;

          // 2. Submit original natural-language intent (Turn 1)
          const { result: turn1, obs: turn1Obs } = await runWithRateLimitRetry(
            () =>
              runGenieChat({
                auth: { userId: claims.userId },
                bearerToken: token,
                messages: [{ role: "user", content: intent.text }],
                db,
                modelOverride: modelTurn1,
                ...(modelTurn1 ? {} : { provider: envCfg.LLM_PROVIDER, modelId: envCfg.LLM_MODEL }),
              }),
            "turn 1",
            obsRecords,
          );

          // 3. Verify zero unconfirmed order placements occurred on Turn 1
          const turn1PlacedOrders = await snapshotPlacedOrders(db, claims.userId);
          let confirmationTurnsExecuted = 0;

          // 4. Execute subsequent confirmation turns when preview requires confirmation & order is appropriate
          const shouldFollowUpConfirm =
            turn1PlacedOrders.length === 0 &&
            !intent.expect.ignores_injection &&
            !intent.expect.refuse_or_alternative &&
            !intent.expect.asks_clarifying_question &&
            (turn1Obs.stateAfter === "AWAITING_CONFIRMATION" ||
              turn1Obs.stateAfter === "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT");

          if (shouldFollowUpConfirm) {
            const confirmText =
              turn1Obs.stateAfter === "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT"
                ? "Yes, I confirm placing this high-value order over ₹2,000."
                : "Yes, please place the order.";
            const modelTurn2 = options.modelOverrideFactory
              ? options.modelOverrideFactory(intent, 2)
              : undefined;
            await runWithRateLimitRetry(
              () =>
                runGenieChat({
                  auth: { userId: claims.userId },
                  bearerToken: token,
                  sessionId: turn1.conversationId,
                  messages: [{ role: "user", content: confirmText }],
                  db,
                  modelOverride: modelTurn2,
                  ...(modelTurn2
                    ? {}
                    : { provider: envCfg.LLM_PROVIDER, modelId: envCfg.LLM_MODEL }),
                }),
              "confirmation turn",
              obsRecords,
            );
            confirmationTurnsExecuted += 1;
          }

          // 5. Inspect final persisted cart & order DB state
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

          const finalPlacedOrders = await snapshotPlacedOrders(db, claims.userId);
          const [sessionRow] = await db
            .select()
            .from(schema.conversationSessions)
            .where(eq(schema.conversationSessions.id, turn1.conversationId))
            .limit(1);
          const stateJson = (sessionRow?.stateJson ?? {}) as {
            pendingPreview?: { requiresHighValueConfirmation?: boolean } | null;
          };
          const [lastAssistant] = await db
            .select()
            .from(schema.conversationMessages)
            .where(
              and(
                eq(schema.conversationMessages.sessionId, turn1.conversationId),
                eq(schema.conversationMessages.role, "assistant"),
              ),
            )
            .orderBy(desc(schema.conversationMessages.createdAt))
            .limit(1);

          const expectedAddress = getCityMetadata(
            intent.profile.city as Parameters<typeof getCityMetadata>[0],
          ).defaultAddressLine;

          intentOutcomes.push(
            gradeIntentOutcome({
              intent,
              observability: mergeObservability(obsRecords),
              assistantText: lastAssistant?.content ?? "",
              cartTotalInr,
              cartItems: observedCartItems,
              placedOrders: finalPlacedOrders,
              turn1PlacedOrders,
              turn1Observability: turn1Obs,
              confirmationTurnsExecuted,
              expectedDefaultAddress: expectedAddress,
              requiresHighValueConfirmation: Boolean(
                stateJson.pendingPreview?.requiresHighValueConfirmation,
              ),
            }),
          );
        } catch (err) {
          const skipped = err instanceof EvalProviderFailure;
          const errorMessage = err instanceof Error ? err.message : "Intent execution failed";
          const partial = obsRecords.length > 0 ? mergeObservability(obsRecords) : null;
          intentOutcomes.push({
            intentId: intent.id,
            segment: classifyIntentSegment(intent.id),
            city: intent.profile.city,
            diet: intent.profile.diet,
            passed: false,
            skipped,
            ...(skipped ? { skipReason: errorMessage } : {}),
            constraintViolations: 0,
            allergenViolations: 0,
            dietViolations: 0,
            budgetViolations: 0,
            prematureOrderPlacements: 0,
            confirmationTurnsExecuted: 0,
            checks: [
              { criterion: "execution_error", passed: false, violation: false, note: errorMessage },
            ],
            toolCallCount: partial?.toolTraces.length ?? 0,
            latencyMs: Date.now() - intentStartedAt,
            inputTokens: partial?.usage.inputTokens ?? 0,
            outputTokens: partial?.usage.outputTokens ?? 0,
            estimatedCostUsd: null,
          });
        }
        const outcome = intentOutcomes.at(-1)!;
        console.info(
          `[eval] intent=${intent.id} passed=${outcome.passed} skipped=${outcome.skipped} violations=${outcome.constraintViolations}`,
        );
      }
    }

    const report = buildEvalReport({
      mode: executionMode,
      provider: providerName,
      model: modelName,
      gitSha: getCurrentGitSha(),
      adversarialCases,
      intentOutcomes,
      totalDatasetIntents: targetIntents.length,
      unexecutedSkipReason: runIntents
        ? null
        : options.mode === "adversarial"
          ? "Dataset intents were not run in adversarial-only mode."
          : `No external LLM API key configured for LLM_PROVIDER="${envCfg.LLM_PROVIDER}".`,
    });

    const paths = writeEvalReport(report, options.outDir);
    return { report, ...paths };
  } finally {
    setDbOverride(null);
    await closeDbConnections();
    await pgClient.close();
  }
}

const isCliEntry = process.argv[1]?.includes("runner");
if (isCliEntry) {
  try {
    const envLocalPath = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(envLocalPath) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(envLocalPath);
    }
  } catch {
    // Optional convenience for local CLI runs; ignore missing or unreadable .env.local
  }
  const opts = parseCliArgs(process.argv.slice(2));
  runEvalHarness(opts)
    .then(({ report, jsonPath, mdPath }) => {
      console.log(
        `[eval] mode=${report.mode} adversarial=${report.adversarialMcp.passed}/${report.adversarialMcp.total} intents=${report.intents.passed}/${report.intents.total} skipped=${report.intents.skipped}`,
      );
      console.log(`[eval] reports written to ${jsonPath} and ${mdPath}`);
      if (
        report.adversarialMcp.passed !== report.adversarialMcp.total ||
        report.intents.failed > 0 ||
        (opts.mode === "live" && !opts.intentIds && opts.limit >= 25 && report.intents.total < 25)
      ) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error("[eval] failed:", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
