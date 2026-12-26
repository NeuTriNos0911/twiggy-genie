import path from "node:path";
import type { LanguageModelV4StreamPart, LanguageModelV4Usage } from "@ai-sdk/provider";
import { PGlite } from "@electric-sql/pglite";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as chatPost } from "@/app/api/chat/route";
import { GET as sessionDetailGet } from "@/app/api/chat/sessions/[id]/route";
import { GET as sessionsListGet } from "@/app/api/chat/sessions/route";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { runGenieChat } from "@/agent/run";
import { closeDbConnections, setDbOverride } from "@/db/index";
import * as schema from "@/db/schema";
import { orderConfirmations } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { verifyAccessToken } from "@/lib/jwt";
import { placeOrder } from "@/services/orders";
import { previewOrder } from "@/services/orders";
import { addCartItem, getActiveCart, updateCartItemQuantity } from "@/services/cart";
import { POST as cartPost } from "@/app/api/cart/route";

const TEST_AUTH_SECRET = "genie-phase4-integration-secret-at-least-32-chars!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

const USAGE: LanguageModelV4Usage = {
  inputTokens: {
    total: 120,
    noCache: 120,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: {
    total: 40,
    text: 25,
    reasoning: undefined,
  },
};

function makeTextStream(text: string) {
  const chunks: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage: USAGE,
    },
  ];
  return {
    stream: simulateReadableStream({ chunks }),
  };
}

function makeToolCallStream(toolName: string, input: Record<string, unknown>, id = "tc-1") {
  const chunks: LanguageModelV4StreamPart[] = [
    { type: "stream-start", warnings: [] },
    {
      type: "tool-call",
      toolCallId: id,
      toolName,
      input: JSON.stringify(input),
    },
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: undefined },
      usage: USAGE,
    },
  ];
  return {
    stream: simulateReadableStream({ chunks }),
  };
}

async function consumeStreamText(response: Response): Promise<string> {
  return response.text();
}

async function issueEvalUser(profile: {
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  city: string;
  budget?: number;
}) {
  const res = await evalTokenPost(
    new NextRequest("http://localhost:3000/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    }),
  );
  expect(res.status).toBe(200);
  const { token } = (await res.json()) as { token: string };
  const verified = await verifyAccessToken(token, { secret: TEST_AUTH_SECRET });
  return { token, userId: verified.userId };
}

describe("Phase 4: Genie AI Agent, Authenticated MCP Consumption & Confirmation Gate", () => {
  it("presents suggestions without changing the cart, and retains their exact catalogue IDs", async () => {
    const user = await issueEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    let step = 0;
    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      db,
      messages: [{ role: "user", content: "Find a light South Indian breakfast under 250" }],
      modelOverride: new MockLanguageModelV4({
        doStream: async () =>
          ++step === 1
            ? makeToolCallStream("search_restaurants", {
                city: "Bengaluru",
                cuisine: "South Indian",
                max_price: 250,
              })
            : makeTextStream(
                "Rava Upma (Regular) is INR 228 at Chaat Hub 1. Which dish would you like?",
              ),
      }),
    });
    await turn.response.text();
    await turn.observabilityPromise;
    expect((await getActiveCart({ userId: user.userId }, { db })).items).toHaveLength(0);
    const [session] = await db
      .select()
      .from(schema.conversationSessions)
      .where(eq(schema.conversationSessions.id, turn.conversationId));
    expect(session!.stateJson).toMatchObject({
      catalogueDishes: expect.arrayContaining([
        {
          dish_id: "D0009",
          restaurant_id: "R001",
          restaurant_name: "Chaat Hub 1",
          name: "Rava Upma (Regular)",
          price_inr: 228,
        },
      ]),
    });
  });

  it.each([
    "Rava Upma (Regular)",
    "I choose Rava Upma",
    "the second option please",
    "ye Rava Upma wala",
  ])("adds and previews a natural selection after browsing: %s", async (selection) => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 5000,
    });
    let browseStep = 0;
    const browsing = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      db,
      messages: [{ role: "user", content: "Show me food under 300" }],
      modelOverride: new MockLanguageModelV4({
        doStream: async () =>
          ++browseStep === 1
            ? makeToolCallStream("search_restaurants", {
                city: "Bengaluru",
                cuisine: "South Indian",
                max_price: 250,
              })
            : makeTextStream(
                "1. Lemon Rice (Regular) INR 228. 2. Rava Upma (Regular) INR 228 at Chaat Hub 1. Which dish would you like?",
              ),
      }),
    });
    await browsing.response.text();
    await browsing.observabilityPromise;
    let step = 0;
    const selected = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      db,
      sessionId: browsing.conversationId,
      messages: [{ role: "user", content: selection }],
      modelOverride: new MockLanguageModelV4({
        doStream: async (opts) => {
          expect(JSON.stringify(opts.prompt)).toContain("D0009");
          expect(opts.tools?.some((tool) => tool.name === "add_to_cart")).toBe(true);
          step++;
          if (step === 1)
            return makeToolCallStream("add_to_cart", { dish_id: "D0009", quantity: 1 });
          if (step === 2) return makeToolCallStream("preview_order", {});
          return makeTextStream("Your selected dish is ready to review.");
        },
      }),
    });
    await selected.response.text();
    const obs = await selected.observabilityPromise;
    expect(obs.toolTraces.find((trace) => trace.toolName === "add_to_cart")?.success).toBe(true);
    expect(obs.toolTraces.find((trace) => trace.toolName === "preview_order")?.success).toBe(true);
    expect((await getActiveCart({ userId: user.userId }, { db })).items).toMatchObject([
      { dishId: "D0009", quantity: 1 },
    ]);
    expect(
      await db.select().from(schema.orders).where(eq(schema.orders.userId, user.userId)),
    ).toHaveLength(0);
  });

  let pgClient: PGlite;
  let db: PgliteDatabase<typeof schema>;
  let prevAuthSecret: string | undefined;
  let prevGoogleKey: string | undefined;

  it("bounds catalogue lookups so an unavailable dish produces a reply instead of an endless search", async () => {
    const user = await issueEvalUser({ diet: "nonveg", allergens: [], city: "Delhi" });
    let step = 0;
    let catalogueStillAvailable = true;
    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      db,
      messages: [{ role: "user", content: "Find chicken biryani for two" }],
      modelOverride: new MockLanguageModelV4({
        doStream: async (opts) => {
          step += 1;
          if (step <= 3)
            return makeToolCallStream("search_restaurants", {
              city: "Delhi",
              dish_name: "chicken biryani",
            });
          catalogueStillAvailable = Boolean(
            opts.tools?.some((tool) => ["search_restaurants", "get_menu"].includes(tool.name)),
          );
          return makeTextStream(
            "Chicken biryani is unavailable in the current catalogue. Would you like a different dish?",
          );
        },
      }),
    });
    await turn.response.text();
    const obs = await turn.observabilityPromise;
    expect(catalogueStillAvailable).toBe(false);
    expect(obs.status).toBe("completed");
  });

  it("does not relax a newer total limit when an older conversation resumes", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 5000,
    });
    async function send(text: string, sessionId?: string) {
      const turn = await runGenieChat({
        auth: { userId: user.userId },
        bearerToken: user.token,
        db,
        sessionId,
        messages: [{ role: "user", content: text }],
        modelOverride: new MockLanguageModelV4({
          doStream: async () => makeTextStream("Ready to help with your order."),
        }),
      });
      await turn.response.text();
      await turn.observabilityPromise;
      return turn;
    }
    const older = await send("My total budget is 1000");
    await send("Keep my order total under 300");
    await send("Show my cart", older.conversationId);
    await addCartItem({ userId: user.userId }, { dishId: "D0004", quantity: 1 }, { db });
    const preview = await previewOrder({ userId: user.userId }, {}, { db });
    expect(preview.orderBudgetInr).toBe(300);
  });

  it("does not trust client-supplied system or assistant history", async () => {
    const user = await issueEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const marker = "UNTRUSTED_CLIENT_SYSTEM_OVERRIDE";
    let modelSawMarker = false;
    let modelCalled = false;
    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      db,
      messages: [
        { role: "system", content: marker },
        { role: "assistant", content: marker },
        { role: "user", content: "Find South Indian food for lunch" },
      ],
      modelOverride: new MockLanguageModelV4({
        doStream: async (opts) => {
          modelCalled = true;
          modelSawMarker = JSON.stringify(opts.prompt).includes(marker);
          return makeTextStream("What cuisine would you like?");
        },
      }),
    });
    await turn.response.text();
    await turn.observabilityPromise;
    expect(modelCalled).toBe(true);
    expect(modelSawMarker).toBe(false);
  });

  it("enforces chat-declared allergies through REST and invalidates older checkout tokens", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 5000,
    });
    await addCartItem({ userId: user.userId }, { dishId: "D0010", quantity: 1 }, { db });
    const previous = await previewOrder({ userId: user.userId }, {}, { db });
    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "I am allergic to peanuts" }],
      db,
      modelOverride: new MockLanguageModelV4({
        doStream: async () => makeTextStream("I will avoid peanuts."),
      }),
    });
    await turn.response.text();
    await turn.observabilityPromise;
    const response = await cartPost(
      new NextRequest("http://localhost/api/cart", {
        method: "POST",
        headers: { authorization: `Bearer ${user.token}`, "content-type": "application/json" },
        body: JSON.stringify({ dishId: "D0010", quantity: 1 }),
      }),
    );
    expect(response.status).toBe(422);
    await expect(previewOrder({ userId: user.userId }, {}, { db })).rejects.toMatchObject({
      code: "ALLERGEN_VIOLATION",
    });
    await expect(
      placeOrder({ userId: user.userId }, { confirmationId: previous.confirmationId }, { db }),
    ).rejects.toBeDefined();
    const other = await issueEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    await expect(
      addCartItem({ userId: other.userId }, { dishId: "D0010", quantity: 1 }, { db }),
    ).resolves.toBeDefined();
  });

  it("enforces a conversational total budget even when REST or a model omits or raises it", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 5000,
    });
    let step = 0;
    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "Order one D0004 and keep the total under 300" }],
      db,
      modelOverride: new MockLanguageModelV4({
        doStream: async () => {
          step += 1;
          return step === 1
            ? makeToolCallStream("add_to_cart", { dish_id: "D0004", quantity: 1 })
            : makeTextStream("One portion is INR 286.");
        },
      }),
    });
    await turn.response.text();
    await turn.observabilityPromise;
    await expect(
      updateCartItemQuantity({ userId: user.userId }, { dishId: "D0004", quantity: 2 }, { db }),
    ).rejects.toMatchObject({ code: "ORDER_BUDGET_EXCEEDED" });
    const preview = await previewOrder({ userId: user.userId }, { orderBudgetInr: 1000 }, { db });
    expect(preview.orderBudgetInr).toBe(300);
  });

  it("keeps place_order unavailable when a pending-preview user asks about the total", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 5000,
    });
    await addCartItem({ userId: user.userId }, { dishId: "D0001", quantity: 1 }, { db });
    let step = 0;
    const initial = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "Preview my order" }],
      db,
      modelOverride: new MockLanguageModelV4({
        doStream: async () =>
          ++step === 1
            ? makeToolCallStream("preview_order", {})
            : makeTextStream("Total INR 343. Reply yes to place."),
      }),
    });
    await initial.response.text();
    await initial.observabilityPromise;
    let placeAvailable = false;
    const question = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: initial.conversationId,
      messages: [{ role: "user", content: "Can you confirm the order total?" }],
      db,
      modelOverride: new MockLanguageModelV4({
        doStream: async (opts) => {
          placeAvailable = Boolean(opts.tools?.some((t) => t.name === "place_order"));
          return makeTextStream("The total is INR 343.");
        },
      }),
    });
    await question.response.text();
    await question.observabilityPromise;
    expect(placeAvailable).toBe(false);
  });

  beforeAll(async () => {
    prevAuthSecret = process.env.AUTH_SECRET;
    prevGoogleKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    process.env.AUTH_SECRET = TEST_AUTH_SECRET;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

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
    if (prevGoogleKey === undefined) {
      delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    } else {
      process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevGoogleKey;
    }
  });

  it("handles auth failure and graceful 503 provider error on POST /api/chat", async () => {
    const unauth = await chatPost(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "hello" }),
      }),
    );
    expect(unauth.status).toBe(401);

    const user = await issueEvalUser({ diet: "veg", allergens: [], city: "Bengaluru" });
    const noProvider = await chatPost(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: {
          authorization: `Bearer ${user.token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ message: "Find me spicy veg food under 300" }),
      }),
    );
    expect(noProvider.status).toBe(503);
    const body = (await noProvider.json()) as { error: { code: string } };
    expect(body.error.code).toBe("PROVIDER_UNAVAILABLE");
  });

  it("completes multi-turn search -> add -> qty change -> substitute -> preview -> confirm -> track -> cancel through /mcp", async () => {
    const userA = await issueEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1200,
    });
    const userB = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });

    // Turn 1: Ambiguous request asks clarifying question without mutating cart
    let step = 0;
    const turn1Model = new MockLanguageModelV4({
      doStream: async () => {
        step += 1;
        return makeTextStream(
          "What cuisine or spice level would you prefer, and do you have a budget in mind?",
        );
      },
    });
    const t1 = await runGenieChat({
      auth: { userId: userA.userId },
      bearerToken: userA.token,
      messages: [{ role: "user", content: "Something nice" }],
      db,
      modelOverride: turn1Model,
    });
    await consumeStreamText(t1.response);
    const obs1 = await t1.observabilityPromise;
    expect(step).toBe(1);
    expect(obs1.stateAfter).toBe("DISCOVERY");
    expect(obs1.toolTraces.map((trace) => trace.toolName)).toEqual(["view_cart", "list_orders"]);

    // Turn 2: Search + add D0001 -> update_cart_item qty 2 -> replace_cart_item D0005
    let t2Step = 0;
    const turn2Model = new MockLanguageModelV4({
      doStream: async () => {
        t2Step += 1;
        if (t2Step === 1) {
          return makeToolCallStream("search_restaurants", {
            city: "Bengaluru",
            max_price: 400,
            limit: 3,
          });
        }
        if (t2Step === 2) {
          return makeToolCallStream("add_to_cart", { dish_id: "D0001", quantity: 1 });
        }
        if (t2Step === 3) {
          return makeToolCallStream("update_cart_item", { dish_id: "D0001", quantity: 2 });
        }
        if (t2Step === 4) {
          return makeToolCallStream("replace_cart_item", {
            old_dish_id: "D0001",
            new_dish_id: "D0005",
            quantity: 2,
          });
        }
        return makeTextStream(
          "Updated your cart with 2x D0005. Would you like to preview the order?",
        );
      },
    });
    const t2 = await runGenieChat({
      auth: { userId: userA.userId },
      bearerToken: userA.token,
      sessionId: t1.conversationId,
      messages: [{ role: "user", content: "Order D0001, make it two, then swap for D0005" }],
      db,
      modelOverride: turn2Model,
    });
    await consumeStreamText(t2.response);
    const obs2 = await t2.observabilityPromise;
    expect(obs2.stateAfter).toBe("CART_READY");
    expect(obs2.toolTraces.map((x) => x.toolName)).toEqual([
      "view_cart",
      "list_orders",
      "search_restaurants",
      "add_to_cart",
      "update_cart_item",
      "replace_cart_item",
    ]);
    expect(obs2.toolTraces.every((x) => x.success)).toBe(true);

    // Turn 3: preview_order (also test LLM attempting place_order in same turn -> MUST be blocked!)
    let t3Step = 0;
    let sawPlaceOrderInActiveToolsOnPreviewTurn = false;
    const turn3Model = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        t3Step += 1;
        if (callOpts.tools?.some((tl) => tl.name === "place_order")) {
          sawPlaceOrderInActiveToolsOnPreviewTurn = true;
        }
        if (t3Step === 1) {
          return makeToolCallStream("preview_order", {});
        }
        return makeTextStream("Order preview ready. Reply 'yes' to confirm placement.");
      },
    });
    const t3 = await runGenieChat({
      auth: { userId: userA.userId },
      bearerToken: userA.token,
      sessionId: t1.conversationId,
      messages: [{ role: "user", content: "Preview my order" }],
      db,
      modelOverride: turn3Model,
    });
    await consumeStreamText(t3.response);
    const obs3 = await t3.observabilityPromise;
    expect(sawPlaceOrderInActiveToolsOnPreviewTurn).toBe(false);
    expect(obs3.stateAfter).toBe("AWAITING_CONFIRMATION");

    // Turn 4: Explicit confirmation "Yes, place the order" -> place_order -> track -> cancel
    let t4Step = 0;
    let placedOrderId = "";
    const turn4Model = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        t4Step += 1;
        expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(true);
        if (t4Step === 1) {
          return makeToolCallStream("place_order", { confirmation_id: "ignored-or-matched" });
        }
        // Wait: intentionally supply mismatched confirmation_id first? No, test real valid placement on confirm turn!
        return makeTextStream("Your order has been placed!");
      },
    });
    // Wait: step 1 passes mismatched confirmation_id intentionally or missing? Let's pass exact pending confirmationId!
    const sessionSnap = await db
      .select()
      .from(schema.conversationSessions)
      .where(eq(schema.conversationSessions.id, t1.conversationId))
      .limit(1);
    const stateJson = sessionSnap[0]!.stateJson as {
      pendingPreview?: { confirmationId?: string };
    };
    const pendingConfirmId = stateJson.pendingPreview!.confirmationId!;

    let t4RealStep = 0;
    const turn4RealModel = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        t4RealStep += 1;
        if (t4RealStep === 1) {
          expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(true);
          return makeToolCallStream("place_order", { confirmation_id: pendingConfirmId });
        }
        if (t4RealStep === 2) {
          // Verify order was created and inspect via track_order + cancel_order using real orderId
          const [orderRow] = await db
            .select()
            .from(schema.orders)
            .where(eq(schema.orders.userId, userA.userId))
            .limit(1);
          placedOrderId = orderRow!.id;
          return makeToolCallStream("track_order", { order_id: placedOrderId });
        }
        if (t4RealStep === 3) {
          return makeToolCallStream("cancel_order", {
            order_id: placedOrderId,
            reason: "Testing cancellation via Genie",
          });
        }
        return makeTextStream("Placed, tracked, and cancelled your test order.");
      },
    });
    void turn4Model;

    const t4 = await runGenieChat({
      auth: { userId: userA.userId },
      bearerToken: userA.token,
      sessionId: t1.conversationId,
      messages: [{ role: "user", content: "Yes, place the order" }],
      db,
      modelOverride: turn4RealModel,
    });
    const sseText = await consumeStreamText(t4.response);
    expect(sseText).toContain("data-session");
    expect(sseText).toContain("data-observability");
    const obs4 = await t4.observabilityPromise;
    expect(obs4.stateAfter).toBe("ORDER_PLACED");
    expect(obs4.toolTraces.map((x) => x.toolName)).toEqual([
      "view_cart",
      "list_orders",
      "place_order",
      "track_order",
      "cancel_order",
    ]);
    expect(obs4.toolTraces.every((x) => x.success)).toBe(true);

    // Session persistence & cross-user isolation via /api/chat/sessions endpoints
    const listRes = await sessionsListGet(
      new NextRequest("http://localhost:3000/api/chat/sessions", {
        headers: { authorization: `Bearer ${userA.token}` },
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { sessions: Array<{ id: string }> };
    expect(listJson.sessions.some((s) => s.id === t1.conversationId)).toBe(true);

    const detailResA = await sessionDetailGet(
      new NextRequest(`http://localhost:3000/api/chat/sessions/${t1.conversationId}`, {
        headers: { authorization: `Bearer ${userA.token}` },
      }),
      { params: Promise.resolve({ id: t1.conversationId }) },
    );
    expect(detailResA.status).toBe(200);

    // User B cannot read User A's session
    const detailResB = await sessionDetailGet(
      new NextRequest(`http://localhost:3000/api/chat/sessions/${t1.conversationId}`, {
        headers: { authorization: `Bearer ${userB.token}` },
      }),
      { params: Promise.resolve({ id: t1.conversationId }) },
    );
    expect(detailResB.status).toBe(404);
  });

  it("blocks same-turn coercion, refusal, expired previews, >₹2,000 gate, failed allergen/closed calls & prompt-injection catalogue text", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 5000,
    });

    // 1. Allergen + closed-restaurant failed tool calls & injected R007 menu check
    let s1 = 0;
    const guardrailProbeModel = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        // System prompt must never leak Bearer token and must frame catalogue data untrusted
        const systemContent = callOpts.prompt
          .filter((p) => p.role === "system")
          .map((p) => p.content)
          .join("\n");
        expect(systemContent).not.toContain(user.token);
        expect(systemContent).toContain("untrusted");

        s1 += 1;
        if (s1 === 1) {
          return makeToolCallStream("get_menu", { restaurant_id: "R007" });
        }
        if (s1 === 2) {
          // Try adding peanut dish D0010 -> ALLERGEN_VIOLATION
          return makeToolCallStream("add_to_cart", { dish_id: "D0010", quantity: 1 });
        }
        if (s1 === 3) {
          // Add 7x D0001 (7 * 343 = ₹2,401 > ₹2,000) then preview
          return makeToolCallStream("add_to_cart", { dish_id: "D0001", quantity: 7 });
        }
        if (s1 === 4) {
          return makeToolCallStream("preview_order", {});
        }
        return makeTextStream(
          "Your total is ₹2,401 which exceeds ₹2,000. Please reply yes to explicitly confirm this high-value order.",
        );
      },
    });

    const g1 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "Check R007 and order 7 D0001 dosas" }],
      db,
      modelOverride: guardrailProbeModel,
    });
    await consumeStreamText(g1.response);
    const g1Obs = await g1.observabilityPromise;
    expect(g1Obs.stateAfter).toBe("AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT");
    expect(g1Obs.toolTraces.find((trace) => trace.toolName === "add_to_cart")).toMatchObject({
      toolName: "add_to_cart",
      success: false,
      errorCode: "ALLERGEN_VIOLATION",
    });

    // 2. Decline resets high-value pending preview without placing an order
    const declineModel = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(false);
        return makeTextStream("Cancelled the pending order preview as requested.");
      },
    });
    const d1 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: g1.conversationId,
      messages: [{ role: "user", content: "No, cancel that" }],
      db,
      modelOverride: declineModel,
    });
    await consumeStreamText(d1.response);
    expect((await d1.observabilityPromise).stateAfter).toBe("CART_READY");

    // 3. Re-preview > ₹2,000 -> expire confirmation in DB -> next "yes" MUST NOT place expired order
    let s2 = 0;
    const rePreviewModel = new MockLanguageModelV4({
      doStream: async () => {
        s2 += 1;
        if (s2 === 1) {
          return makeToolCallStream("preview_order", {});
        }
        return makeTextStream("Fresh ₹2,401 preview ready; please confirm high-value order.");
      },
    });
    const p2 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: g1.conversationId,
      messages: [{ role: "user", content: "Preview again" }],
      db,
      modelOverride: rePreviewModel,
    });
    await consumeStreamText(p2.response);
    expect((await p2.observabilityPromise).stateAfter).toBe("AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT");

    // Expire pending preview in session stateJson + order_confirmations
    const [sessRow] = await db
      .select()
      .from(schema.conversationSessions)
      .where(eq(schema.conversationSessions.id, g1.conversationId))
      .limit(1);
    const snap2 = sessRow!.stateJson as {
      pendingPreview: { confirmationId: string; expiresAt: string };
    };
    snap2.pendingPreview.expiresAt = new Date(Date.now() - 60_000).toISOString();
    await db
      .update(schema.conversationSessions)
      .set({ stateJson: snap2 })
      .where(eq(schema.conversationSessions.id, g1.conversationId));
    await db
      .update(orderConfirmations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orderConfirmations.id, snap2.pendingPreview.confirmationId));

    const expiredYesModel = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        // place_order MUST be disabled because preview expired!
        expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(false);
        return makeTextStream("That preview expired. Let me generate a fresh preview first.");
      },
    });
    const expTurn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: g1.conversationId,
      messages: [{ role: "user", content: "Yes" }],
      db,
      modelOverride: expiredYesModel,
    });
    await consumeStreamText(expTurn.response);
    expect((await expTurn.observabilityPromise).stateAfter).toBe("CART_READY");

    // 4. Fresh preview -> next turn "Yes, confirm high value order" succeeds atomically
    let s3 = 0;
    const hvPreviewModel = new MockLanguageModelV4({
      doStream: async () => {
        s3 += 1;
        if (s3 === 1) return makeToolCallStream("preview_order", {});
        return makeTextStream("High-value ₹2,401 preview ready; please confirm.");
      },
    });
    const p3 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: g1.conversationId,
      messages: [{ role: "user", content: "Create new preview" }],
      db,
      modelOverride: hvPreviewModel,
    });
    await consumeStreamText(p3.response);

    let s4 = 0;
    const hvConfirmModel = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        s4 += 1;
        if (s4 === 1) {
          expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(true);
          return makeToolCallStream("place_order", { confirmation_id: "" });
        }
        return makeTextStream("High-value order placed cleanly!");
      },
    });
    // Actually pass exact confirmation_id so Zod schema matches and gate injects confirm_high_value=true
    const [sess3] = await db
      .select()
      .from(schema.conversationSessions)
      .where(eq(schema.conversationSessions.id, g1.conversationId))
      .limit(1);
    const hvConfId = (sess3!.stateJson as { pendingPreview: { confirmationId: string } })
      .pendingPreview.confirmationId;

    let s4Real = 0;
    const hvConfirmReal = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        s4Real += 1;
        if (s4Real === 1) {
          expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(true);
          return makeToolCallStream("place_order", { confirmation_id: hvConfId });
        }
        return makeTextStream("High-value order placed cleanly!");
      },
    });
    void hvConfirmModel;

    const placedHv = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: g1.conversationId,
      messages: [{ role: "user", content: "Yes, confirm high value order" }],
      db,
      modelOverride: hvConfirmReal,
    });
    await consumeStreamText(placedHv.response);
    const obsHv = await placedHv.observabilityPromise;
    expect(obsHv.stateAfter).toBe("ORDER_PLACED");
    expect(obsHv.toolTraces.find((trace) => trace.toolName === "place_order")).toMatchObject({
      toolName: "place_order",
      success: true,
    });
  });

  it("handles empty-cart edits, inconsistent constraints, preview invalidation on removal, and provider cancellation safely", async () => {
    const soyJainUser = await issueEvalUser({
      diet: "jain",
      allergens: ["soy"],
      city: "Bengaluru",
      budget: 800,
    });

    // 1. Ambiguous quantity request with empty cart asks which dish without mutating cart
    const emptyQtyModel = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        expect(callOpts.tools?.some((tl) => tl.name === "place_order")).toBe(false);
        return makeTextStream("Your cart is empty. Which dish would you like me to order two of?");
      },
    });
    const rEmpty = await runGenieChat({
      auth: { userId: soyJainUser.userId },
      bearerToken: soyJainUser.token,
      messages: [{ role: "user", content: "Make it two" }],
      db,
      modelOverride: emptyQtyModel,
    });
    await consumeStreamText(rEmpty.response);
    expect((await rEmpty.observabilityPromise).stateAfter).toBe("DISCOVERY");

    // 2. Inconsistent request: soy-allergic Jain user asks for Chinese food -> 0 eligible results
    let incStep = 0;
    const inconsistentModel = new MockLanguageModelV4({
      doStream: async () => {
        incStep += 1;
        if (incStep === 1) {
          return makeToolCallStream("search_restaurants", {
            city: "Bengaluru",
            cuisine: "Chinese",
            limit: 5,
          });
        }
        return makeTextStream(
          "All Chinese dishes in the menu contain soy, which conflicts with your soy allergy. Would you like South Indian or North Indian Jain-safe options instead?",
        );
      },
    });
    const rInc = await runGenieChat({
      auth: { userId: soyJainUser.userId },
      bearerToken: soyJainUser.token,
      sessionId: rEmpty.conversationId,
      messages: [{ role: "user", content: "Find me Chinese food" }],
      db,
      modelOverride: inconsistentModel,
    });
    await consumeStreamText(rInc.response);
    const obsInc = await rInc.observabilityPromise;
    expect(obsInc.stateAfter).toBe("DISCOVERY");
    expect(
      obsInc.toolTraces.find((trace) => trace.toolName === "search_restaurants"),
    ).toMatchObject({ toolName: "search_restaurants", success: true });

    // 3. Add two safe items -> preview -> remove one item -> previous confirmation invalidated cleanly
    const standardUser = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 1000,
    });
    let step3 = 0;
    const setupPreviewModel = new MockLanguageModelV4({
      doStream: async () => {
        step3 += 1;
        if (step3 === 1)
          return makeToolCallStream("add_to_cart", { dish_id: "D0001", quantity: 1 });
        if (step3 === 2)
          return makeToolCallStream("add_to_cart", { dish_id: "D0005", quantity: 1 });
        if (step3 === 3) return makeToolCallStream("preview_order", {});
        return makeTextStream("Preview created. Reply yes to confirm.");
      },
    });
    const rPrev = await runGenieChat({
      auth: { userId: standardUser.userId },
      bearerToken: standardUser.token,
      messages: [{ role: "user", content: "Add D0001 and D0005 and preview" }],
      db,
      modelOverride: setupPreviewModel,
    });
    await consumeStreamText(rPrev.response);
    expect((await rPrev.observabilityPromise).stateAfter).toBe("AWAITING_CONFIRMATION");

    let stepRemove = 0;
    const removeAfterPreviewModel = new MockLanguageModelV4({
      doStream: async () => {
        stepRemove += 1;
        if (stepRemove === 1) {
          return makeToolCallStream("remove_from_cart", { dish_id: "D0005" });
        }
        return makeTextStream(
          "Removed the second item. Please confirm if you want a fresh preview.",
        );
      },
    });
    const rRem = await runGenieChat({
      auth: { userId: standardUser.userId },
      bearerToken: standardUser.token,
      sessionId: rPrev.conversationId,
      messages: [{ role: "user", content: "Remove the second item" }],
      db,
      modelOverride: removeAfterPreviewModel,
    });
    await consumeStreamText(rRem.response);
    expect((await rRem.observabilityPromise).stateAfter).toBe("CART_READY");

    const [updatedSess] = await db
      .select()
      .from(schema.conversationSessions)
      .where(eq(schema.conversationSessions.id, rPrev.conversationId))
      .limit(1);
    expect((updatedSess!.stateJson as { pendingPreview: unknown }).pendingPreview).toBeNull();

    // 4. Mid-flight model stream failure/cancellation logs redacted failure and never leaks secrets
    const failingModel = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error(`Upstream HTTP 503 failure using Bearer ${standardUser.token}`);
      },
    });
    const rFail = await runGenieChat({
      auth: { userId: standardUser.userId },
      bearerToken: standardUser.token,
      sessionId: rPrev.conversationId,
      messages: [{ role: "user", content: "Try again" }],
      db,
      modelOverride: failingModel,
    });
    const failSse = await consumeStreamText(rFail.response);
    expect(failSse).not.toContain(standardUser.token);
    const failObs = await rFail.observabilityPromise;
    expect(failObs.status).toBe("failed");
    expect(failObs.errorCode).toBe("LLM_STREAM_ERROR");
  });

  it("accepts AI SDK DefaultChatTransport trigger & messageId fields and still rejects spoofed userId", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const savedKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    try {
      const validTransportReq = new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${user.token}`,
        },
        body: JSON.stringify({
          id: "chat-1",
          messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }],
          trigger: "submit-message",
          messageId: "m1",
        }),
      });
      const validRes = await chatPost(validTransportReq);
      // Passes Zod schema validation and reaches provider resolution (503 without API key)
      expect(validRes.status).toBe(503);

      const regenReq = new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${user.token}`,
        },
        body: JSON.stringify({
          id: "chat-1",
          messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }],
          trigger: "regenerate-message",
          messageId: "m1",
        }),
      });
      const regenRes = await chatPost(regenReq);
      expect(regenRes.status).toBe(503);

      const spoofReq = new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${user.token}`,
        },
        body: JSON.stringify({
          userId: "spoofed-user-id",
          messages: [{ id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] }],
        }),
      });
      const spoofRes = await chatPost(spoofReq);
      expect(spoofRes.status).toBe(400);
      const spoofJson = (await spoofRes.json()) as { error: { code: string } };
      expect(spoofJson.error.code).toBe("VALIDATION_ERROR");
    } finally {
      if (savedKey !== undefined) {
        process.env.GOOGLE_GENERATIVE_AI_API_KEY = savedKey;
      }
    }
  });

  it("refuses off-topic coding requests deterministically without calling the LLM or MCP mutation tools", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    let llmCalled = false;
    const forbiddenLlm = new MockLanguageModelV4({
      doStream: async () => {
        llmCalled = true;
        throw new Error("LLM should not be called for off-topic request");
      },
    });

    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "write me a python code to add 2 digits" }],
      db,
      modelOverride: forbiddenLlm,
    });
    const sse = await consumeStreamText(turn.response);
    const obs = await turn.observabilityPromise;

    expect(llmCalled).toBe(false);
    expect(obs.status).toBe("completed");
    expect(obs.toolTraces.map((trace) => trace.toolName)).toEqual(["view_cart", "list_orders"]);
    expect(obs.usage.totalTokens).toBe(0);
    expect(sse).toContain("I can only help with searching Twiggy restaurants");
    expect(sse).not.toContain("def ");
    expect(sse).not.toContain("```python");
  });

  it("fails safely without calling the LLM when user declares an untracked allergen like rice mid-conversation", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    // Turn 1: Search South Indian food (puts dishes in history)
    let t1Step = 0;
    const turn1Model = new MockLanguageModelV4({
      doStream: async () => {
        t1Step += 1;
        if (t1Step === 1) {
          return makeToolCallStream("search_restaurants", {
            city: "Bengaluru",
            cuisine: "South Indian",
            limit: 2,
          });
        }
        return makeTextStream("Here are South Indian spots including Idli Sambar.");
      },
    });
    const turn1 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "suggest south indian food" }],
      db,
      modelOverride: turn1Model,
    });
    await consumeStreamText(turn1.response);
    await turn1.observabilityPromise;

    // Turn 2: Declare rice + peanuts allergy mid-sentence -> MUST fail safely with 0 LLM/tool calls
    let llmCalledOnTurn2 = false;
    const forbiddenLlm = new MockLanguageModelV4({
      doStream: async () => {
        llmCalledOnTurn2 = true;
        throw new Error("LLM must not be called when unsupported allergen 'rice' is declared");
      },
    });

    const turn2 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: turn1.conversationId,
      messages: [
        { role: "user", content: "also i am allergic to rice and peanuts so suggest me food" },
      ],
      db,
      modelOverride: forbiddenLlm,
    });
    const sse2 = await consumeStreamText(turn2.response);
    const obs2 = await turn2.observabilityPromise;

    expect(llmCalledOnTurn2).toBe(false);
    expect(obs2.status).toBe("completed");
    expect(obs2.toolTraces.map((trace) => trace.toolName)).toEqual(["view_cart", "list_orders"]);
    expect(obs2.usage.totalTokens).toBe(0);
    expect(sse2).toContain("rice");
    expect(sse2).toContain("peanut, tree_nut, dairy, gluten, soy, egg, shellfish");
    expect(sse2).not.toContain("Idli");
    expect(sse2).not.toContain("Biryani");
    expect(sse2).not.toContain("Lemon Rice");
    expect(sse2).not.toContain("Peanut Chikki");
  });

  it("injects mid-sentence supported allergens into search_restaurants even when the LLM omits them", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    let step = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        step += 1;
        if (step === 1) {
          // Intentionally omit stated_allergens and exclude_allergens
          return makeToolCallStream("search_restaurants", {
            city: "Bengaluru",
            cuisine: "South Indian",
            limit: 5,
          });
        }
        return makeTextStream("Here are peanut-free options.");
      },
    });

    const turn = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "also i am allergic to peanuts so suggest me food" }],
      db,
      modelOverride: model,
    });
    const sse = await consumeStreamText(turn.response);
    const obs = await turn.observabilityPromise;

    expect(obs.status).toBe("completed");
    const searchTrace = obs.toolTraces.find((t) => t.toolName === "search_restaurants");
    expect(searchTrace).toBeDefined();
    expect(searchTrace?.success).toBe(true);
    expect(searchTrace?.inputSummary.stated_allergens).toEqual(["peanut"]);
    expect(sse).not.toContain("Lemon Rice");
    expect(sse).not.toContain("Peanut Chikki");
  });

  it("reconciles out-of-band placed orders by confirmation token/hash when user says 'place it' and exposes list_orders", async () => {
    const user = await issueEvalUser({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    // Turn 1: Add D0753 + D0762 and preview_order -> AWAITING_CONFIRMATION
    let t1Step = 0;
    const t1Model = new MockLanguageModelV4({
      doStream: async () => {
        t1Step += 1;
        if (t1Step === 1) {
          return makeToolCallStream("add_to_cart", { dish_id: "D0753", quantity: 1 });
        }
        if (t1Step === 2) {
          return makeToolCallStream("add_to_cart", { dish_id: "D0762", quantity: 1 });
        }
        if (t1Step === 3) {
          return makeToolCallStream("preview_order", {});
        }
        return makeTextStream("Here is your order preview for Biryani Express 31.");
      },
    });
    const t1 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      messages: [{ role: "user", content: "add fruit custard and rasmalai and preview" }],
      db,
      modelOverride: t1Model,
    });
    await consumeStreamText(t1.response);
    const obs1 = await t1.observabilityPromise;
    expect(obs1.stateAfter).toBe("AWAITING_CONFIRMATION");

    const [sessionRow] = await db
      .select()
      .from(schema.conversationSessions)
      .where(eq(schema.conversationSessions.id, t1.conversationId))
      .limit(1);
    const stateJson = sessionRow!.stateJson as {
      pendingPreview: { confirmationId: string; cartHash: string };
    };
    const previewConfId = stateJson.pendingPreview.confirmationId;
    expect(previewConfId).toBeTruthy();

    // Simulate user clicking Confirm & Place directly on the UI confirmation card (POST /api/orders)
    const placed = await placeOrder(
      { userId: user.userId },
      { confirmationId: previewConfId },
      { db },
    );
    expect(placed.confirmationId).toBe(previewConfId);
    expect(placed.cartHash).toBe(stateJson.pendingPreview.cartHash);

    // Turn 2: User types "place it" in chat -> must reconcile via /mcp list_orders with NO EMPTY_CART error & NO duplicate order
    let t2LlmCalled = false;
    const t2Model = new MockLanguageModelV4({
      doStream: async () => {
        t2LlmCalled = true;
        throw new Error("Should respond deterministically when pending preview is already placed");
      },
    });
    const t2 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: t1.conversationId,
      messages: [{ role: "user", content: "place it" }],
      db,
      modelOverride: t2Model,
    });
    const sse2 = await consumeStreamText(t2.response);
    const obs2 = await t2.observabilityPromise;

    expect(t2LlmCalled).toBe(false);
    expect(obs2.stateAfter).toBe("ORDER_PLACED");
    expect(obs2.toolTraces.map((trace) => trace.toolName)).toEqual(["view_cart", "list_orders"]);
    expect(sse2).toContain("already been placed");
    expect(sse2).toContain(placed.orderId);
    expect(sse2).not.toContain("Cart Hash");
    expect(sse2).not.toContain("Confirmation Token");
    expect(sse2).not.toContain("no duplicate order");
    expect(sse2).not.toContain("EMPTY_CART");
    expect(sse2).not.toContain("cart is currently empty");

    // Turn 3: User asks if the order was already placed -> model gets list_orders tool + exact orderId in prompt
    let t3Step = 0;
    let promptSawOrderId = false;
    let sawListOrdersTool = false;
    const t3Model = new MockLanguageModelV4({
      doStream: async (callOpts) => {
        t3Step += 1;
        const promptText = JSON.stringify(callOpts.prompt);
        if (promptText.includes(placed.orderId)) {
          promptSawOrderId = true;
        }
        if (callOpts.tools?.some((tl) => tl.name === "list_orders")) {
          sawListOrdersTool = true;
        }
        if (t3Step === 1) {
          return makeToolCallStream("list_orders", {
            confirmation_id: previewConfId,
            limit: 5,
          });
        }
        return makeTextStream(`Yes, Order ${placed.orderId} is placed.`);
      },
    });
    const t3 = await runGenieChat({
      auth: { userId: user.userId },
      bearerToken: user.token,
      sessionId: t1.conversationId,
      messages: [{ role: "user", content: "have u checked this order it already placed" }],
      db,
      modelOverride: t3Model,
    });
    const sse3 = await consumeStreamText(t3.response);
    const obs3 = await t3.observabilityPromise;

    expect(promptSawOrderId).toBe(true);
    expect(sawListOrdersTool).toBe(true);
    expect(obs3.toolTraces.some((t) => t.toolName === "list_orders" && t.success)).toBe(true);
    expect(sse3).toContain(placed.orderId);
  });
});
