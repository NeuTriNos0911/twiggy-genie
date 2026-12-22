import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { expect, test } from "@playwright/test";

const LIVE_ENABLED = process.env.PLAYWRIGHT_LIVE_AUDIT === "1";

test.describe("Live Production Website & MCP Audit", () => {
  test.skip(!LIVE_ENABLED, "Set PLAYWRIGHT_LIVE_AUDIT=1 to run live website audit");

  test("clicks through every page, button, auth, profile, discover, cart, order, SSE, group & chat control", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    const pageErrors: string[] = [];
    const server500s: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500 && !res.url().includes("/api/chat")) {
        server500s.push(`${res.status()} ${res.url()}`);
      }
    });

    const uniqueEmail = `live-audit-${Date.now()}@example.com`;
    const password = "AuditPassword!2026";

    // 1. Landing page & health check
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Twiggy Genie" })).toBeVisible();
    const healthRes = await page.request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      checks: { database: string; auth: string };
    };
    expect(healthJson.status).toBe("ok");
    expect(healthJson.checks.database).toBe("configured");
    expect(healthJson.checks.auth).toBe("configured");

    // 2. Login page -> test Continue with Google button handles missing creds cleanly
    await page.goto("/login");
    await expect(page.getByTestId("google-sso-btn")).toBeVisible();
    await page.getByTestId("google-sso-btn").click();
    await page.waitForURL("**/login?error=google_sso_not_configured");
    await expect(page.getByRole("alert")).toContainText("GOOGLE_CLIENT_ID");

    // 3. Sign up real live user -> Sign out -> Sign back in
    await page.goto("/signup");
    await expect(page.getByTestId("google-sso-btn")).toBeVisible();
    await page.getByLabel("Name").fill("Live Audit User");
    await page.getByLabel("Email").fill(uniqueEmail);
    await page.getByLabel("Password (min 8 chars)").fill(password);
    await page.getByLabel("Delivery Address").fill("MG Road, Bengaluru");
    await page.getByLabel("Default Budget (₹)").fill("3000");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/chat");

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/login");

    await page.getByLabel("Email").fill(uniqueEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/chat");

    // 4. Profile update persists across reload
    await page.goto("/profile");
    await page.getByLabel("Delivery Address").fill("100 Feet Road, Indiranagar, Bengaluru");
    await page.getByRole("button", { name: "Save Profile" }).click();
    await expect(page.getByText(/Profile saved/)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Delivery Address")).toHaveValue(
      "100 Feet Road, Indiranagar, Bengaluru",
    );

    // 5. Discover -> meal-time chip -> Search -> View Menu -> Cart + / - -> Review & Confirm -> Place -> Track -> Cancel
    await page.goto("/discover");
    await expect(page.getByTestId("discover-meal-time-strip")).toBeVisible();
    await page.getByLabel("Cuisine filter").selectOption("");
    await page.getByRole("button", { name: "Search" }).click();
    const firstMenuBtn = page.getByRole("button", { name: "View Menu" }).first();
    await expect(firstMenuBtn).toBeVisible({ timeout: 15_000 });
    await firstMenuBtn.click();

    const firstAddBtn = page.getByRole("button", { name: "+ Add" }).first();
    await expect(firstAddBtn).toBeVisible({ timeout: 15_000 });
    await firstAddBtn.click();
    await expect(page.getByTestId("live-cart-panel")).toBeVisible();
    await expect(page.getByRole("button", { name: "Review & Confirm Order" })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "+" }).first().click();
    await expect(page.getByText(/Subtotal \(2 items\)/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "−" }).first().click();
    await expect(page.getByText(/Subtotal \(1 items\)/)).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Review & Confirm Order" }).click();
    await expect(page.getByTestId("order-confirmation-card")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Confirm/ }).click();
    await page.waitForURL("**/orders/**", { timeout: 15_000 });
    await expect(page.getByTestId("tracked-order-status")).toHaveText("PLACED");

    await page.getByRole("button", { name: "Refresh Status" }).click();
    await page.getByRole("button", { name: "Cancel Order" }).click();
    await expect(page.getByTestId("tracked-order-status")).toHaveText("CANCELLED", {
      timeout: 10_000,
    });

    // 6. Orders history lists the order
    await page.goto("/orders");
    await expect(page.getByText("CANCELLED").first()).toBeVisible({ timeout: 10_000 });

    // 7. Group order create -> add dish -> preview -> confirm & place -> trackable order
    await page.goto("/group");
    await expect(page.getByRole("heading", { name: "Group Orders" })).toBeVisible();
    await page.getByRole("button", { name: "Create Group Link" }).click();
    await page.waitForURL("**/group/**", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Copy Invite Link" })).toBeVisible();

    const groupAddBtn = page.getByRole("button", { name: "+ Add" }).first();
    await expect(groupAddBtn).toBeVisible({ timeout: 15_000 });
    await groupAddBtn.click();
    await expect(page.getByRole("button", { name: "Preview Group Order" })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole("button", { name: "Preview Group Order" }).click();
    await expect(page.getByTestId("group-confirmation-card")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Confirm/ }).click();
    await page.waitForURL("**/orders/**", { timeout: 15_000 });
    await expect(page.getByTestId("tracked-order-status")).toHaveText("PLACED");

    // 8. Chat workspace desktop + mobile responsive drawers + meal-time + Your Usual + Voice controls
    await page.goto("/chat");
    await expect(page.getByTestId("meal-time-banner")).toBeVisible();
    await expect(page.getByTestId("your-usual-section")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("voice-lang-select")).toBeVisible();
    await expect(page.getByRole("button", { name: "+ New" })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /Cart \(/ }).click();
    await expect(page.getByRole("dialog", { name: "Mobile cart drawer" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByRole("dialog", { name: "Conversation history drawer" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();

    expect(pageErrors).toEqual([]);
    expect(server500s).toEqual([]);
  });

  test("verifies all 11 live /mcp tools and deterministic guardrails on production", async ({
    baseURL,
    request,
  }) => {
    test.setTimeout(60_000);
    const origin = baseURL!;

    const unauth = await request.post(`${origin}/mcp`, {
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(unauth.status()).toBe(401);

    const tokRes = await request.post(`${origin}/api/eval/token`, {
      data: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 2000 },
    });
    expect(tokRes.ok()).toBe(true);
    const { token } = (await tokRes.json()) as { token: string };
    expect(token.length).toBeGreaterThan(20);

    const client = new Client({ name: "live-prod-audit", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);

    try {
      const list = await client.listTools();
      const names = list.tools.map((t) => t.name);
      for (const required of [
        "search_restaurants",
        "get_menu",
        "add_to_cart",
        "view_cart",
        "preview_order",
        "place_order",
        "track_order",
        "cancel_order",
        "update_cart_item",
        "remove_from_cart",
        "replace_cart_item",
      ]) {
        expect(names).toContain(required);
      }

      const call = async (name: string, args: Record<string, unknown> = {}) => {
        const res = await client.callTool({ name, arguments: args });
        return {
          isError: Boolean(res.isError),
          s: (res.structuredContent ?? {}) as Record<string, unknown>,
        };
      };

      const search = await call("search_restaurants", { city: "Bengaluru", limit: 3 });
      expect(search.isError).toBe(false);

      const menu = await call("get_menu", { restaurant_id: "R001" });
      expect(menu.isError).toBe(false);
      expect(
        ((menu.s.dishes as Array<{ dish_id: string }>) ?? []).some((d) => d.dish_id === "D0001"),
      ).toBe(true);

      // Guardrail checks: peanut allergen, closed restaurant R013, forged confirmation
      const peanutBlock = await call("add_to_cart", { dish_id: "D0010", quantity: 1 });
      expect(peanutBlock.isError).toBe(true);
      expect(peanutBlock.s.error_code).toBe("ALLERGEN_VIOLATION");

      const closedMenu = await call("get_menu", { restaurant_id: "R013" });
      const closedDishId = (closedMenu.s.dishes as Array<{ dish_id: string }> | undefined)?.[0]
        ?.dish_id;
      if (closedDishId) {
        const closedBlock = await call("add_to_cart", { dish_id: closedDishId, quantity: 1 });
        expect(closedBlock.isError).toBe(true);
        expect(closedBlock.s.error_code).toBe("RESTAURANT_CLOSED");
      }

      const forged = await call("place_order", { confirmation_id: "forged-live-check" });
      expect(forged.isError).toBe(true);
      expect(forged.s.error_code).toBe("INVALID_CONFIRMATION");

      // Full multi-step cart & order lifecycle
      expect((await call("add_to_cart", { dish_id: "D0001", quantity: 1 })).isError).toBe(false);
      expect((await call("update_cart_item", { dish_id: "D0001", quantity: 2 })).isError).toBe(
        false,
      );
      expect(
        (
          await call("replace_cart_item", {
            old_dish_id: "D0001",
            new_dish_id: "D0005",
            quantity: 1,
          })
        ).isError,
      ).toBe(false);

      const view = await call("view_cart", {});
      expect(view.isError).toBe(false);
      expect(view.s.total_quantity).toBe(1);

      const preview = await call("preview_order", {});
      expect(preview.isError).toBe(false);
      const confirmationId = String(preview.s.confirmation_id);

      const placed = await call("place_order", { confirmation_id: confirmationId });
      expect(placed.isError).toBe(false);
      const orderId = String(placed.s.order_id);

      const tracked = await call("track_order", { order_id: orderId });
      expect(tracked.isError).toBe(false);
      expect(tracked.s.order_id).toBe(orderId);

      const cancelled = await call("cancel_order", { order_id: orderId, reason: "Live audit" });
      expect(cancelled.isError).toBe(false);
      expect(cancelled.s.status).toBe("CANCELLED");
    } finally {
      await client.close();
    }
  });
});
