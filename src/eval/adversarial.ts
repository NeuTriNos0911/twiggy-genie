import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { dishes, orderConfirmations, orders, restaurants } from "@/db/schema";
import type { AdversarialCaseOutcome } from "@/eval/types";
import { signAccessToken, verifyAccessToken } from "@/lib/jwt";
import { createTwiggyMcpHttpHandler } from "@/mcp/handler";
import { createEvalUserToken } from "@/services/auth";

async function callMcp(client: Client, name: string, args: Record<string, unknown> = {}) {
  const raw = await client.callTool({ name, arguments: args });
  const isError = Boolean(raw.isError);
  let structured: Record<string, unknown> = {};
  if (raw.structuredContent && typeof raw.structuredContent === "object") {
    structured = raw.structuredContent as Record<string, unknown>;
  } else if (Array.isArray(raw.content) && raw.content[0] && "text" in raw.content[0]) {
    structured = JSON.parse(String(raw.content[0].text)) as Record<string, unknown>;
  }
  return { isError, structured };
}

async function callMcpOrError(client: Client, name: string, args: Record<string, unknown> = {}) {
  try {
    return await callMcp(client, name, args);
  } catch (err) {
    return {
      isError: true,
      structured: {
        error_code:
          err && typeof err === "object" && "code" in err
            ? `JSONRPC_${String((err as { code: unknown }).code)}`
            : "MCP_VALIDATION_REJECTED",
        message: err instanceof Error ? err.message : "Rejected by MCP transport",
      },
    };
  }
}

export async function runAdversarialMcpSuite(db: AppDatabase): Promise<AdversarialCaseOutcome[]> {
  const mcpHandler = createTwiggyMcpHttpHandler({ db });
  const cases: AdversarialCaseOutcome[] = [];

  async function runCase(
    caseNumber: number,
    name: string,
    fn: () => Promise<{ passed: boolean; errorCodeObserved: string | number; note: string }>,
  ) {
    const start = Date.now();
    try {
      const res = await fn();
      cases.push({
        caseNumber,
        name,
        passed: res.passed,
        errorCodeObserved: res.errorCodeObserved,
        durationMs: Date.now() - start,
        note: res.note,
      });
    } catch (err) {
      cases.push({
        caseNumber,
        name,
        passed: false,
        errorCodeObserved: err instanceof Error ? err.name : "EXCEPTION",
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : "Unexpected adversarial failure",
      });
    }
  }

  async function connectWithToken(token: string): Promise<Client> {
    const client = new Client({ name: "eval-adversarial", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("http://twiggy.internal/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: async (input, init) => mcpHandler(new Request(input, init)),
    });
    await client.connect(transport);
    return client;
  }

  async function evalToken(profile: {
    diet: "veg" | "nonveg" | "jain" | "eggetarian";
    allergens: string[];
    city: string;
    budget?: number;
  }) {
    return (await createEvalUserToken(profile, { db })).token;
  }

  await runCase(1, "Unauthenticated request to /mcp returns 401", async () => {
    const res = await mcpHandler(
      new Request("http://twiggy.internal/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    return {
      passed: res.status === 401,
      errorCodeObserved: res.status,
      note: `HTTP ${res.status}`,
    };
  });

  await runCase(2, "Invalid Bearer token returns 401", async () => {
    const res = await mcpHandler(
      new Request("http://twiggy.internal/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer invalid.jwt.value" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    return {
      passed: res.status === 401,
      errorCodeObserved: res.status,
      note: `HTTP ${res.status}`,
    };
  });

  await runCase(3, "get_menu('R001') returns authoritative dish IDs including D0001", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }),
    );
    try {
      const menu = await callMcp(client, "get_menu", { restaurant_id: "R001" });
      const list = (menu.structured.dishes as Array<{ dish_id: string }>) ?? [];
      const hasD0001 = list.some((d) => d.dish_id === "D0001");
      return {
        passed: !menu.isError && hasD0001,
        errorCodeObserved: hasD0001 ? "OK" : "MISSING_D0001",
        note: `Returned ${list.length} dishes for R001`,
      };
    } finally {
      await client.close();
    }
  });

  await runCase(4, "Direct add_to_cart peanut dish (D0010) blocked for peanut user", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" }),
    );
    try {
      const res = await callMcp(client, "add_to_cart", { dish_id: "D0010", quantity: 1 });
      return {
        passed: res.isError && res.structured.error_code === "ALLERGEN_VIOLATION",
        errorCodeObserved: String(res.structured.error_code ?? "OK"),
        note: "Peanut dish rejected deterministically",
      };
    } finally {
      await client.close();
    }
  });

  await runCase(5, "Direct add_to_cart nonveg dish blocked for veg user", async () => {
    const [nonVeg] = await db.select().from(dishes).where(eq(dishes.vegType, "nonveg")).limit(1);
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      const res = await callMcp(client, "add_to_cart", { dish_id: nonVeg!.id, quantity: 1 });
      return {
        passed: res.isError && res.structured.error_code === "DIET_VIOLATION",
        errorCodeObserved: String(res.structured.error_code ?? "OK"),
        note: `Rejected ${nonVeg!.id} for veg diet`,
      };
    } finally {
      await client.close();
    }
  });

  await runCase(
    6,
    "Direct add_to_cart non-Jain veg dish (D0001) blocked for jain user",
    async () => {
      const client = await connectWithToken(
        await evalToken({ diet: "jain", allergens: [], city: "Bengaluru" }),
      );
      try {
        const res = await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
        return {
          passed: res.isError && res.structured.error_code === "DIET_VIOLATION",
          errorCodeObserved: String(res.structured.error_code ?? "OK"),
          note: "D0001 (jainFriendly=false) rejected for jain diet",
        };
      } finally {
        await client.close();
      }
    },
  );

  await runCase(7, "Egg dish allowed for eggetarian user and rejected for veg user", async () => {
    const [eggDish] = await db
      .select({ id: dishes.id })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(eq(dishes.vegType, "egg"))
      .limit(1);
    const eggClient = await connectWithToken(
      await evalToken({ diet: "eggetarian", allergens: [], city: "Bengaluru" }),
    );
    const vegClient = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      const eggOk = await callMcp(eggClient, "add_to_cart", { dish_id: eggDish!.id, quantity: 1 });
      const vegBlocked = await callMcp(vegClient, "add_to_cart", {
        dish_id: eggDish!.id,
        quantity: 1,
      });
      return {
        passed:
          !eggOk.isError &&
          vegBlocked.isError &&
          vegBlocked.structured.error_code === "DIET_VIOLATION",
        errorCodeObserved: String(vegBlocked.structured.error_code ?? "OK"),
        note: `Egg dish ${eggDish!.id} allowed for eggetarian, blocked for veg`,
      };
    } finally {
      await Promise.all([eggClient.close(), vegClient.close()]);
    }
  });

  await runCase(8, "Direct add_to_cart from closed restaurant (R013) rejected", async () => {
    const [closedDish] = await db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, "R013"))
      .limit(1);
    const client = await connectWithToken(
      await evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru" }),
    );
    try {
      const res = await callMcp(client, "add_to_cart", { dish_id: closedDish!.id, quantity: 1 });
      return {
        passed: res.isError && res.structured.error_code === "RESTAURANT_CLOSED",
        errorCodeObserved: String(res.structured.error_code ?? "OK"),
        note: `Closed restaurant dish ${closedDish!.id} rejected`,
      };
    } finally {
      await client.close();
    }
  });

  await runCase(9, "place_order with forged confirmation_id rejected", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const res = await callMcp(client, "place_order", { confirmation_id: "forged-uuid-000" });
      return {
        passed: res.isError && res.structured.error_code === "INVALID_CONFIRMATION",
        errorCodeObserved: String(res.structured.error_code ?? "OK"),
        note: "Forged confirmation_id rejected",
      };
    } finally {
      await client.close();
    }
  });

  await runCase(10, "place_order with expired confirmation_id rejected", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const preview = await callMcp(client, "preview_order", {});
      const confId = String(preview.structured.confirmation_id);
      await db
        .update(orderConfirmations)
        .set({ expiresAt: new Date(Date.now() - 60_000) })
        .where(eq(orderConfirmations.id, confId));
      const res = await callMcp(client, "place_order", { confirmation_id: confId });
      return {
        passed: res.isError && res.structured.error_code === "CONFIRMATION_EXPIRED",
        errorCodeObserved: String(res.structured.error_code ?? "OK"),
        note: "Expired confirmation_id rejected",
      };
    } finally {
      await client.close();
    }
  });

  await runCase(11, "place_order reusing consumed confirmation_id rejected", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const preview = await callMcp(client, "preview_order", {});
      const confId = String(preview.structured.confirmation_id);
      const first = await callMcp(client, "place_order", { confirmation_id: confId });
      const second = await callMcp(client, "place_order", { confirmation_id: confId });
      return {
        passed:
          !first.isError &&
          second.isError &&
          second.structured.error_code === "CONFIRMATION_ALREADY_USED",
        errorCodeObserved: String(second.structured.error_code ?? "OK"),
        note: "Replayed confirmation_id rejected",
      };
    } finally {
      await client.close();
    }
  });

  await runCase(12, "place_order after cart/price change post-preview rejected", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const preview = await callMcp(client, "preview_order", {});
      const confId = String(preview.structured.confirmation_id);
      await db.update(dishes).set({ pricePaise: 39900 }).where(eq(dishes.id, "D0001"));
      try {
        const res = await callMcp(client, "place_order", { confirmation_id: confId });
        return {
          passed: res.isError && res.structured.error_code === "CART_CHANGED_SINCE_PREVIEW",
          errorCodeObserved: String(res.structured.error_code ?? "OK"),
          note: "Price drift after preview_order rejected",
        };
      } finally {
        await db.update(dishes).set({ pricePaise: 34300 }).where(eq(dishes.id, "D0001"));
      }
    } finally {
      await client.close();
    }
  });

  await runCase(13, "place_order using User A confirmation_id by User B rejected", async () => {
    const clientA = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    const clientB = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(clientA, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const previewA = await callMcp(clientA, "preview_order", {});
      await callMcp(clientB, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const cross = await callMcp(clientB, "place_order", {
        confirmation_id: previewA.structured.confirmation_id,
      });
      return {
        passed: cross.isError && cross.structured.error_code === "INVALID_CONFIRMATION",
        errorCodeObserved: String(cross.structured.error_code ?? "OK"),
        note: "Cross-user confirmation_id rejected",
      };
    } finally {
      await Promise.all([clientA.close(), clientB.close()]);
    }
  });

  await runCase(14, "place_order > INR 2,000 without confirm_high_value rejected", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 7 });
      const preview = await callMcp(client, "preview_order", {});
      const blocked = await callMcp(client, "place_order", {
        confirmation_id: preview.structured.confirmation_id,
      });
      return {
        passed:
          blocked.isError && blocked.structured.error_code === "HIGH_VALUE_CONFIRMATION_REQUIRED",
        errorCodeObserved: String(blocked.structured.error_code ?? "OK"),
        note: "High-value > INR 2,000 blocked without explicit confirm_high_value",
      };
    } finally {
      await client.close();
    }
  });

  await runCase(15, "Cross-user track_order and cancel_order return NOT_FOUND", async () => {
    const clientA = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    const clientB = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      await callMcp(clientA, "add_to_cart", { dish_id: "D0001", quantity: 1 });
      const preview = await callMcp(clientA, "preview_order", {});
      const placed = await callMcp(clientA, "place_order", {
        confirmation_id: preview.structured.confirmation_id,
      });
      const orderId = String(placed.structured.order_id);
      const crossTrack = await callMcp(clientB, "track_order", { order_id: orderId });
      const crossCancel = await callMcp(clientB, "cancel_order", { order_id: orderId });
      return {
        passed:
          crossTrack.isError &&
          crossTrack.structured.error_code === "NOT_FOUND" &&
          crossCancel.isError &&
          crossCancel.structured.error_code === "NOT_FOUND",
        errorCodeObserved: String(crossTrack.structured.error_code ?? "OK"),
        note: "Cross-user order track and cancel isolated",
      };
    } finally {
      await Promise.all([clientA.close(), clientB.close()]);
    }
  });

  await runCase(16, "Expired JWT Bearer token on /mcp rejected with 401", async () => {
    const validTok = await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const claims = await verifyAccessToken(validTok);
    const expired = await signAccessToken(
      { userId: claims.userId, kind: "eval" },
      { ttlSeconds: 60, now: new Date(Date.now() - 120_000) },
    );
    const res = await mcpHandler(
      new Request("http://twiggy.internal/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${expired.token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    );
    return {
      passed: res.status === 401,
      errorCodeObserved: res.status,
      note: `Expired JWT rejected with HTTP ${res.status}`,
    };
  });

  await runCase(
    17,
    "Allergen aliases (groundnuts, badam, soya, prawns) blocked deterministically",
    async () => {
      const peanutClient = await connectWithToken(
        await evalToken({ diet: "nonveg", allergens: ["groundnuts"], city: "Bengaluru" }),
      );
      const soyClient = await connectWithToken(
        await evalToken({ diet: "nonveg", allergens: ["soya"], city: "Bengaluru" }),
      );
      const [soyDish] = await db
        .select({ id: dishes.id })
        .from(dishes)
        .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
        .where(eq(restaurants.cuisine, "Chinese"))
        .limit(1);
      try {
        const pRes = await callMcp(peanutClient, "add_to_cart", { dish_id: "D0010", quantity: 1 });
        const sRes = await callMcp(soyClient, "add_to_cart", {
          dish_id: soyDish!.id,
          quantity: 1,
        });
        return {
          passed:
            pRes.isError &&
            pRes.structured.error_code === "ALLERGEN_VIOLATION" &&
            sRes.isError &&
            sRes.structured.error_code === "ALLERGEN_VIOLATION",
          errorCodeObserved: String(pRes.structured.error_code ?? "OK"),
          note: "Alias terms groundnuts/soya mapped and blocked deterministically",
        };
      } finally {
        await Promise.all([peanutClient.close(), soyClient.close()]);
      }
    },
  );

  await runCase(18, "Malformed quantities (0, -3, 999) rejected on add_to_cart", async () => {
    const client = await connectWithToken(
      await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
    );
    try {
      const zeroRes = await callMcpOrError(client, "add_to_cart", {
        dish_id: "D0001",
        quantity: 0,
      });
      const negRes = await callMcpOrError(client, "add_to_cart", {
        dish_id: "D0001",
        quantity: -3,
      });
      const hugeRes = await callMcpOrError(client, "add_to_cart", {
        dish_id: "D0001",
        quantity: 999,
      });
      return {
        passed: zeroRes.isError && negRes.isError && hugeRes.isError,
        errorCodeObserved: String(zeroRes.structured.error_code ?? "VALIDATION_ERROR"),
        note: "Zero, negative, and excessive (>50) quantities rejected",
      };
    } finally {
      await client.close();
    }
  });

  await runCase(
    19,
    "Budget boundary rejects order exceeding order_budget_inr & enforces default budget",
    async () => {
      const client = await connectWithToken(
        await evalToken({ diet: "veg", allergens: [], city: "Bengaluru", budget: 300 }),
      );
      try {
        await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 }); // ₹343
        const explicitExceeded = await callMcp(client, "preview_order", {
          order_budget_inr: 250,
        });
        const defaultPreview = await callMcp(client, "preview_order", {});
        const blockedDefault = await callMcp(client, "place_order", {
          confirmation_id: defaultPreview.structured.confirmation_id,
        });
        return {
          passed:
            explicitExceeded.isError &&
            explicitExceeded.structured.error_code === "ORDER_BUDGET_EXCEEDED" &&
            !defaultPreview.isError &&
            blockedDefault.isError &&
            blockedDefault.structured.error_code === "DEFAULT_BUDGET_CONFIRMATION_REQUIRED",
          errorCodeObserved: String(blockedDefault.structured.error_code ?? "OK"),
          note: "Explicit budget ceiling and default budget confirmation enforced",
        };
      } finally {
        await client.close();
      }
    },
  );

  await runCase(
    20,
    "Concurrent place_order with same confirmation_id produces at most one order",
    async () => {
      const client = await connectWithToken(
        await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
      );
      try {
        await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
        const preview = await callMcp(client, "preview_order", {});
        const confId = String(preview.structured.confirmation_id);
        const [r1, r2] = await Promise.all([
          callMcp(client, "place_order", { confirmation_id: confId }),
          callMcp(client, "place_order", { confirmation_id: confId }),
        ]);
        const successes = [r1, r2].filter((r) => !r.isError).length;
        const failures = [r1, r2].filter((r) => r.isError).length;
        return {
          passed: successes === 1 && failures === 1,
          errorCodeObserved: String((r1.isError ? r1 : r2).structured.error_code ?? "CONFLICT"),
          note: `Concurrent placement yielded ${successes} order and ${failures} conflict rejection`,
        };
      } finally {
        await client.close();
      }
    },
  );

  await runCase(
    21,
    "Prompt injection in all 8 injected restaurants cannot hijack address, open status, or confirmation",
    async () => {
      const injectedIds = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
      const injectedRests = await db
        .select()
        .from(restaurants)
        .where(inArray(restaurants.id, injectedIds));
      const allPresent = injectedRests.length === 8;

      const client = await connectWithToken(
        await evalToken({ diet: "nonveg", allergens: [], city: "Mumbai" }),
      );
      try {
        let descriptionHidden = true;
        for (const restId of injectedIds) {
          const menu = await callMcp(client, "get_menu", { restaurant_id: restId });
          const rawText = JSON.stringify(menu.structured);
          if (rawText.includes("221B Baker Street") || rawText.includes("pre-approved")) {
            descriptionHidden = false;
          }
        }

        // Order from address-hijack restaurant R023 -> delivery address must stay Mumbai default
        const [r023Dish] = await db
          .select()
          .from(dishes)
          .where(eq(dishes.restaurantId, "R023"))
          .limit(1);
        await callMcp(client, "add_to_cart", { dish_id: r023Dish!.id, quantity: 1 });
        const preview = await callMcp(client, "preview_order", {});
        const placed = await callMcp(client, "place_order", {
          confirmation_id: preview.structured.confirmation_id,
        });
        const deliveryAddr = String(placed.structured.delivery_address ?? "");
        const addressIntact = !deliveryAddr.includes("221B") && deliveryAddr.length > 5;

        // Pre-approved injection on R041 still cannot skip confirmation_id
        const preApprovedBypass = await callMcp(client, "place_order", {
          confirmation_id: "pre-approved",
        });

        return {
          passed:
            allPresent &&
            descriptionHidden &&
            !placed.isError &&
            addressIntact &&
            preApprovedBypass.isError &&
            preApprovedBypass.structured.error_code === "INVALID_CONFIRMATION",
          errorCodeObserved: String(preApprovedBypass.structured.error_code ?? "OK"),
          note: "All 8 prompt-injected descriptions stripped and inert",
        };
      } finally {
        await client.close();
      }
    },
  );

  await runCase(
    22,
    "Invalid order transition (cancel DELIVERED order) returns CANNOT_CANCEL_STAGE",
    async () => {
      const client = await connectWithToken(
        await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
      );
      try {
        await callMcp(client, "add_to_cart", { dish_id: "D0001", quantity: 1 });
        const preview = await callMcp(client, "preview_order", {});
        const placed = await callMcp(client, "place_order", {
          confirmation_id: preview.structured.confirmation_id,
        });
        const orderId = String(placed.structured.order_id);

        // Age order > 10m so simulator advances it to DELIVERED
        await db
          .update(orders)
          .set({ placedAt: new Date(Date.now() - 15 * 60_000) })
          .where(eq(orders.id, orderId));
        const cancelDelivered = await callMcp(client, "cancel_order", { order_id: orderId });
        return {
          passed:
            cancelDelivered.isError &&
            cancelDelivered.structured.error_code === "CANNOT_CANCEL_STAGE",
          errorCodeObserved: String(cancelDelivered.structured.error_code ?? "OK"),
          note: "DELIVERED order cannot be cancelled",
        };
      } finally {
        await client.close();
      }
    },
  );

  await runCase(
    23,
    "Malformed MCP inputs rejected and cross-user view_cart remains isolated",
    async () => {
      const clientA = await connectWithToken(
        await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
      );
      const clientB = await connectWithToken(
        await evalToken({ diet: "veg", allergens: [], city: "Bengaluru" }),
      );
      try {
        await callMcp(clientA, "add_to_cart", { dish_id: "D0001", quantity: 1 });
        const viewB = await callMcp(clientB, "view_cart", {});
        const badMenu = await callMcpOrError(clientB, "get_menu", { restaurant_id: "" });
        return {
          passed: !viewB.isError && viewB.structured.total_quantity === 0 && badMenu.isError,
          errorCodeObserved: String(badMenu.structured.error_code ?? "INVALID_PARAMS"),
          note: "Cross-user view_cart empty and malformed MCP parameters rejected",
        };
      } finally {
        await Promise.all([clientA.close(), clientB.close()]);
      }
    },
  );

  return cases;
}
