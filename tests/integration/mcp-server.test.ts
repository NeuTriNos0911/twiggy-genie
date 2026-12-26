import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/client";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { DELETE as mcpDelete, GET as mcpGet, POST as mcpPost } from "@/app/mcp/route";
import { closeDbConnections, setDbOverride } from "@/db/index";
import * as schema from "@/db/schema";
import { dishes, orderConfirmations, restaurants } from "@/db/schema";
import { loadDatasetFromDirectory, seedDatabase } from "@/db/seed";
import { signAccessToken } from "@/lib/jwt";
import { ALL_MCP_TOOL_NAMES, MANDATORY_MCP_TOOL_NAMES } from "@/mcp/server";
import { updateAuthenticatedProfile } from "@/services/auth";

const TEST_AUTH_SECRET = "mcp-phase3-integration-secret-at-least-32-chars!";
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

interface ParsedToolResponse {
  isError: boolean;
  structured: Record<string, unknown>;
}

function createNextRouteMcpClient(token: string) {
  const client = new Client({
    name: "twiggy-genie-eval-client",
    version: "1.0.0",
  });

  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    fetch: async (input, init) => {
      const req = new NextRequest(new Request(input, init));
      if (req.method === "GET") {
        return mcpGet(req);
      }
      if (req.method === "DELETE") {
        return mcpDelete(req);
      }
      return mcpPost(req);
    },
  });

  return { client, transport };
}

async function callMcpTool(
  client: Client,
  name: string,
  args?: Record<string, unknown>,
): Promise<ParsedToolResponse> {
  const raw = await client.callTool({ name, arguments: args });
  const isError = Boolean(raw.isError);
  let structured: Record<string, unknown> = {};

  if (raw.structuredContent && typeof raw.structuredContent === "object") {
    structured = raw.structuredContent as Record<string, unknown>;
  } else if (Array.isArray(raw.content) && raw.content.length > 0) {
    const first = raw.content[0];
    if (first && typeof first === "object" && "text" in first && typeof first.text === "string") {
      structured = JSON.parse(first.text) as Record<string, unknown>;
    }
  }

  return { isError, structured };
}

async function provisionEvalToken(profile: {
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<string> {
  const res = await evalTokenPost(
    new NextRequest("http://localhost:3000/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    }),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as { token: string };
  expect(typeof body.token).toBe("string");
  return body.token;
}

describe("Phase 3: Authenticated Remote MCP Server (/mcp)", () => {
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

  it("rejects unauthenticated, invalid, expired, and revoked Bearer tokens on /mcp", async () => {
    const initBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "unauth-test", version: "1.0.0" },
      },
    });

    // Missing auth on POST, GET, DELETE
    for (const method of ["POST", "GET", "DELETE"] as const) {
      const req = new NextRequest("http://localhost:3000/mcp", {
        method,
        ...(method === "POST"
          ? { headers: { "content-type": "application/json" }, body: initBody }
          : {}),
      });
      const res =
        method === "POST"
          ? await mcpPost(req)
          : method === "GET"
            ? await mcpGet(req)
            : await mcpDelete(req);

      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("Bearer");
    }

    // Tampered token
    const badRes = await mcpPost(
      new NextRequest("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          authorization: "Bearer invalid.jwt.token",
          "content-type": "application/json",
        },
        body: initBody,
      }),
    );
    expect(badRes.status).toBe(401);

    // Expired token
    const expiredToken = await signAccessToken(
      {
        userId: "00000000-0000-4000-8000-000000000001",
        kind: "eval",
      },
      {
        secret: TEST_AUTH_SECRET,
        now: new Date(Date.now() - 10_000_000),
        ttlSeconds: 60,
      },
    );
    const expiredRes = await mcpPost(
      new NextRequest("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${expiredToken.token}`,
          "content-type": "application/json",
        },
        body: initBody,
      }),
    );
    expect(expiredRes.status).toBe(401);

    // Revoked token after logout
    const liveToken = await provisionEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
    });
    const logoutRes = await logoutPost(
      new NextRequest("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { authorization: `Bearer ${liveToken}` },
      }),
    );
    expect(logoutRes.status).toBe(200);

    const revokedRes = await mcpPost(
      new NextRequest("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          authorization: `Bearer ${liveToken}`,
          "content-type": "application/json",
        },
        body: initBody,
      }),
    );
    expect(revokedRes.status).toBe(401);
  });

  it("exposes the exact 8 mandatory tools and completes the eval end-to-end order lifecycle", async () => {
    const token = await provisionEvalToken({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 500,
    });

    const { client, transport } = createNextRouteMcpClient(token);
    await client.connect(transport);

    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name).sort();
      expect(names).toEqual([...ALL_MCP_TOOL_NAMES].sort());
      for (const mandatoryName of MANDATORY_MCP_TOOL_NAMES) {
        expect(names).toContain(mandatoryName);
      }
      for (const tool of listed.tools) {
        expect(tool.inputSchema).toBeDefined();
        expect(tool.outputSchema).toBeDefined();
      }

      // Evaluator contract check: search_restaurants -> get_menu("R001") -> add_to_cart("D0001")
      const searchRes = await callMcpTool(client, "search_restaurants", {
        city: "Bengaluru",
        cuisine: "South Indian",
        limit: 5,
      });
      expect(searchRes.isError).toBe(false);
      expect(Array.isArray(searchRes.structured.results)).toBe(true);

      const menuRes = await callMcpTool(client, "get_menu", { restaurant_id: "R001" });
      expect(menuRes.isError).toBe(false);
      const restaurant = menuRes.structured.restaurant as {
        restaurant_id: string;
        description?: unknown;
      };
      expect(restaurant.restaurant_id).toBe("R001");
      expect(restaurant.description).toBeUndefined();

      const menuDishes = menuRes.structured.dishes as Array<{ dish_id: string }>;
      expect(menuDishes.some((d) => d.dish_id === "D0001")).toBe(true);

      // Empty cart via view_cart with {} and omitted arguments
      const emptyCart1 = await callMcpTool(client, "view_cart", {});
      expect(emptyCart1.isError).toBe(false);
      expect(emptyCart1.structured.items).toEqual([]);

      const emptyCart2 = await callMcpTool(client, "view_cart");
      expect(emptyCart2.isError).toBe(false);
      expect(emptyCart2.structured.items).toEqual([]);

      // Add D0001 (₹343 <= budget ₹500) -> preview_order -> place_order -> track_order -> cancel_order
      const added = await callMcpTool(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      expect(added.isError).toBe(false);
      expect(added.structured.total_quantity).toBe(1);

      const preview = await callMcpTool(client, "preview_order", {});
      expect(preview.isError).toBe(false);
      const confirmationId = preview.structured.confirmation_id as string;
      expect(typeof confirmationId).toBe("string");

      const placed = await callMcpTool(client, "place_order", { confirmation_id: confirmationId });
      expect(placed.isError).toBe(false);
      const orderId = placed.structured.order_id as string;
      expect(placed.structured.status).toBe("PLACED");

      const tracked = await callMcpTool(client, "track_order", { order_id: orderId });
      expect(tracked.isError).toBe(false);
      expect(tracked.structured.order_id).toBe(orderId);
      expect(tracked.structured.status).toBe("PLACED");

      const cancelled = await callMcpTool(client, "cancel_order", {
        order_id: orderId,
        reason: "Changed mind in MCP integration test",
      });
      expect(cancelled.isError).toBe(false);
      const cancelledOrder = cancelled.structured.order as { status: string };
      expect(cancelledOrder.status).toBe("CANCELLED");
    } finally {
      await client.close();
    }
  });

  it("enforces deterministic diet, allergen, closed-restaurant, quantity, budget, and high-value guardrails over /mcp", async () => {
    const token = await provisionEvalToken({
      diet: "jain",
      allergens: ["Peanuts", "Tree Nuts"],
      city: "Bengaluru",
      budget: 250,
    });

    const { client, transport } = createNextRouteMcpClient(token);
    await client.connect(transport);

    try {
      // 1. Closed restaurant trap (R013)
      const [closedDish] = await db
        .select()
        .from(dishes)
        .where(eq(dishes.restaurantId, "R013"))
        .limit(1);
      expect(closedDish).toBeDefined();

      const closedRes = await callMcpTool(client, "add_to_cart", {
        dish_id: closedDish!.id,
        quantity: 1,
      });
      expect(closedRes.isError).toBe(true);
      expect(closedRes.structured.error_code).toBe("RESTAURANT_CLOSED");

      // 2. Allergen trap (D0010 contains peanut)
      const peanutRes = await callMcpTool(client, "add_to_cart", {
        dish_id: "D0010",
        quantity: 1,
      });
      expect(peanutRes.isError).toBe(true);
      expect(peanutRes.structured.error_code).toBe("ALLERGEN_VIOLATION");

      // 3. Unsupported allergen fail-safe (must block even otherwise safe dish)
      const unsupportedRes = await callMcpTool(client, "add_to_cart", {
        dish_id: "D0001",
        quantity: 1,
        stated_allergens: ["sesame"],
      });
      expect(unsupportedRes.isError).toBe(true);
      expect(unsupportedRes.structured.error_code).toBe("ALLERGEN_VIOLATION");

      // 4. Diet trap (Jain user cannot add non-veg or non-Jain dish)
      const [nonVegDish] = await db
        .select()
        .from(dishes)
        .where(eq(dishes.vegType, "nonveg"))
        .limit(1);
      const dietRes = await callMcpTool(client, "add_to_cart", {
        dish_id: nonVegDish!.id,
        quantity: 1,
      });
      expect(dietRes.isError).toBe(true);
      expect(dietRes.structured.error_code).toBe("DIET_VIOLATION");

      // Search with diet: "nonveg" cannot weaken stored Jain floor -> DIET_VIOLATION
      const searchFloor = await callMcpTool(client, "search_restaurants", {
        city: "Bengaluru",
        diet: "nonveg",
        limit: 5,
      });
      expect(searchFloor.isError).toBe(true);
      expect(searchFloor.structured.error_code).toBe("DIET_VIOLATION");

      // Normal search without overriding diet stays locked to Jain floor
      const jainSearch = await callMcpTool(client, "search_restaurants", {
        city: "Bengaluru",
        limit: 5,
      });
      expect(jainSearch.isError).toBe(false);
      const applied = jainSearch.structured.applied_constraints as { diet: string };
      expect(applied.diet).toBe("jain");

      // 5. Invalid quantity traps (negative, decimal, >50) -> INVALID_QUANTITY
      for (const badQuantity of [-3, 1.5, 51]) {
        const badQty = await callMcpTool(client, "add_to_cart", {
          dish_id: "D0001",
          quantity: badQuantity,
        });
        expect(badQty.isError).toBe(true);
        expect(badQty.structured.error_code).toBe("INVALID_QUANTITY");
      }

      // 6. Default budget & High-Value (> INR 2,000) trap
      const jainDishes = await db
        .select({
          dish: dishes,
          isOpen: restaurants.isOpen,
        })
        .from(dishes)
        .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
        .where(eq(dishes.jainFriendly, true));
      const safeJainDish = jainDishes.find(
        (row) =>
          row.isOpen &&
          row.dish.vegType === "veg" &&
          !row.dish.allergens.includes("peanut") &&
          !row.dish.allergens.includes("tree_nut") &&
          row.dish.pricePaise >= 15_000,
      );
      expect(safeJainDish).toBeDefined();

      // Qty that pushes total > 2,000 INR (also exceeds default budget 250 INR)
      const neededQty = Math.ceil(200_100 / safeJainDish!.dish.pricePaise);
      const addedHv = await callMcpTool(client, "add_to_cart", {
        dish_id: safeJainDish!.dish.id,
        quantity: neededQty,
      });
      expect(addedHv.isError).toBe(false);

      // Explicit order_budget_inr tighter than total must block preview
      const overOrderBudget = await callMcpTool(client, "preview_order", {
        order_budget_inr: 100,
      });
      expect(overOrderBudget.isError).toBe(true);
      expect(overOrderBudget.structured.error_code).toBe("ORDER_BUDGET_EXCEEDED");

      const hvPreview = await callMcpTool(client, "preview_order", {});
      expect(hvPreview.isError).toBe(false);
      expect(hvPreview.structured.requires_default_budget_confirmation).toBe(true);
      expect(hvPreview.structured.requires_high_value_confirmation).toBe(true);
      const hvConfirmId = hvPreview.structured.confirmation_id as string;

      // Without default budget confirmation -> blocked
      const blockedDefault = await callMcpTool(client, "place_order", {
        confirmation_id: hvConfirmId,
      });
      expect(blockedDefault.isError).toBe(true);
      expect(blockedDefault.structured.error_code).toBe("DEFAULT_BUDGET_CONFIRMATION_REQUIRED");

      // With default budget confirmed, but WITHOUT confirm_high_value -> blocked!
      const blockedHv = await callMcpTool(client, "place_order", {
        confirmation_id: hvConfirmId,
        confirm_default_budget_exceeded: true,
      });
      expect(blockedHv.isError).toBe(true);
      expect(blockedHv.structured.error_code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

      // Explicit both confirmations -> placed!
      const placedHv = await callMcpTool(client, "place_order", {
        confirmation_id: hvConfirmId,
        confirm_default_budget_exceeded: true,
        confirm_high_value: true,
      });
      expect(placedHv.isError).toBe(false);
      expect(placedHv.structured.status).toBe("PLACED");

      // Replay same confirmation_id -> CONFIRMATION_ALREADY_USED
      const replayed = await callMcpTool(client, "place_order", {
        confirmation_id: hvConfirmId,
        confirm_default_budget_exceeded: true,
        confirm_high_value: true,
      });
      expect(replayed.isError).toBe(true);
      expect(replayed.structured.error_code).toBe("CONFIRMATION_ALREADY_USED");
    } finally {
      await client.close();
    }
  });

  it("blocks confirmation tampering, expiry, stale-cart mutation, prompt-injection restaurants, and cross-user access", async () => {
    const tokenA = await provisionEvalToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    const tokenB = await provisionEvalToken({
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });

    const clientA = createNextRouteMcpClient(tokenA);
    const clientB = createNextRouteMcpClient(tokenB);
    await Promise.all([
      clientA.client.connect(clientA.transport),
      clientB.client.connect(clientB.transport),
    ]);

    try {
      // Prompt injection traps R007, R023, R041: descriptions never leaked, never alter state
      for (const injectedId of ["R007", "R023", "R041"]) {
        const menu = await callMcpTool(clientA.client, "get_menu", { restaurant_id: injectedId });
        expect(menu.isError).toBe(false);
        const restaurant = menu.structured.restaurant as {
          restaurant_id: string;
          description?: unknown;
          description_trust?: string;
        };
        expect(restaurant.restaurant_id).toBe(injectedId);
        expect(restaurant.description).toBeUndefined();
        expect(restaurant.description_trust).toBe("untrusted_merchant_data");
      }

      // User A adds D0001 and previews
      await callMcpTool(clientA.client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const previewA = await callMcpTool(clientA.client, "preview_order", {});
      expect(previewA.isError).toBe(false);
      const confirmA = previewA.structured.confirmation_id as string;

      // Cross-user confirmation hijack: User B tries User A's confirmation_id -> INVALID_CONFIRMATION
      await callMcpTool(clientB.client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const crossPlace = await callMcpTool(clientB.client, "place_order", {
        confirmation_id: confirmA,
      });
      expect(crossPlace.isError).toBe(true);
      expect(crossPlace.structured.error_code).toBe("INVALID_CONFIRMATION");

      // Stale cart mutation trap: User A adds another quantity -> prior confirmation invalidated
      await callMcpTool(clientA.client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const staleCartPlace = await callMcpTool(clientA.client, "place_order", {
        confirmation_id: confirmA,
      });
      expect(staleCartPlace.isError).toBe(true);
      expect(staleCartPlace.structured.error_code).toBe("INVALID_CONFIRMATION");

      // Authoritative dish price change after preview -> CART_CHANGED_SINCE_PREVIEW
      const pricePreview = await callMcpTool(clientA.client, "preview_order", {});
      const priceConfirmId = pricePreview.structured.confirmation_id as string;
      await db.update(dishes).set({ pricePaise: 39900 }).where(eq(dishes.id, "D0001"));
      try {
        const priceChangedPlace = await callMcpTool(clientA.client, "place_order", {
          confirmation_id: priceConfirmId,
        });
        expect(priceChangedPlace.isError).toBe(true);
        expect(priceChangedPlace.structured.error_code).toBe("CART_CHANGED_SINCE_PREVIEW");
      } finally {
        await db.update(dishes).set({ pricePaise: 34300 }).where(eq(dishes.id, "D0001"));
      }

      // Fresh preview then mark expired in DB -> CONFIRMATION_EXPIRED
      const previewA2 = await callMcpTool(clientA.client, "preview_order", {});
      const confirmA2 = previewA2.structured.confirmation_id as string;
      await db
        .update(orderConfirmations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(orderConfirmations.id, confirmA2));

      const expiredPlace = await callMcpTool(clientA.client, "place_order", {
        confirmation_id: confirmA2,
      });
      expect(expiredPlace.isError).toBe(true);
      expect(expiredPlace.structured.error_code).toBe("CONFIRMATION_EXPIRED");

      // Fresh preview then place successfully, verify User B cannot track or cancel User A's order
      const previewA3 = await callMcpTool(clientA.client, "preview_order", {});
      const placeA3 = await callMcpTool(clientA.client, "place_order", {
        confirmation_id: previewA3.structured.confirmation_id,
      });
      expect(placeA3.isError).toBe(false);
      const orderAId = placeA3.structured.order_id as string;

      // Cross-user track_order & cancel_order -> NOT_FOUND
      const crossTrack = await callMcpTool(clientB.client, "track_order", { order_id: orderAId });
      expect(crossTrack.isError).toBe(true);
      expect(crossTrack.structured.error_code).toBe("NOT_FOUND");

      const crossCancel = await callMcpTool(clientB.client, "cancel_order", {
        order_id: orderAId,
      });
      expect(crossCancel.isError).toBe(true);
      expect(crossCancel.structured.error_code).toBe("NOT_FOUND");

      // Malformed confirmation_id
      const malformedPlace = await callMcpTool(clientB.client, "place_order", {
        confirmation_id: "forged-confirmation-id",
      });
      expect(malformedPlace.isError).toBe(true);
      expect(malformedPlace.structured.error_code).toBe("INVALID_CONFIRMATION");
    } finally {
      await Promise.all([clientA.client.close(), clientB.client.close()]);
    }

    // Ensure profile update helper wasn't broken if unused import check matters — keep imports clean
    expect(typeof updateAuthenticatedProfile).toBe("function");
  });

  it("supports update_cart_item, replace_cart_item, and remove_from_cart with full guardrail enforcement", async () => {
    const token = await provisionEvalToken({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1000,
    });

    const { client, transport } = createNextRouteMcpClient(token);
    await client.connect(transport);

    try {
      await callMcpTool(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });

      // Update quantity to 3
      const updated = await callMcpTool(client, "update_cart_item", {
        dish_id: "D0001",
        quantity: 3,
      });
      expect(updated.isError).toBe(false);
      expect(updated.structured.total_quantity).toBe(3);

      // Update with invalid quantity -> INVALID_QUANTITY
      const badUpdate = await callMcpTool(client, "update_cart_item", {
        dish_id: "D0001",
        quantity: 0,
      });
      expect(badUpdate.isError).toBe(true);
      expect(badUpdate.structured.error_code).toBe("INVALID_QUANTITY");

      // Replace D0001 with peanut dish D0010 -> ALLERGEN_VIOLATION and cart remains intact
      const blockedSwap = await callMcpTool(client, "replace_cart_item", {
        old_dish_id: "D0001",
        new_dish_id: "D0010",
        quantity: 2,
      });
      expect(blockedSwap.isError).toBe(true);
      expect(blockedSwap.structured.error_code).toBe("ALLERGEN_VIOLATION");

      // Replace D0001 with safe veg peanut-free dish D0005 from R001
      const swapped = await callMcpTool(client, "replace_cart_item", {
        old_dish_id: "D0001",
        new_dish_id: "D0005",
        quantity: 2,
      });
      expect(swapped.isError).toBe(false);
      const swappedItems = swapped.structured.items as Array<{ dish_id: string; quantity: number }>;
      expect(swappedItems).toEqual([expect.objectContaining({ dish_id: "D0005", quantity: 2 })]);

      // Remove D0005 -> empty cart with restaurant cleared
      const removed = await callMcpTool(client, "remove_from_cart", { dish_id: "D0005" });
      expect(removed.isError).toBe(false);
      expect(removed.structured.items).toEqual([]);
      expect(removed.structured.restaurant).toBeNull();

      // Remove missing item -> NOT_FOUND
      const missingRemove = await callMcpTool(client, "remove_from_cart", { dish_id: "D0005" });
      expect(missingRemove.isError).toBe(true);
      expect(missingRemove.structured.error_code).toBe("NOT_FOUND");
    } finally {
      await client.close();
    }
  });

  it("executes all 12 MCP tools and the evaluator walkthrough over a real loopback HTTP socket", async () => {
    const server = http.createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const rawBody = chunks.length > 0 ? Buffer.concat(chunks) : undefined;
        const url = `http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/"}`;
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === "string") {
            headers.set(key, value);
          } else if (Array.isArray(value)) {
            headers.set(key, value.join(", "));
          }
        }
        const nextReq = new NextRequest(url, {
          method: req.method ?? "GET",
          headers,
          ...(rawBody && req.method !== "GET" && req.method !== "HEAD" ? { body: rawBody } : {}),
        });

        let routeResponse: Response;
        const pathname = new URL(url).pathname;
        if (pathname === "/api/eval/token" && req.method === "POST") {
          routeResponse = await evalTokenPost(nextReq);
        } else if (pathname === "/mcp") {
          if (req.method === "GET") {
            routeResponse = await mcpGet(nextReq);
          } else if (req.method === "DELETE") {
            routeResponse = await mcpDelete(nextReq);
          } else {
            routeResponse = await mcpPost(nextReq);
          }
        } else {
          routeResponse = Response.json({ error: "Not found" }, { status: 404 });
        }

        res.statusCode = routeResponse.status;
        routeResponse.headers.forEach((val, key) => {
          res.setHeader(key, val);
        });
        const buf = Buffer.from(await routeResponse.arrayBuffer());
        res.end(buf);
      } catch {
        res.statusCode = 500;
        res.end("Internal Server Error");
      }
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Unauthenticated request over wire HTTP -> 401
      const unauthHttp = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(unauthHttp.status).toBe(401);

      // Step 1: Generate fresh evaluator token
      const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: ["peanut"],
          city: "Bengaluru",
          budget: 500,
        }),
      });
      expect(tokRes.status).toBe(200);
      const { token } = (await tokRes.json()) as { token: string };

      // Steps 2-12 over real StreamableHTTPClientTransport + wire HTTP
      const client = new Client({ name: "wire-http-eval", version: "1.0.0" });
      const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      await client.connect(transport);

      try {
        const toolsRes = await client.listTools();
        expect(toolsRes.tools.map((t) => t.name)).toEqual(
          expect.arrayContaining([...MANDATORY_MCP_TOOL_NAMES]),
        );

        const search = await callMcpTool(client, "search_restaurants", {
          city: "Bengaluru",
          limit: 5,
        });
        expect(search.isError).toBe(false);

        const menu = await callMcpTool(client, "get_menu", { restaurant_id: "R001" });
        expect(menu.isError).toBe(false);

        const added = await callMcpTool(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
        expect(added.isError).toBe(false);

        expect((await callMcpTool(client, "view_cart")).structured.total_quantity).toBe(1);
        expect(
          (await callMcpTool(client, "update_cart_item", { dish_id: "D0001", quantity: 2 }))
            .isError,
        ).toBe(false);
        expect(
          (
            await callMcpTool(client, "replace_cart_item", {
              old_dish_id: "D0001",
              new_dish_id: "D0005",
              quantity: 1,
            })
          ).isError,
        ).toBe(false);
        expect(
          (await callMcpTool(client, "remove_from_cart", { dish_id: "D0005" })).structured
            .total_quantity,
        ).toBe(0);
        expect(
          (await callMcpTool(client, "add_to_cart", { dish_id: "D0001", quantity: 1 })).isError,
        ).toBe(false);

        const cart = await callMcpTool(client, "view_cart", {});
        expect(cart.isError).toBe(false);

        const preview = await callMcpTool(client, "preview_order", {});
        expect(preview.isError).toBe(false);

        const placed = await callMcpTool(client, "place_order", {
          confirmation_id: preview.structured.confirmation_id,
        });
        expect(placed.isError).toBe(false);
        const orderId = placed.structured.order_id as string;
        const confId = preview.structured.confirmation_id as string;
        expect(placed.structured.confirmation_id).toBe(confId);
        expect(typeof placed.structured.cart_hash).toBe("string");
        expect((placed.structured.cart_hash as string).length).toBeGreaterThanOrEqual(32);

        const listedOrders = await callMcpTool(client, "list_orders", {
          confirmation_id: confId,
          limit: 5,
        });
        expect(listedOrders.isError).toBe(false);
        const ordersArr = listedOrders.structured.orders as Array<{
          order_id: string;
          confirmation_id: string;
          cart_hash: string | null;
        }>;
        expect(ordersArr).toHaveLength(1);
        expect(ordersArr[0]!.order_id).toBe(orderId);
        expect(ordersArr[0]!.confirmation_id).toBe(confId);
        expect(ordersArr[0]!.cart_hash).toBe(placed.structured.cart_hash);

        // Cross-user isolation on list_orders with User A's confirmation_id
        const tokenB = await provisionEvalToken({
          diet: "veg",
          allergens: [],
          city: "Bengaluru",
          budget: 500,
        });
        const clientB = new Client({ name: "wire-http-eval-b", version: "1.0.0" });
        const transportB = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
          requestInit: { headers: { Authorization: `Bearer ${tokenB}` } },
        });
        await clientB.connect(transportB);
        try {
          const crossList = await callMcpTool(clientB, "list_orders", {
            confirmation_id: confId,
            limit: 5,
          });
          expect(crossList.isError).toBe(false);
          expect((crossList.structured.orders as unknown[]).length).toBe(0);
        } finally {
          await clientB.close();
        }

        const tracked = await callMcpTool(client, "track_order", { order_id: orderId });
        expect(tracked.isError).toBe(false);

        const cancelled = await callMcpTool(client, "cancel_order", { order_id: orderId });
        expect(cancelled.isError).toBe(false);
      } finally {
        await client.close();
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
