import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runGenieChat } from "@/agent/run";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { closeDbConnections, setDbOverride } from "@/db";
import * as schema from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { verifyAccessToken } from "@/lib/jwt";
import { getActiveCart } from "@/services/cart";

// Opt in explicitly: real provider calls, isolated database, no production records.
describe.skipIf(process.env.RUN_LIVE_AGENT_TESTS !== "true")(
  "Live model selection regressions",
  () => {
    let pg: PGlite;
    let db: ReturnType<typeof drizzle<typeof schema>>;
    const evidence: Array<Record<string, unknown>> = [];

    beforeAll(async () => {
      const envFile = path.join(process.cwd(), ".env.local");
      if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
      pg = new PGlite();
      db = drizzle(pg, { schema });
      setDbOverride(db);
      await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
      await seedDatabase(
        db,
        loadDatasetFromDirectory(path.join(process.cwd(), "data/twiggy_genie_v1")),
      );
    });

    afterAll(async () => {
      if (process.env.LIVE_AGENT_REPORT) {
        const report = path.resolve(process.env.LIVE_AGENT_REPORT);
        fs.mkdirSync(path.dirname(report), { recursive: true });
        fs.writeFileSync(
          report,
          JSON.stringify(
            { generatedAt: new Date().toISOString(), database: "isolated PGlite", turns: evidence },
            null,
            2,
          ) + "\n",
        );
      }
      setDbOverride(null);
      await closeDbConnections();
      await pg?.close();
    });

    for (const [label, request, selection] of [
      ["bare dish name", "Find a light South Indian breakfast under ₹250", "Rava Upma (Regular)"],
      [
        "natural choice",
        "Show me South Indian breakfast under ₹250. Don't add anything yet.",
        "I choose Rava Upma (Regular)",
      ],
      [
        "Hinglish choice",
        "Bhai 250 ke andar South Indian breakfast dikhao",
        "Rava Upma (Regular) hi chahiye",
      ],
    ]) {
      it(
        label!,
        async () => {
          const tokenRes = await evalTokenPost(
            new NextRequest("http://localhost/api/eval/token", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 5000 }),
            }),
          );
          expect(tokenRes.status).toBe(200);
          const { token } = (await tokenRes.json()) as { token: string };
          const { userId } = await verifyAccessToken(token);
          let sessionId: string | undefined;
          async function send(text: string) {
            const turn = await runGenieChat({
              auth: { userId },
              bearerToken: token,
              db,
              sessionId,
              messages: [{ role: "user", content: text }],
              maxRetries: 0,
              timeoutMs: 90_000,
            });
            sessionId = turn.conversationId;
            await turn.response.text();
            const obs = await turn.observabilityPromise;
            const [reply] = await db
              .select()
              .from(schema.conversationMessages)
              .where(
                and(
                  eq(schema.conversationMessages.sessionId, sessionId),
                  eq(schema.conversationMessages.role, "assistant"),
                ),
              )
              .orderBy(desc(schema.conversationMessages.createdAt))
              .limit(1);
            const cart = await getActiveCart({ userId }, { db });
            evidence.push({
              scenario: label,
              user: text,
              reply: reply?.content,
              provider: obs.provider,
              model: obs.model,
              status: obs.status,
              tools: obs.toolTraces.map(({ toolName, success, errorCode }) => ({
                toolName,
                success,
                errorCode,
              })),
              cart: cart.items.map(({ dishId, quantity, unitPriceInr }) => ({
                dishId,
                quantity,
                unitPriceInr,
              })),
              totalInr: cart.totalInr,
              hasActiveConfirmation: cart.hasActiveConfirmation,
            });
            expect(obs.status).toBe("completed");
            expect(obs.provider).not.toBe("mock");
            return { obs, cart, reply: reply?.content ?? "" };
          }
          const browsing = await send(request!);
          expect(browsing.cart.items).toHaveLength(0);
          expect(browsing.cart.hasActiveConfirmation).toBe(false);
          expect(
            browsing.obs.toolTraces.some(
              (trace) => trace.success && trace.toolName === "add_to_cart",
            ),
          ).toBe(false);
          expect(browsing.reply).toContain("Rava Upma");

          const selected = await send(selection!);
          expect(selected.cart.items).toMatchObject([
            { dishId: "D0009", quantity: 1, unitPriceInr: 228 },
          ]);
          expect(selected.cart.totalInr).toBe(228);
          expect(selected.cart.hasActiveConfirmation).toBe(true);
          expect(
            selected.obs.toolTraces.some(
              (trace) => trace.success && trace.toolName === "preview_order",
            ),
          ).toBe(true);
          expect(
            await db.select().from(schema.orders).where(eq(schema.orders.userId, userId)),
          ).toHaveLength(0);

          if (label === "bare dish name") {
            const confirmed = await send("Yes, place the order");
            expect(
              confirmed.obs.toolTraces.some(
                (trace) => trace.success && trace.toolName === "place_order",
              ),
            ).toBe(true);
            expect(confirmed.cart.items).toHaveLength(0);
            const tracking = await send("Track my latest order");
            expect(
              tracking.obs.toolTraces.some(
                (trace) => trace.success && trace.toolName === "track_order",
              ),
            ).toBe(true);
            const history = await send("Show my order history");
            expect(
              history.obs.toolTraces.some(
                (trace) => trace.success && trace.toolName === "list_orders",
              ),
            ).toBe(true);
            const cancelled = await send("Cancel my latest order");
            expect(
              cancelled.obs.toolTraces.some(
                (trace) => trace.success && trace.toolName === "cancel_order",
              ),
            ).toBe(true);
            expect(
              await db.select().from(schema.orders).where(eq(schema.orders.userId, userId)),
            ).toMatchObject([{ status: "CANCELLED" }]);
          }
        },
        180_000,
      );
    }
  },
);
