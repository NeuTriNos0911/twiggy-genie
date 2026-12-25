import { expect, test, type Page } from "@playwright/test";

interface StatefulMockOptions {
  initialCartQty?: number;
  failChatWith503?: boolean;
}

async function installStatefulBackendMock(page: Page, options: StatefulMockOptions = {}) {
  let profile = {
    id: "user-e2e-1",
    name: "Asha Verma",
    email: "asha@example.com",
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 3000,
    address: { addressLine: "MG Road, Bengaluru", lat: 12.9716, lng: 77.5946 },
  };

  let cartQty = options.initialCartQty ?? 0;
  let hasPreview = false;
  let highValueAcked = false;
  let currentOrder: {
    orderId: string;
    status: string;
    restaurant: { id: string; name: string; city: string; cuisine: string };
    deliveryAddress: string;
    items: Array<{
      dishId: string;
      name: string;
      quantity: number;
      unitPriceInr: number;
      lineTotalInr: number;
    }>;
    totalInr: number;
    etaMinutes: number;
    remainingMinutes: number;
    placedAt: string;
    cancelledAt: string | null;
    cancellationReason: string | null;
    timeline: Array<{ status: string; reached: boolean; timestamp: string | null }>;
  } | null = null;

  const buildCart = () => ({
    cartId: cartQty > 0 ? "cart-e2e-1" : null,
    restaurant:
      cartQty > 0
        ? {
            id: "R001",
            name: "Chaat Hub 1",
            city: "Bengaluru",
            cuisine: "South Indian",
            isOpen: true,
          }
        : null,
    items:
      cartQty > 0
        ? [
            {
              dishId: "D0001",
              name: "Masala Dosa",
              vegType: "veg",
              jainFriendly: false,
              allergens: [],
              quantity: cartQty,
              unitPriceInr: 343,
              lineTotalInr: 343 * cartQty,
            },
          ]
        : [],
    totalQuantity: cartQty,
    subtotalInr: 343 * cartQty,
    totalInr: 343 * cartQty,
    etaMinutes: cartQty > 0 ? 25 : null,
    defaultBudgetInr: profile.budget,
    exceedsUserBudget: profile.budget !== null && 343 * cartQty > profile.budget,
    exceedsHighValueThreshold: 343 * cartQty > 2000,
    hasActiveConfirmation: hasPreview,
    crossContaminationDisclaimer:
      "Kitchen cross-contamination cannot be fully excluded from catalogue data.",
  });

  await page.route("**/api/auth/providers", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ google: { enabled: false } }),
    });
  });

  await page.route("**/api/auth/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: profile, token: "e2e-session-token" }),
    });
  });

  await page.route("**/api/profile", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Partial<typeof profile> & { address?: string };
      profile = {
        ...profile,
        ...(body.name ? { name: body.name } : {}),
        ...(body.city ? { city: body.city } : {}),
        ...(body.diet ? { diet: body.diet } : {}),
        ...(Array.isArray(body.allergens) ? { allergens: body.allergens } : {}),
        ...(body.address ? { address: { ...profile.address, addressLine: body.address } } : {}),
      };
      hasPreview = false;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: profile }),
    });
  });

  await page.route("**/api/profile/preferences", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        preferences: {
          totalPastOrders: 2,
          averageOrderTotalInr: 343,
          favoriteCuisines: ["South Indian"],
          favoriteRestaurants: [],
          favoriteDishes: [
            {
              dishId: "D0001",
              name: "Masala Dosa",
              restaurantId: "R001",
              restaurantName: "Chaat Hub 1",
              cuisine: "South Indian",
              priceInr: 343,
              orderCount: 2,
              totalQuantityOrdered: 2,
              restaurantIsOpen: true,
              safeForUser: true,
              blockedReasons: [],
            },
          ],
          promptSummary: null,
        },
      }),
    });
  });

  await page.route("**/api/restaurants*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        pagination: { total: 1, limit: 10, offset: 0, hasMore: false },
        results: [
          {
            id: "R001",
            name: "Chaat Hub 1",
            city: "Bengaluru",
            cuisine: "South Indian",
            merchantSummary: "Verified catalogue entry",
            rating: 4.5,
            priceBand: 2,
            openHours: "08:00-22:00",
            isOpen: true,
            estimatedEtaMinutes: 25,
            matchingDishCount: 1,
            minMatchingPriceInr: 343,
            matchingDishes: [
              {
                id: "D0001",
                restaurantId: "R001",
                name: "Masala Dosa",
                vegType: "veg",
                jainFriendly: false,
                spiceLevel: 3,
                allergens: [],
                priceInr: 343,
                etaMinutes: 25,
                rating: 4.6,
                safeForUser: true,
                blockedReasons: [],
              },
            ],
          },
        ],
      }),
    });
  });

  await page.route("**/api/cart", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { quantity?: number };
      cartQty += body.quantity ?? 1;
      hasPreview = false;
    } else if (route.request().method() === "DELETE") {
      cartQty = 0;
      hasPreview = false;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ cart: buildCart() }),
    });
  });

  await page.route("**/api/cart/items/**", async (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as { quantity: number };
      cartQty = body.quantity;
    } else if (route.request().method() === "DELETE") {
      cartQty = 0;
    }
    hasPreview = false;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ cart: buildCart() }),
    });
  });

  await page.route(/\/api\/orders\/preview$/, async (route) => {
    hasPreview = true;
    highValueAcked = false;
    const total = 343 * cartQty;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        preview: {
          confirmationId: "11111111-2222-4333-8444-555555555555",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru", isOpen: true },
          deliveryAddress: profile.address.addressLine,
          items: buildCart().items.map((i) => ({
            dishId: i.dishId,
            name: i.name,
            quantity: i.quantity,
            unitPriceInr: i.unitPriceInr,
            lineTotalInr: i.lineTotalInr,
          })),
          subtotalInr: total,
          totalInr: total,
          etaMinutes: 25,
          defaultBudgetInr: profile.budget,
          requiresDefaultBudgetConfirmation: false,
          requiresHighValueConfirmation: total > 2000,
          crossContaminationDisclaimer:
            "Kitchen cross-contamination cannot be fully excluded from catalogue data.",
        },
      }),
    });
  });

  await page.route(/\/api\/orders\/confirmations\/[^/]+\/acknowledge$/, async (route) => {
    highValueAcked = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });

  await page.route(/\/api\/orders\/[^/]+\/cancel$/, async (route) => {
    if (currentOrder) {
      currentOrder.status = "CANCELLED";
      currentOrder.cancelledAt = new Date().toISOString();
      currentOrder.cancellationReason = "Cancelled from E2E test";
      currentOrder.remainingMinutes = 0;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: currentOrder }),
    });
  });

  await page.route(/\/api\/orders\/[^/]+\/stream$/, async (route) => {
    const body = `event: order\ndata: ${JSON.stringify({ order: currentOrder })}\n\n`;
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body,
    });
  });

  await page.route(/\/api\/orders\/(?!preview$)[^/?]+$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: currentOrder }),
    });
  });

  await page.route(/\/api\/orders(\?.*)?$/, async (route) => {
    if (route.request().method() === "POST") {
      const total = 343 * cartQty;
      if (total > 2000 && !highValueAcked) {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
              message: "High-value acknowledgement required.",
            },
          }),
        });
        return;
      }
      currentOrder = {
        orderId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        status: "PLACED",
        restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru", cuisine: "South Indian" },
        deliveryAddress: profile.address.addressLine,
        items: buildCart().items.map((i) => ({
          dishId: i.dishId,
          name: i.name,
          quantity: i.quantity,
          unitPriceInr: i.unitPriceInr,
          lineTotalInr: i.lineTotalInr,
        })),
        totalInr: total,
        etaMinutes: 25,
        remainingMinutes: 25,
        placedAt: new Date().toISOString(),
        cancelledAt: null,
        cancellationReason: null,
        timeline: [
          { status: "PLACED", reached: true, timestamp: new Date().toISOString() },
          { status: "ACCEPTED", reached: false, timestamp: null },
          { status: "PREPARING", reached: false, timestamp: null },
          { status: "OUT_FOR_DELIVERY", reached: false, timestamp: null },
          { status: "DELIVERED", reached: false, timestamp: null },
        ],
      };
      cartQty = 0;
      hasPreview = false;
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ order: currentOrder }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ orders: currentOrder ? [currentOrder] : [] }),
    });
  });

  await page.route("**/api/chat/sessions**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        sessions: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            title: "Spicy dosa under ₹300",
            state: "DISCOVERY",
            updatedAt: new Date().toISOString(),
          },
        ],
      }),
    });
  });

  await page.route("**/api/chat", async (route) => {
    if (options.failChatWith503) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "PROVIDER_UNAVAILABLE", message: "LLM provider not configured." },
        }),
      });
      return;
    }

    cartQty = Math.max(cartQty, 1);
    hasPreview = true;
    const total = 343 * cartQty;
    const state = total > 2000 ? "AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT" : "AWAITING_CONFIRMATION";
    const sseBody = [
      `data: ${JSON.stringify({ type: "start", messageId: "msg-e2e-1" })}\n\n`,
      `data: ${JSON.stringify({
        type: "data-session",
        data: {
          requestId: "req-e2e-1",
          conversationId: "11111111-1111-4111-8111-111111111111",
          state,
        },
      })}\n\n`,
      `data: ${JSON.stringify({ type: "tool-input-start", toolCallId: "tc-1", toolName: "preview_order" })}\n\n`,
      `data: ${JSON.stringify({ type: "tool-input-available", toolCallId: "tc-1", toolName: "preview_order", input: {} })}\n\n`,
      `data: ${JSON.stringify({
        type: "tool-output-available",
        toolCallId: "tc-1",
        output: {
          confirmation_id: "11111111-2222-4333-8444-555555555555",
          expires_at: new Date(Date.now() + 300_000).toISOString(),
          restaurant: {
            restaurant_id: "R001",
            name: "Chaat Hub 1",
            city: "Bengaluru",
            is_open: true,
          },
          delivery_address: profile.address.addressLine,
          items: [
            {
              dish_id: "D0001",
              name: "Masala Dosa",
              quantity: cartQty,
              unit_price_inr: 343,
              line_total_inr: total,
            },
          ],
          subtotal_inr: total,
          total_inr: total,
          eta_minutes: 25,
          requires_high_value_confirmation: total > 2000,
          requires_default_budget_confirmation: false,
        },
      })}\n\n`,
      `data: ${JSON.stringify({ type: "text-start", id: "txt-1" })}\n\n`,
      `data: ${JSON.stringify({
        type: "text-delta",
        id: "txt-1",
        delta: `Prepared preview for ${cartQty}x Masala Dosa (₹${total}). Please confirm below.`,
      })}\n\n`,
      `data: ${JSON.stringify({ type: "text-end", id: "txt-1" })}\n\n`,
      `data: ${JSON.stringify({
        type: "data-observability",
        data: {
          requestId: "req-e2e-1",
          conversationId: "11111111-1111-4111-8111-111111111111",
          provider: "mock",
          model: "e2e-model",
          stateAfter: state,
          latencyMs: 35,
          usage: { inputTokens: 90, outputTokens: 25, totalTokens: 115 },
          estimatedCostUsd: 0,
        },
      })}\n\n`,
      `data: ${JSON.stringify({ type: "finish" })}\n\n`,
      "data: [DONE]\n\n",
    ].join("");

    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      headers: { "x-vercel-ai-ui-message-stream": "v1" },
      body: sseBody,
    });
  });
}

test.describe("Phase 6 Twiggy Genie Full-Stack Web UI E2E", () => {
  test("desktop chat keeps the cart on demand and collapses navigation without losing the draft", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await installStatefulBackendMock(page, { initialCartQty: 1 });
    await page.goto("/chat");
    await expect(page.getByLabel("Message Genie")).toBeVisible();
    await expect(page.getByTestId("live-cart-panel")).toHaveCount(0);
    await page.getByLabel("Message Genie").fill("Something less spicy, please");
    const sidebar = page.getByRole("complementary", { name: "Conversation history" });
    await expect(sidebar).toBeVisible();
    await page.getByRole("button", { name: "Toggle sidebar" }).click();
    await expect(sidebar).toBeHidden();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Something less spicy, please");
    await page.getByRole("button", { name: "Cart (1)" }).click();
    const cart = page.getByRole("dialog", { name: "Your cart", exact: true });
    await expect(cart.getByText("1x Masala Dosa")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(cart).toHaveCount(0);
    await expect(page.getByLabel("Message Genie")).toHaveValue("Something less spicy, please");
    await page.getByRole("button", { name: "Toggle sidebar" }).click();
    await expect(sidebar).toBeVisible();
  });

  test("mobile drawers contain focus, close with Escape and preserve the message draft", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installStatefulBackendMock(page, { initialCartQty: 1 });
    await page.goto("/chat");
    const composer = page.getByLabel("Message Genie");
    await composer.fill("मुझे कम मसाले वाला खाना चाहिए");
    const cartTrigger = page.getByRole("button", { name: "Cart (1)" });
    await cartTrigger.click();
    const drawer = page.getByRole("dialog", { name: "Your cart", exact: true });
    await expect(drawer).toBeVisible();
    await expect
      .poll(() => drawer.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
    for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
    await expect
      .poll(() => drawer.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(cartTrigger).toBeFocused();
    await expect(composer).toHaveValue("मुझे कम मसाले वाला खाना चाहिए");
    const historyTrigger = page.getByRole("button", { name: "History", exact: true });
    await historyTrigger.click();
    await expect(page.getByRole("dialog", { name: "Conversation history drawer" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(historyTrigger).toBeFocused();
    await expect(composer).toHaveValue("मुझे कम मसाले वाला खाना चाहिए");
    await cartTrigger.click();
    await page.mouse.click(360, 800);
    await expect(drawer).toBeVisible();
    await page.mouse.click(2, 400);
    await expect(drawer).toHaveCount(0);
    await expect(cartTrigger).toBeFocused();
  });

  test("chat composer preserves composing Enter and Shift+Enter, then sends on Enter", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    let submissions = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/chat") submissions++;
    });
    await page.goto("/chat");
    const composer = page.getByLabel("Message Genie");
    await composer.fill("मसाला डोसा");
    await composer.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true });
    await expect(composer).toHaveValue("मसाला डोसा");
    expect(submissions).toBe(0);
    await composer.press("Shift+Enter");
    await expect(composer).toHaveValue("मसाला डोसा\n");
    await composer.press("Enter");
    await expect.poll(() => submissions).toBe(1);
    await expect(composer).toHaveValue("");
    await expect(page.getByTestId("order-confirmation-card")).toBeVisible();
  });

  test("rejected cart edits keep the saved quantity and show the reason", async ({ page }) => {
    await installStatefulBackendMock(page, { initialCartQty: 1 });
    await page.route("**/api/cart/items/D0001", (route) =>
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          error: { message: "This quantity exceeds your ₹500 total limit." },
        }),
      }),
    );
    await page.goto("/chat");
    await page.getByRole("button", { name: "Cart (1)" }).click();
    const cart = page.getByTestId("live-cart-panel");
    await cart.getByLabel("Increase quantity of Masala Dosa").click();
    await expect(cart.getByRole("alert")).toContainText("₹500 total limit");
    await expect(cart.getByText("1x Masala Dosa")).toBeVisible();
    await page.route("**/api/cart", async (route) => {
      if (route.request().method() !== "DELETE") return route.fallback();
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: { message: "Could not clear cart. Try again." } }),
      });
    });
    await cart.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(cart.getByRole("alert")).toContainText("Could not clear cart");
    await expect(cart.getByText("1x Masala Dosa")).toBeVisible();
  });

  test("reconnects chat order SSE after a network failure", async ({ page }) => {
    await installStatefulBackendMock(page);
    await page.route("**/api/orders?limit=5", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          orders: [
            {
              orderId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
              status: "PLACED",
              totalInr: 343,
              etaMinutes: 25,
              remainingMinutes: 25,
              restaurant: { name: "Chaat Hub 1" },
            },
          ],
        }),
      });
    });
    let requests = 0;
    await page.route(/\/api\/orders\/[^/]+\/stream$/, async (route) => {
      requests += 1;
      if (requests === 1) {
        await route.abort("failed");
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: 'event: heartbeat\ndata: {"status":"PLACED","remainingMinutes":24}\n\n',
      });
    });
    await page.goto("/chat");
    await expect.poll(() => requests).toBeGreaterThanOrEqual(2);
  });

  test("home, health, and unauthenticated /chat redirect work cleanly", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Tell Genie what you're craving.",
      }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Browse menus" })).toBeVisible();

    const healthRes = await page.request.get("/api/health");
    expect(healthRes.status()).toBe(200);

    await page.goto("/chat");
    await page.waitForURL("**/login");
    await expect(page.getByRole("heading", { name: "Sign in to Genie" })).toBeVisible();
    const requestedPath = `/chat?prompt=${encodeURIComponent("Find a vegetarian dinner")}`;
    await page.goto(requestedPath);
    await page.waitForURL(
      (url) => url.pathname === "/login" && url.searchParams.get("next") === requestedPath,
    );
  });

  test("signup, login, and profile settings update end-to-end", async ({ page }) => {
    await installStatefulBackendMock(page);

    await page.goto("/login");
    await expect(page.getByTestId("google-sso-btn")).toBeVisible();

    await page.goto("/signup");
    await expect(page.getByTestId("google-sso-btn")).toBeVisible();
    await page.getByLabel("Name").fill("Asha Verma");
    await page.getByLabel("Email").fill("asha@example.com");
    await page.getByLabel(/Password/).fill("StrongPassword123!");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL("**/chat");

    await page.goto("/profile");
    await page.getByLabel("Delivery Address").fill("100 Feet Road, Indiranagar");
    await page.getByRole("button", { name: "Save Profile" }).click();
    await expect(page.getByText(/Profile saved/)).toBeVisible();
  });

  test("discover, chat ordering, live cart edits, explicit confirmation, tracking & cancellation work", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);

    // 1. Discover & add item to cart
    await page.goto("/discover");
    await expect(page.getByText("Chaat Hub 1")).toBeVisible();
    await page.getByRole("button", { name: "+ Add" }).click();
    await expect(page.getByText("1x Masala Dosa")).toBeVisible();

    // 2. Live cart quantity increment
    await page.getByLabel("Increase quantity of Masala Dosa").click();
    await expect(page.getByText("2x Masala Dosa")).toBeVisible();

    // 3. Navigate to Genie chat, verify persisted cart & Your Usual section, send prompt -> preview card shown
    await page.goto("/chat");
    await page.getByRole("button", { name: "Cart (2)" }).click();
    await expect(page.getByRole("dialog").getByText("2x Masala Dosa")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("your-usual-section")).toBeVisible();
    await page.getByLabel("Message Genie").fill("Preview my Masala Dosa order");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.getByTestId("tool-trace-item")).toBeVisible();
    await expect(page.getByTestId("order-confirmation-card")).toBeVisible();
    await expect(page.getByTestId("order-confirmation-card")).toContainText("Review your order");

    // 4. Explicit confirmation click places order -> live order tracker -> cancel order
    await page.getByRole("button", { name: /Place order/ }).click();
    await page.waitForURL("**/orders/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    await expect(page.getByTestId("tracked-order-status")).toHaveText("PLACED");

    await page.getByRole("button", { name: "Cancel Order" }).click();
    await expect(page.getByTestId("tracked-order-status")).toHaveText("CANCELLED");
  });

  test("enforces high-value >₹2,000 confirmation step before placing order", async ({ page }) => {
    await installStatefulBackendMock(page, { initialCartQty: 7 }); // 7 * 343 = ₹2,401
    await page.goto("/chat");
    await page.getByRole("button", { name: "Cart (7)" }).click();
    await page.getByRole("button", { name: "Review order" }).click();
    await expect(page.getByTestId("order-confirmation-card")).toBeVisible();
    await expect(page.getByTestId("high-value-checkbox")).toBeVisible();

    const confirmBtn = page.getByRole("button", { name: /Place order/ });
    await expect(confirmBtn).toBeDisabled();

    await page.getByTestId("high-value-checkbox").click();
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();
    await page.waitForURL("**/orders/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    await expect(page.getByTestId("tracked-order-status")).toHaveText("PLACED");
  });

  test("handles responsive mobile cart drawer and provider 503 failure with Retry control", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installStatefulBackendMock(page, { initialCartQty: 1, failChatWith503: true });

    await page.goto("/chat");
    await expect(page.getByRole("button", { name: "Cart (1)" })).toBeVisible();
    await page.getByRole("button", { name: "Cart (1)" }).click();
    const mobileCartDialog = page.getByRole("dialog", { name: "Your cart", exact: true });
    await expect(mobileCartDialog).toBeVisible();
    await expect(mobileCartDialog.getByText("1x Masala Dosa")).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();

    await page.getByLabel("Message Genie").fill("Find dinner");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByRole("region", { name: "Genie chat workspace" }).getByRole("alert"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" }).first()).toBeVisible();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Find dinner");
  });

  test("supports voice transcription, permission error, unsupported fallback, and meal-time banner", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      class MockSpeechRecognition {
        lang = "en-IN";
        continuous = false;
        interimResults = true;
        onresult: ((e: unknown) => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        onend: (() => void) | null = null;
        start() {
          const mode = (window as unknown as { __mockSpeechMode?: string }).__mockSpeechMode;
          setTimeout(() => {
            if (mode === "deny") {
              this.onerror?.({ error: "not-allowed" });
              this.onend?.();
              return;
            }
            this.onresult?.({
              resultIndex: 0,
              results: Object.assign(
                [
                  Object.assign([{ transcript: "Haan, order kar do" }], {
                    isFinal: true,
                    length: 1,
                  }),
                ],
                { length: 1 },
              ),
            });
            this.onend?.();
          }, 50);
        }
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition =
        MockSpeechRecognition;
    });

    await installStatefulBackendMock(page);
    await page.goto("/chat");

    await expect(page.getByTestId("meal-time-greeting")).toBeVisible();
    await page.getByRole("button", { name: "Voice options" }).click();
    await page.getByTestId("voice-lang-select").selectOption("hi-IN");
    await page.getByTestId("voice-toggle-btn").click();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Haan, order kar do");

    // Permission denied error
    await page.evaluate(() => {
      (window as unknown as { __mockSpeechMode?: string }).__mockSpeechMode = "deny";
    });
    await page.getByTestId("voice-toggle-btn").click();
    await expect(page.getByTestId("voice-error-notice")).toContainText("permission denied");

    // Unsupported browser fallback
    await page.addInitScript(() => {
      delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
      delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
    });
    await page.reload();
    await expect(page.getByTestId("voice-unsupported-notice")).toBeVisible();
  });

  test("group ordering UI lets host approve participant, add dish, preview, and explicitly confirm", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);

    const groupState = {
      id: "grp-e2e-1",
      inviteCode: "invite-e2e-code-1234567890",
      title: "Team Dinner",
      status: "OPEN",
      requireHostApproval: true,
      version: 1,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      isExpired: false,
      isHost: true,
      myApprovalStatus: "APPROVED",
      placedOrderId: null,
      restaurant: {
        id: "R001",
        name: "Chaat Hub 1",
        city: "Bengaluru",
        cuisine: "South Indian",
        isOpen: true,
      },
      participants: [
        {
          userId: "u-host",
          name: "Host User",
          role: "HOST",
          approvalStatus: "APPROVED",
          joinedAt: new Date().toISOString(),
          approvedAt: new Date().toISOString(),
        },
        {
          userId: "u-friend",
          name: "Friend User",
          role: "PARTICIPANT",
          approvalStatus: "PENDING",
          joinedAt: new Date().toISOString(),
          approvedAt: null,
        },
      ],
      items: [] as Array<{
        id: string;
        dishId: string;
        name: string;
        vegType: string;
        jainFriendly: boolean;
        allergens: string[];
        participantUserId: string;
        participantName: string;
        quantity: number;
        unitPriceInr: number;
        lineTotalInr: number;
        canRemove: boolean;
      }>,
      totalQuantity: 0,
      subtotalInr: 0,
      totalInr: 0,
      etaMinutes: null as number | null,
      exceedsHighValueThreshold: false,
      crossContaminationDisclaimer: "Allergen filtering checks declared dataset ingredient tags.",
    };

    await page.route(/\/api\/restaurants\/R001\/menu$/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          dishes: [
            {
              id: "D0001",
              name: "Masala Dosa",
              vegType: "veg",
              jainFriendly: false,
              spiceLevel: 3,
              allergens: [],
              priceInr: 343,
              safeForUser: true,
              blockedReasons: [],
            },
          ],
        }),
      });
    });

    await page.route(/\/api\/groups\/[^/]+\/participants\/[^/]+$/, async (route) => {
      groupState.participants[1]!.approvalStatus = "APPROVED";
      groupState.participants[1]!.approvedAt = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ group: groupState }),
      });
    });

    await page.route(/\/api\/groups\/[^/]+\/items$/, async (route) => {
      groupState.version += 1;
      groupState.items = [
        {
          id: "gi-1",
          dishId: "D0001",
          name: "Masala Dosa",
          vegType: "veg",
          jainFriendly: false,
          allergens: [],
          participantUserId: "u-host",
          participantName: "Host User",
          quantity: 1,
          unitPriceInr: 343,
          lineTotalInr: 343,
          canRemove: true,
        },
      ];
      groupState.totalQuantity = 1;
      groupState.subtotalInr = 343;
      groupState.totalInr = 343;
      groupState.etaMinutes = 25;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ group: groupState }),
      });
    });

    await page.route(/\/api\/groups\/[^/]+\/preview$/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          preview: {
            confirmationId: "grp-conf-1",
            groupOrderId: groupState.id,
            inviteCode: groupState.inviteCode,
            groupVersion: groupState.version,
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru", isOpen: true },
            deliveryAddress: "MG Road, Bengaluru",
            items: [
              {
                dishId: "D0001",
                name: "Masala Dosa",
                quantity: 1,
                unitPriceInr: 343,
                lineTotalInr: 343,
              },
            ],
            subtotalInr: 343,
            totalInr: 343,
            etaMinutes: 25,
            defaultBudgetInr: 500,
            orderBudgetInr: null,
            requiresDefaultBudgetConfirmation: false,
            requiresHighValueConfirmation: false,
            crossContaminationDisclaimer: groupState.crossContaminationDisclaimer,
          },
        }),
      });
    });

    await page.route(/\/api\/groups\/[^/]+\/place$/, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          order: { orderId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", status: "PLACED" },
        }),
      });
    });

    await page.route(/\/api\/groups\/[^/?]+$/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ group: groupState }),
      });
    });

    await page.goto(`/group/${groupState.inviteCode}`);
    await expect(page.getByText("Team Dinner")).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("Participant marked APPROVED.")).toBeVisible();
    await page.getByRole("button", { name: "+ Add" }).click();
    await expect(page.getByText("1x Masala Dosa")).toBeVisible();
    await page.getByRole("button", { name: "Preview Group Order" }).click();
    await expect(page.getByTestId("group-confirmation-card")).toBeVisible();
    await page.getByRole("button", { name: "Confirm & Place" }).click();
    await page.waitForURL("**/orders/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
  });
});
