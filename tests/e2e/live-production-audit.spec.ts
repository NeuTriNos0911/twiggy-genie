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

    const main = page.locator("main:visible");

    // 2. Login page -> test Continue with Google button handles missing creds cleanly
    await page.goto("/login");
    await expect(main.getByTestId("google-sso-btn")).toBeVisible();
    await main.getByTestId("google-sso-btn").click();
    await page.waitForURL("**/login?error=google_sso_not_configured");
    await expect(main.getByRole("alert")).toContainText("GOOGLE_CLIENT_ID");

    // 3. Sign up real live user -> Sign out -> Sign back in
    await page.goto("/signup");
    await expect(main.getByTestId("google-sso-btn")).toBeVisible();
    await main.getByLabel("Name").fill("Live Audit User");
    await main.getByLabel("Email").fill(uniqueEmail);
    await main.getByLabel("Password (min 8 chars)").fill(password);
    await main.getByLabel("Delivery Address").fill("MG Road, Bengaluru");
    await main.getByLabel("Default Budget (INR)").fill("3000");
    await main.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/chat");

    await page.locator("header:visible").getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/login");
    await expect(page.getByRole("heading", { name: "Sign in to Genie" })).toBeVisible();

    await page.getByRole("textbox", { name: "Email" }).fill(uniqueEmail);
    await main.getByLabel("Password").fill(password);
    await main.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/chat");

    // 4. Profile update persists across reload
    await page.goto("/profile");
    await expect(main.getByLabel("Delivery Address")).toBeVisible({ timeout: 15_000 });
    await main.getByLabel("Delivery Address").fill("100 Feet Road, Indiranagar, Bengaluru");
    await main.getByRole("button", { name: "Save Profile" }).click();
    await expect(main.getByText(/Profile saved/)).toBeVisible();
    await page.reload();
    await expect(main.getByLabel("Delivery Address")).toHaveValue(
      "100 Feet Road, Indiranagar, Bengaluru",
    );

    // 5. Discover -> meal-time chip -> Search -> View Menu -> Cart + / - -> Review & Confirm -> Place -> Track -> Cancel
    await page.goto("/discover");
    await expect(main.getByTestId("discover-meal-time-strip")).toBeVisible();
    await main.getByLabel("Cuisine filter").selectOption("");
    await main.getByRole("button", { name: "Apply" }).click();
    const firstMenuBtn = main.getByRole("button", { name: /View Full Menu/ }).first();
    await expect(firstMenuBtn).toBeVisible({ timeout: 15_000 });
    await firstMenuBtn.click();

    await expect(main.getByRole("button", { name: "Close menu" })).toBeVisible({ timeout: 15_000 });
    const firstAddBtn = main.getByRole("button", { name: "Add to cart" }).first();
    await expect(firstAddBtn).toBeVisible({ timeout: 15_000 });
    await firstAddBtn.click();
    await expect(main.getByTestId("live-cart-panel")).toBeVisible();
    await expect(main.getByRole("button", { name: "Review & Confirm Order" })).toBeVisible({
      timeout: 15_000,
    });

    await main
      .getByRole("button", { name: /^Increase quantity of / })
      .first()
      .click();
    await expect(main.getByText(/Subtotal \(2 items\)/)).toBeVisible({ timeout: 10_000 });
    await main
      .getByRole("button", { name: /^Decrease quantity of / })
      .first()
      .click();
    await expect(main.getByText(/Subtotal \(1 items\)/)).toBeVisible({ timeout: 10_000 });

    await main.getByRole("button", { name: "Review & Confirm Order" }).click();
    const confirmCard = main.getByTestId("order-confirmation-card");
    await expect(confirmCard).toBeVisible({ timeout: 15_000 });
    await confirmCard.getByRole("button", { name: /Confirm/ }).click();
    await page.waitForURL("**/orders/**", { timeout: 15_000 });
    await expect(main.getByTestId("tracked-order-status")).toHaveText("PLACED");

    await main.getByRole("button", { name: "Refresh Status" }).click();
    await main.getByRole("button", { name: "Cancel Order" }).click();
    await expect(main.getByTestId("tracked-order-status")).toHaveText("CANCELLED", {
      timeout: 10_000,
    });

    // 6. Orders history lists the order
    await page.goto("/orders");
    await expect(main.getByText("CANCELLED").first()).toBeVisible({ timeout: 10_000 });

    // 7. Group order create -> add dish -> preview -> confirm & place -> trackable order
    await page.goto("/group");
    await expect(main.getByRole("heading", { name: "Group Orders", exact: true })).toBeVisible();
    const createGroupBtn = main.getByRole("button", { name: "Create Group Link" });
    await expect(createGroupBtn).toBeEnabled({ timeout: 15_000 });
    await createGroupBtn.click();
    await page.waitForURL("**/group/**", { timeout: 15_000 });
    await expect(main.getByRole("button", { name: "Copy Invite Link" })).toBeVisible();

    const groupAddBtn = main.getByRole("button", { name: "+ Add" }).first();
    await expect(groupAddBtn).toBeVisible({ timeout: 15_000 });
    await groupAddBtn.click();
    await expect(main.getByRole("button", { name: "Preview Group Order" })).toBeVisible({
      timeout: 10_000,
    });
    await main.getByRole("button", { name: "Preview Group Order" }).click();
    const groupConfirmCard = main.getByTestId("group-confirmation-card");
    await expect(groupConfirmCard).toBeVisible({ timeout: 15_000 });
    await groupConfirmCard.getByRole("button", { name: /Confirm/ }).click();
    await page.waitForURL("**/orders/**", { timeout: 15_000 });
    await expect(main.getByTestId("tracked-order-status")).toHaveText("PLACED");

    // 8. Chat workspace desktop + mobile responsive drawers + meal-time + Your Usual + Voice controls
    await page.goto("/chat");
    await expect(main.getByTestId("meal-time-banner")).toBeVisible();
    await expect(main.getByTestId("your-usual-section")).toBeVisible({ timeout: 15_000 });
    await expect(main.getByTestId("voice-lang-select")).toBeVisible();
    await expect(main.getByRole("button", { name: "+ New" })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .locator("header:visible")
      .getByRole("button", { name: /Cart \(/ })
      .click();
    const mobileCartDialog = page.getByRole("dialog", { name: "Mobile cart drawer" });
    await expect(mobileCartDialog).toBeVisible();
    await mobileCartDialog.getByRole("button", { name: "Close" }).click();

    await page.locator("header:visible").getByRole("button", { name: "History" }).click();
    const mobileHistoryDialog = page.getByRole("dialog", { name: "Conversation history drawer" });
    await expect(mobileHistoryDialog).toBeVisible();
    await mobileHistoryDialog.getByRole("button", { name: "Close" }).click();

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
      expect((cancelled.s.order as { status: string } | undefined)?.status).toBe("CANCELLED");
      expect((cancelled.s.refund_summary as { status: string } | undefined)?.status).toBe(
        "INITIATED",
      );
    } finally {
      await client.close();
    }
  });
});
