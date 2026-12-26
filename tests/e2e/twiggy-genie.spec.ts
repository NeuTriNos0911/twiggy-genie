import { expect, test, type Page } from "@playwright/test";

async function installVoiceMock(page: Page) {
  await page.addInitScript(() => {
    const state = {
      denied: false,
      stopped: 0,
      spoken: [] as Array<{ text: string; lang: string }>,
    };
    Object.assign(window, { __voiceMock: state });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          if (state.denied) throw new DOMException("Permission denied", "NotAllowedError");
          return { getTracks: () => [{ stop: () => state.stopped++ }] };
        },
      },
    });
    class MockRecorder {
      static isTypeSupported() {
        return true;
      }
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["mock recorded speech"], { type: this.mimeType }),
        });
        this.onstop?.();
      }
    }
    Object.defineProperty(window, "MediaRecorder", { configurable: true, value: MockRecorder });
    Object.defineProperty(window, "AudioContext", { configurable: true, value: undefined });
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        cancel() {},
        getVoices: () => [],
        speak(utterance: SpeechSynthesisUtterance) {
          state.spoken.push({ text: utterance.text, lang: utterance.lang });
          utterance.onstart?.(new SpeechSynthesisEvent("start", { utterance }));
          setTimeout(() => utterance.onend?.(new SpeechSynthesisEvent("end", { utterance })), 50);
        },
      },
    });
  });
}

interface StatefulMockOptions {
  initialCartQty?: number;
  failChatWith503?: boolean;
  restaurantCount?: number;
  interruptAfterAdd?: boolean;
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
    const params = new URL(route.request().url()).searchParams;
    const limit = Number(params.get("limit") ?? 10);
    const offset = Number(params.get("offset") ?? 0);
    const total = options.restaurantCount ?? 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        city: params.get("city") || profile.city,
        pagination: { total, limit, offset, hasMore: offset + limit < total },
        results: Array.from({ length: options.restaurantCount ?? 1 }, (_, index) => ({
          id: `R${String(index + 1).padStart(3, "0")}`,
          name: `Chaat Hub ${index + 1}`,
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
              id: `D${String(index + 1).padStart(4, "0")}`,
              restaurantId: `R${String(index + 1).padStart(3, "0")}`,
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
        })).slice(offset, offset + limit),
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
      body: options.interruptAfterAdd
        ? [
            { type: "start", messageId: "partial-add" },
            {
              type: "tool-input-available",
              toolCallId: "add",
              toolName: "add_to_cart",
              input: { dish_id: "D0001", quantity: 1 },
            },
            {
              type: "tool-output-available",
              toolCallId: "add",
              output: { total_quantity: cartQty, total_inr: total },
            },
            { type: "error", errorText: "Provider request limit reached" },
          ]
            .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
            .join("") + "data: [DONE]\n\n"
        : sseBody,
    });
  });
}

async function installGroupMemberMock(page: Page, requireHostApproval: boolean) {
  await installStatefulBackendMock(page);
  const group = {
    id: "group-notifications",
    inviteCode: "member-notification-invite",
    title: "Team Dinner",
    status: "OPEN",
    requireHostApproval,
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
        userId: "host-notifications",
        name: "Host User",
        role: "HOST",
        approvalStatus: "APPROVED",
        joinedAt: new Date().toISOString(),
        approvedAt: new Date().toISOString() as string | null,
      },
    ],
    items: [],
    totalQuantity: 0,
    subtotalInr: 0,
    totalInr: 0,
    etaMinutes: null,
    exceedsHighValueThreshold: false,
    crossContaminationDisclaimer: "Declared allergens only.",
  };
  let failNextRead = false;
  let reads = 0;
  await page.route(/\/api\/groups\/member-notification-invite$/, async (route) => {
    reads++;
    if (failNextRead) {
      failNextRead = false;
      await route.fulfill({ status: 503, json: { error: { message: "Please retry" } } });
    } else await route.fulfill({ json: { group } });
  });
  await page.route(/\/api\/restaurants\/R001\/menu$/, (route) =>
    route.fulfill({ json: { dishes: [] } }),
  );
  return {
    group,
    reads: () => reads,
    failNext: () => {
      failNextRead = true;
    },
    join: (name = "Asha", userId = "friend-notifications") =>
      group.participants.push({
        userId,
        name,
        role: "PARTICIPANT",
        approvalStatus: requireHostApproval ? "PENDING" : "APPROVED",
        joinedAt: new Date().toISOString(),
        approvedAt: requireHostApproval ? null : new Date().toISOString(),
      }),
  };
}

test.describe("Phase 6 Twiggy Genie Full-Stack Web UI E2E", () => {
  test("sun and moon theme switch remembers the choice across workspace pages and reload", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/chat");
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByTestId("workspace-shell")).toHaveCSS(
      "background-color",
      "rgb(23, 23, 21)",
    );
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Switch to light mode", exact: true }),
    ).toBeVisible();
    await page.goto("/discover");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Cart (0)", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Your cart", exact: true })).toHaveCSS(
      "background-color",
      "rgb(23, 23, 21)",
    );
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Switch to light mode", exact: true }).click();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByTestId("workspace-shell")).toHaveCSS(
      "background-color",
      "rgb(250, 249, 246)",
    );
  });

  test("microphone detects language and turns spoken replies on without reading old replies", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    let transcriptions = 0;
    await page.route("**/api/voice/transcribe", (route) => {
      transcriptions++;
      expect(route.request().headers()["content-type"]).toContain("audio/webm");
      return route.fulfill({ json: { text: "मुझे दोसा दिखाओ", language: "hi-IN" } });
    });
    await page.route("**/api/chat", (route) =>
      route.fulfill({
        contentType: "text/event-stream",
        headers: { "x-vercel-ai-ui-message-stream": "v1" },
        body:
          [
            { type: "start", messageId: "hindi-reply" },
            { type: "text-start", id: "answer" },
            { type: "text-delta", id: "answer", delta: "आपके लिए दोसा उपलब्ध है।" },
            { type: "text-end", id: "answer" },
            { type: "finish", finishReason: "stop" },
          ]
            .map((event) => `data: ${JSON.stringify(event)}\n\n`)
            .join("") + "data: [DONE]\n\n",
      }),
    );
    await page.goto("/chat");
    await expect(page.getByRole("combobox", { name: "Voice language" })).toHaveCount(0);
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Read replies aloud", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
    await expect(page.getByLabel("Message Genie")).toHaveValue("मुझे दोसा दिखाओ");
    expect(transcriptions).toBe(1);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __voiceMock: { spoken: unknown[] } }).__voiceMock.spoken,
        ),
      )
      .toEqual([{ text: "आपके लिए दोसा उपलब्ध है।", lang: "hi-IN" }]);
    await page.getByRole("button", { name: "Read replies aloud", exact: true }).click();
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Read replies aloud", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: "Orders", exact: true }).click();
    await expect(page).toHaveURL(/\/orders$/);
    expect(transcriptions).toBe(1);
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __voiceMock: { stopped: number; spoken: unknown[] } })
            .__voiceMock,
      ),
    ).toMatchObject({ stopped: 2, spoken: [{ text: "आपके लिए दोसा उपलब्ध है।", lang: "hi-IN" }] });
  });

  test("voice recording stops at its limit, preserves the draft on failure and can retry", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    await page.clock.install();
    let attempts = 0;
    await page.route("**/api/voice/transcribe", (route) => {
      attempts++;
      return attempts === 1
        ? route.fulfill({
            status: 429,
            json: {
              error: {
                message: "Voice input has reached its limit. Try again later or type your message.",
              },
            },
          })
        : route.fulfill({ json: { text: "dosa please", language: "en-IN" } });
    });
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Keep my draft");
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.clock.runFor(30_000);
    await expect(page.getByTestId("voice-error-notice")).toContainText("reached its limit");
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep my draft");
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep my draft dosa please");
    await page.evaluate(() => {
      Object.assign(window, { __micAmplitude: 0.05 });
      class PauseAnalyserContext {
        resume() {
          return Promise.resolve();
        }
        close() {
          return Promise.resolve();
        }
        createMediaStreamSource() {
          return { connect() {} };
        }
        createAnalyser() {
          return {
            fftSize: 512,
            getFloatTimeDomainData(samples: Float32Array) {
              samples.fill((window as unknown as { __micAmplitude: number }).__micAmplitude);
            },
          };
        }
      }
      Object.defineProperty(window, "AudioContext", {
        configurable: true,
        value: PauseAnalyserContext,
      });
    });
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.clock.runFor(300);
    await page.evaluate(() => {
      Object.assign(window, { __micAmplitude: 0 });
    });
    await page.clock.runFor(1800);
    await expect(page.getByLabel("Message Genie")).toHaveValue(
      "Keep my draft dosa please dosa please",
    );
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(page.getByRole("button", { name: "Start Voice", exact: true })).toBeVisible();
    await page.clock.runFor(30_000);
    expect(attempts).toBe(3);
    await expect(page.getByLabel("Message Genie")).toHaveValue("");
  });

  test("a temporary voice 503 retries the same recording once and appends the transcript only once", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    await page.clock.install();
    const recordings: Buffer[] = [];
    await page.route("**/api/voice/transcribe", (route) => {
      recordings.push(route.request().postDataBuffer()!);
      return recordings.length === 1
        ? route.fulfill({
            status: 503,
            headers: { "Retry-After": "1" },
            json: {
              error: {
                code: "VOICE_UNAVAILABLE",
                message: "Voice is temporarily busy.",
                retryable: true,
              },
            },
          })
        : route.fulfill({ json: { text: "dosa please", language: "en-IN" } });
    });
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Keep my draft");
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
    await expect.poll(() => recordings.length).toBe(1);
    await page.clock.runFor(2500);
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep my draft dosa please");
    expect(recordings).toHaveLength(2);
    expect(recordings[1]).toEqual(recordings[0]);
    await page.clock.runFor(30_000);
    expect(recordings).toHaveLength(2);
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep my draft dosa please");
  });

  for (const width of [390, 320]) {
    test(`failed voice attempts keep the recording for manual retry at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await installStatefulBackendMock(page);
      await installVoiceMock(page);
      await page.clock.install();
      const uploads: Buffer[] = [];
      await page.route("**/api/voice/transcribe", (route) => {
        uploads.push(route.request().postDataBuffer()!);
        return uploads.length <= 2
          ? route.fulfill({
              status: 503,
              json: { error: { message: "Voice is temporarily busy.", retryable: true } },
            })
          : route.fulfill({ json: { text: "dosa please", language: "en-IN" } });
      });
      await page.goto("/chat");
      await page.getByLabel("Message Genie").fill("Keep this draft");
      await page.getByRole("button", { name: "Start Voice", exact: true }).click();
      await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
      await expect(page.getByTestId("voice-transcript-banner")).toHaveText("Retrying…");
      await page.clock.runFor(2000);
      const retry = page.getByRole("button", { name: "Retry recording", exact: true });
      await expect(retry).toBeVisible();
      await expect(page.getByLabel("Message Genie")).toHaveValue("Keep this draft");
      await page.getByLabel("Message Genie").fill("Updated draft");
      await retry.click();
      await expect(page.getByLabel("Message Genie")).toHaveValue("Updated draft dosa please");
      expect(uploads).toHaveLength(3);
      expect(uploads.every((upload) => upload.equals(uploads[0]!))).toBe(true);
      expect(
        await page.evaluate(
          () => (window as unknown as { __voiceMock: { stopped: number } }).__voiceMock.stopped,
        ),
      ).toBe(1);
      await expect(retry).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      );
      await expect(page.getByRole("button", { name: "Cart (0)", exact: true })).toBeVisible();
    });
  }

  test("cancelling voice recovery clears the upload and prevents a delayed retry", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    await page.clock.install();
    let uploads = 0;
    await page.route("**/api/voice/transcribe", (route) => {
      uploads++;
      return route.fulfill({
        status: 504,
        json: { error: { code: "VOICE_TIMEOUT", message: "Voice timed out.", retryable: true } },
      });
    });
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Keep my draft");
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
    await expect(page.getByTestId("voice-transcript-banner")).toHaveText("Retrying…");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.clock.runFor(120_000);
    expect(uploads).toBe(1);
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep my draft");
    await expect(page.getByRole("button", { name: "Retry recording", exact: true })).toHaveCount(0);
    await expect(page.getByTestId("voice-transcript-banner")).toHaveCount(0);
  });

  test("leaving chat during voice backoff cancels the retry and ignores the saved recording", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    await page.clock.install();
    let uploads = 0;
    await page.route("**/api/voice/transcribe", (route) => {
      uploads++;
      return route.fulfill({ status: 503, json: { error: { retryable: true } } });
    });
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Keep this draft");
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
    await expect(page.getByTestId("voice-transcript-banner")).toHaveText("Retrying…");
    await page.getByRole("link", { name: "Orders", exact: true }).click();
    await expect(page).toHaveURL(/\/orders$/);
    await page.clock.runFor(120_000);
    expect(uploads).toBe(1);
    await page.getByRole("link", { name: "Back to chat", exact: true }).click();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep this draft");
    await expect(page.getByRole("button", { name: "Retry recording", exact: true })).toHaveCount(0);
  });

  test("a pending microphone permission request can be cancelled and a late stream is released", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    await page.goto("/chat");
    await page.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () =>
        new Promise((resolve) => {
          Object.assign(window, {
            __grantLateMic: () =>
              resolve({
                getTracks: () => [
                  {
                    stop: () => {
                      (window as unknown as { __voiceMock: { stopped: number } }).__voiceMock
                        .stopped++;
                    },
                  },
                ],
              } as unknown as MediaStream),
          });
        });
    });
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await expect(page.getByTestId("voice-transcript-banner")).toHaveText("Allow microphone…");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.evaluate(() =>
      (window as unknown as { __grantLateMic: () => void }).__grantLateMic(),
    );
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __voiceMock: { stopped: number } }).__voiceMock.stopped,
        ),
      )
      .toBe(1);
    await expect(page.getByRole("button", { name: "Start Voice", exact: true })).toBeEnabled();
    await expect(page.getByTestId("voice-transcript-banner")).toHaveCount(0);
  });

  for (const requireHostApproval of [true, false]) {
    test(`host sees member notifications for ${requireHostApproval ? "join requests" : "direct joins"}`, async ({
      page,
    }) => {
      const backend = await installGroupMemberMock(page, requireHostApproval);
      await page.clock.install();
      await page.goto(`/group/${backend.group.inviteCode}`);
      const dot = page.getByTestId("member-notification-dot");
      await expect(page.getByRole("button", { name: "Members (1)", exact: true })).toBeVisible();
      await expect(dot).toHaveCount(0);
      const initialReads = backend.reads();
      backend.join();
      await page.clock.runFor(5000);
      const members = page.getByRole("button", { name: "Members (2)", exact: true });
      await expect(members).toBeVisible();
      await expect(dot).toBeVisible();
      const message = requireHostApproval
        ? "Asha requested to join Team Dinner."
        : "Asha joined Team Dinner.";
      await expect(page.getByRole("status").filter({ hasText: message })).toBeVisible();
      await expect(members).toHaveAccessibleDescription(message);
      expect(backend.reads()).toBeGreaterThan(initialReads);
      backend.failNext();
      await page.clock.runFor(5000);
      await expect(dot).toBeVisible();
      await page.clock.runFor(5000);
      await expect(page.getByText(message, { exact: true })).toHaveCount(1);
      await page.getByRole("button", { name: "View members", exact: true }).click();
      const drawer = page.getByRole("dialog", { name: "Group members", exact: true });
      await expect(drawer.getByText("Asha", { exact: true })).toBeVisible();
      await expect(
        drawer
          .getByText(requireHostApproval ? "Awaiting approval" : "Ready to order", { exact: true })
          .last(),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dot).toHaveCount(0);
      await page.clock.runFor(5000);
      await expect(dot).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("button", { name: "Members (2)", exact: true })).toBeVisible();
      await expect(dot).toHaveCount(0);
      await page.goto("/orders");
      backend.join("Kiran", "second-friend-notifications");
      await page.goto(`/group/${backend.group.inviteCode}`);
      await expect(page.getByRole("button", { name: "Members (3)", exact: true })).toBeVisible();
      await expect(dot).toBeVisible();
      await expect(
        page.getByText(
          requireHostApproval
            ? "Kiran requested to join Team Dinner."
            : "Kiran joined Team Dinner.",
          { exact: true },
        ),
      ).toBeVisible();
      await page.getByRole("button", { name: "Members (3)", exact: true }).click();
      backend.join("Nikhil", "third-friend-notifications");
      await page.clock.runFor(5000);
      await expect(drawer.getByText("Nikhil", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dot).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole("button", { name: "Members (4)", exact: true })).toBeVisible();
      await expect(dot).toHaveCount(0);
    });
  }

  test("existing pending requests alert the host without notifying other members", async ({
    page,
  }) => {
    const backend = await installGroupMemberMock(page, true);
    backend.join();
    backend.join("Kiran", "second-friend-notifications");
    await page.goto(`/group/${backend.group.inviteCode}`);
    await expect(page.getByTestId("member-notification-dot")).toBeVisible();
    await expect(
      page.getByText("2 people requested to join Team Dinner.", { exact: true }),
    ).toBeVisible();
    backend.group.isHost = false;
    backend.group.myApprovalStatus = "PENDING";
    await page.reload();
    await expect(page.getByRole("button", { name: "Members (3)", exact: true })).toBeVisible();
    await expect(page.getByTestId("member-notification-dot")).toHaveCount(0);
    await expect(
      page.getByText("2 people requested to join Team Dinner.", { exact: true }),
    ).toHaveCount(0);
  });

  test("an interrupted model reply after adding still opens review without duplicating the dish", async ({
    page,
  }) => {
    await installStatefulBackendMock(page, { interruptAfterAdd: true });
    let addedAgain = false;
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/cart")
        addedAgain = true;
    });
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("I choose Masala Dosa");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const popup = page.getByRole("dialog", { name: "Review your order", exact: true });
    await expect(popup).toBeVisible();
    await expect(popup.getByText("1x Masala Dosa", { exact: true })).toBeVisible();
    expect(addedAgain).toBe(false);
    await popup.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
  });
  for (const width of [1440, 390, 320]) {
    test(`selecting a recommendation opens the review popup at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installStatefulBackendMock(page);
      await page.route("**/api/chat", async (route) => {
        const chunks = [
          { type: "start", messageId: "recommendations" },
          {
            type: "tool-input-available",
            toolCallId: "search",
            toolName: "search_restaurants",
            input: {},
          },
          {
            type: "tool-output-available",
            toolCallId: "search",
            output: {
              city: "Bengaluru",
              results: [
                {
                  restaurant_id: "R001",
                  name: "Chaat Hub 1",
                  city: "Bengaluru",
                  cuisine: "South Indian",
                  rating: 4.7,
                  estimated_eta_minutes: 25,
                  is_open: true,
                  matching_dishes: [
                    {
                      dish_id: "D0001",
                      name: "Masala Dosa",
                      veg_type: "veg",
                      jain_friendly: false,
                      spice_level: 2,
                      allergens: [],
                      price_inr: 343,
                      eta_minutes: 25,
                      safe_for_user: true,
                    },
                  ],
                },
              ],
            },
          },
          { type: "text-start", id: "answer" },
          { type: "text-delta", id: "answer", delta: "Which dish would you like?" },
          { type: "text-end", id: "answer" },
          { type: "finish" },
        ];
        await route.fulfill({
          contentType: "text/event-stream",
          headers: { "x-vercel-ai-ui-message-stream": "v1" },
          body:
            chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
            "data: [DONE]\n\n",
        });
      });
      let placements = 0;
      page.on("request", (request) => {
        if (request.method() === "POST" && new URL(request.url()).pathname === "/api/orders")
          placements++;
      });
      await page.goto("/chat");
      await page.getByLabel("Message Genie").fill("Suggest breakfast");
      await page.getByRole("button", { name: "Send", exact: true }).click();
      const add = page.getByRole("button", { name: "+ Add", exact: true });
      await expect(add).toBeEnabled();
      await expect(page.getByRole("button", { name: "Cart (0)", exact: true })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await add.click();
      const popup = page.getByRole("dialog", { name: "Review your order", exact: true });
      await expect(popup).toBeVisible();
      await expect(popup.getByText("1x Masala Dosa", { exact: true })).toBeVisible();
      await expect(popup.getByRole("button", { name: /^Place order/ })).toBeInViewport();
      expect(placements).toBe(0);
      expect(await popup.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      if (width === 320) {
        await page.setViewportSize({ width, height: 480 });
        const place = popup.getByRole("button", { name: /^Place order/ });
        await place.scrollIntoViewIfNeeded();
        await expect(place).toBeInViewport();
      }
      await popup.getByRole("button", { name: "Back to cart", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: "Your cart", exact: true }).getByText("1x Masala Dosa"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();
    });
  }

  test("chat follows late reply growth, keeps review compact and respects scrollback", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await installStatefulBackendMock(page, { initialCartQty: 1 });
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Preview my meal");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    const review = page.getByTestId("order-confirmation-card");
    await expect(review).toBeVisible();
    const transcript = page.getByRole("log", { name: "Conversation", exact: true });
    const reply = page.getByTestId("assistant-message");
    // A tool result can grow after React has committed the streamed reply.
    await reply.evaluate((node) => {
      const content = document.createElement("div");
      content.style.height = "1400px";
      content.textContent = "More meal details loaded";
      node.prepend(content);
    });
    await expect
      .poll(() =>
        transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight),
      )
      .toBeLessThan(5);
    const bounds = (await review.boundingBox())!;
    expect(bounds.width).toBeLessThanOrEqual(560);
    expect(bounds.height).toBeLessThan(370);
    await expect(review.getByRole("button", { name: /^Place order/ })).toBeInViewport();
    const popup = page.getByRole("dialog", { name: "Review your order", exact: true });
    await expect(popup).toBeVisible();
    await popup.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: "Cart (1)", exact: true })).toBeVisible();

    await transcript.hover();
    await page.mouse.wheel(0, -700);
    await expect
      .poll(() =>
        transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight),
      )
      .toBeGreaterThan(250);
    const scrollTop = await transcript.evaluate((node) => node.scrollTop);
    await reply.evaluate((node) => {
      const content = document.createElement("div");
      content.style.height = "300px";
      node.append(content);
    });
    await page.waitForTimeout(150);
    expect(await transcript.evaluate((node) => node.scrollTop)).toBeCloseTo(scrollTop, 0);
    const jump = page.getByRole("button", { name: "Jump to latest", exact: true });
    await jump.click();
    await expect
      .poll(() =>
        transcript.evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight),
      )
      .toBeLessThan(5);
  });

  test("all city restaurants stay in one swipe row without page controls", async ({ page }) => {
    await installStatefulBackendMock(page, { restaurantCount: 18 });
    await page.goto("/discover");
    const rail = page.getByRole("region", { name: "Restaurants", exact: true });
    await expect(rail.getByRole("article")).toHaveCount(18);
    await expect(page.getByText(/^\d+\/\d+$/)).toHaveCount(0);
    const firstImages = await rail
      .locator("img")
      .evaluateAll((images) => images.slice(0, 3).map((image) => image.getAttribute("src")));
    expect(new Set(firstImages).size).toBe(3);
    await expect(page.getByRole("button", { name: "Previous", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next", exact: true })).toHaveCount(0);
    await rail.getByRole("article", { name: "Chaat Hub 18", exact: true }).scrollIntoViewIfNeeded();
    await expect(rail.getByRole("article", { name: "Chaat Hub 18", exact: true })).toBeInViewport();
  });

  test("an unavailable cuisine shows a simple empty state without searching other cities", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    const requestedCities: string[] = [];
    await page.route("**/api/restaurants?**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("cuisine") !== "Biryani") return route.fallback();
      const city = params.get("city") || "Bengaluru";
      requestedCities.push(city);
      const available = city === "Hyderabad";
      if (city !== "Bengaluru") {
        expect(params.get("maxPrice")).toBe("350");
        expect(params.get("maxSpiceLevel")).toBe("4");
        expect(params.get("openOnly")).toBe("true");
      }
      await route.fulfill({
        json: {
          city,
          pagination: { total: available ? 1 : 0 },
          results: available
            ? [
                {
                  id: "R004",
                  name: "Nizam Kitchen 4",
                  city,
                  cuisine: "Biryani",
                  isOpen: true,
                  rating: 4.5,
                  estimatedEtaMinutes: 25,
                  minMatchingPriceInr: 250,
                  matchingDishes: [
                    { id: "D0076", name: "Paneer Biryani", priceInr: 250, safeForUser: true },
                  ],
                },
              ]
            : [],
        },
      });
    });
    await page.goto("/discover");
    await page.getByLabel("Maximum price INR").fill("350");
    await page.getByLabel("Maximum spice level").selectOption("4");
    await page.getByLabel("Cuisine filter").selectOption("Biryani");
    await expect(page.getByText("No matches found.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("City filter")).toHaveValue("");
    await expect(page.getByRole("button", { name: /^Browse / })).toHaveCount(0);
    await expect(page.getByText("Matching menus in", { exact: true })).toHaveCount(0);
    expect(requestedCities.every((city) => city === "Bengaluru")).toBe(true);
    await page.getByLabel("City filter").selectOption("Hyderabad");
    await expect(page.getByLabel("City filter")).toHaveValue("Hyderabad");
    await expect(page.getByRole("article", { name: "Nizam Kitchen 4", exact: true })).toContainText(
      "Paneer Biryani",
    );
    await expect(page.getByLabel("Maximum price INR")).toHaveValue("350");
  });

  test("workspace navigation preserves the conversation and draft across meal, group and order panels", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);
    await page.route("**/api/groups", (route) => route.fulfill({ json: { groups: [] } }));
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Keep this draft while I browse");
    await page.getByRole("button", { name: "Cart (0)", exact: true }).click();
    await page.getByRole("link", { name: "browse menus", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Your cart", exact: true })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to chat", exact: true }).click();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Keep this draft while I browse");
    await page.getByLabel("Message Genie").fill("Preview my meal");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByTestId("assistant-message")).toContainText("Prepared preview");
    await page
      .getByRole("dialog", { name: "Review your order", exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await page.getByLabel("Message Genie").fill("Keep this draft while I browse");
    const sidebar = page.getByRole("complementary", { name: "Conversation history" });
    for (const [link, heading] of [
      ["Discover meals", "Discover Restaurants & Menus"],
      ["Group orders", "Group Orders"],
      ["Orders", "Order History"],
    ]) {
      await sidebar.getByRole("link", { name: link, exact: true }).click();
      await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
      await expect(sidebar).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
      await page.getByRole("link", { name: "Back to chat", exact: true }).click();
      await expect(page.getByLabel("Message Genie")).toHaveValue("Keep this draft while I browse");
      await expect(page.getByTestId("assistant-message")).toContainText("Prepared preview");
    }
  });

  test("meal suggestions sit above the chat composer", async ({ page }) => {
    await installStatefulBackendMock(page);
    await page.goto("/chat");
    const suggestions = page.getByRole("button", { name: "Under ₹300", exact: true });
    await expect(suggestions).toBeVisible();
    const chipBox = await suggestions.boundingBox();
    const inputBox = await page.getByLabel("Message Genie").boundingBox();
    expect(chipBox!.y + chipBox!.height).toBeLessThan(inputBox!.y);
  });

  test("mobile workspace navigation closes the sidebar and preserves the draft", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await installStatefulBackendMock(page);
    await page.route("**/api/groups", (route) => route.fulfill({ json: { groups: [] } }));
    await page.goto("/chat");
    await page.getByLabel("Message Genie").fill("Keep my Hindi draft: कम मसाले वाला खाना");
    await page.getByRole("button", { name: "History", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Conversation history drawer", exact: true });
    await drawer.getByRole("link", { name: "Discover meals", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Discover Restaurants & Menus", exact: true }),
    ).toBeVisible();
    await expect(drawer).toHaveCount(0);
    await page.getByRole("link", { name: "Back to chat", exact: true }).click();
    await expect(page.getByLabel("Message Genie")).toHaveValue(
      "Keep my Hindi draft: कम मसाले वाला खाना",
    );
    await page.getByRole("button", { name: "History", exact: true }).click();
    await drawer.getByRole("link", { name: "Group orders", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Create Group Link", exact: true }),
    ).toBeEnabled();
    const panel = page.getByTestId("workspace-content");
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    for (const select of await page
      .getByRole("region", { name: "Group orders", exact: true })
      .getByRole("combobox")
      .all()) {
      const box = (await select.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
  });

  test("restaurant cards support buttons, keyboard and native touch swipes", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    try {
      const page = await context.newPage();
      await installStatefulBackendMock(page, { restaurantCount: 6 });
      await page.route("**/api/restaurants/R002/menu", (route) =>
        route.fulfill({
          json: {
            dishes: [
              {
                id: "D0002",
                restaurantId: "R002",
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
        }),
      );
      await page.goto("/discover");
      const rail = page.getByRole("region", { name: "Restaurants", exact: true });
      await expect(rail).toBeVisible();
      await page.getByRole("button", { name: "Next restaurant", exact: true }).click();
      await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(30);
      await rail.press("ArrowLeft");
      await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeLessThan(5);
      await rail.scrollIntoViewIfNeeded();
      const box = (await rail.boundingBox())!;
      const cdp = await context.newCDPSession(page);
      const x = box.x + box.width - 30;
      const y = box.y + 70;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++)
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: x - i * 30, y }],
        });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => rail.evaluate((node) => node.scrollLeft)).toBeGreaterThan(30);
      await expect(
        page.getByRole("button", { name: "Previous restaurant", exact: true }),
      ).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.getByRole("button", { name: "View Full Menu", exact: true }).nth(1).click();
      const menu = page.getByRole("dialog", { name: "Chaat Hub 2 menu", exact: true });
      await expect(menu).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("long group and order histories scroll inside the workspace", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await installStatefulBackendMock(page);
    await page.route("**/api/groups", (route) =>
      route.fulfill({
        json: {
          groups: Array.from({ length: 30 }, (_, index) => ({
            id: `group-${index}`,
            inviteCode: `past-group-${index}`,
            title: `Past meal ${index + 1}`,
            restaurantName: "Chaat Hub 1",
            status: "EXPIRED",
            isHost: true,
            myApprovalStatus: "APPROVED",
            participantCount: 2,
            itemCount: 1,
            totalInr: 343,
          })),
        },
      }),
    );
    await page.route(/\/api\/orders\?/, (route) =>
      route.fulfill({
        json: {
          orders: Array.from({ length: 30 }, (_, index) => ({
            orderId: `past-order-${index}`,
            status: "DELIVERED",
            restaurant: {
              id: "R001",
              name: `Past restaurant ${index + 1}`,
              city: "Bengaluru",
              cuisine: "South Indian",
            },
            totalInr: 343,
            etaMinutes: 25,
            remainingMinutes: 0,
            placedAt: new Date().toISOString(),
            items: [{ dishId: "D0001", name: "Masala Dosa", quantity: 1 }],
          })),
        },
      }),
    );
    await page.goto("/group");
    const groups = page.getByRole("region", { name: "Group order history", exact: true });
    await expect(groups).toBeVisible();
    expect(await groups.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await groups.press("End");
    await expect.poll(() => groups.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect(groups.getByRole("link").last()).toBeInViewport();
    await page
      .getByRole("complementary", { name: "Conversation history" })
      .getByRole("link", { name: "Orders", exact: true })
      .click();
    const orders = page.getByRole("region", { name: "Order history", exact: true });
    await expect(orders).toBeVisible();
    expect(await orders.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await orders.press("End");
    await expect.poll(() => orders.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect(orders.getByText("Past restaurant 30", { exact: true })).toBeInViewport();
  });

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
        name: "Good food. Great mood.",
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

  test("landing food search preserves the dish and city through sign-in", async ({ page }) => {
    await installStatefulBackendMock(page);
    let signedIn = false;
    await page.route(/\/api\/(?:profile|cart|orders)(?:\?|$)/, async (route) => {
      if (signedIn) return route.fallback();
      await route.fulfill({ status: 401, json: { error: { message: "Sign in" } } });
    });
    await page.route("**/api/auth/login", async (route) => {
      signedIn = true;
      await route.fallback();
    });
    const searches: URLSearchParams[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/api/restaurants") searches.push(url.searchParams);
    });
    await page.goto("/");
    await page.getByLabel("Your city", { exact: true }).selectOption("Mumbai");
    await page.getByLabel("Search food or restaurants").fill("biryani");
    await page.getByRole("button", { name: "Find food", exact: true }).click();
    await page.waitForURL((url) => {
      const next = new URL(url.searchParams.get("next") ?? "/", url.origin);
      return (
        url.pathname === "/login" &&
        next.pathname === "/discover" &&
        next.searchParams.get("city") === "Mumbai" &&
        next.searchParams.get("query") === "biryani"
      );
    });
    await page.getByLabel("Email").fill("asha@example.com");
    await page.getByLabel("Password", { exact: true }).fill("StrongPassword123!");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByLabel("Search dish or restaurant")).toHaveValue("biryani");
    await expect(page.getByLabel("City filter")).toHaveValue("Mumbai");
    await expect
      .poll(() =>
        searches.some(
          (params) => params.get("city") === "Mumbai" && params.get("query") === "biryani",
        ),
      )
      .toBe(true);
    await expect(page.getByRole("button", { name: "Cart (0)", exact: true })).toBeVisible();
    await page.goto("/");
    await page.getByLabel("Your city", { exact: true }).selectOption("Hyderabad");
    await page.getByRole("button", { name: "Explore biryani", exact: true }).click();
    await expect(page.getByLabel("City filter")).toHaveValue("Hyderabad");
    await expect(page.getByLabel("Cuisine filter")).toHaveValue("Biryani");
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
    await expect(page.getByLabel(/Latitude|Longitude/)).toHaveCount(0);
    await page.getByLabel("Delivery Address").fill("100 Feet Road, Indiranagar");
    const saveRequest = page.waitForRequest(
      (request) => request.url().endsWith("/api/profile") && request.method() === "PATCH",
    );
    await page.getByRole("button", { name: "Save Profile" }).click();
    const savedPayload = (await saveRequest).postDataJSON();
    expect(savedPayload).not.toHaveProperty("lat");
    expect(savedPayload).not.toHaveProperty("lng");
    await expect(page.getByText(/Profile saved/)).toBeVisible();
  });

  test("discover, chat ordering, live cart edits, explicit confirmation, tracking & cancellation work", async ({
    page,
  }) => {
    await installStatefulBackendMock(page);

    // 1. Discover & add item to cart
    await page.goto("/discover");
    await expect(page.getByText("Chaat Hub 1")).toBeVisible();
    await page
      .getByRole("button", { name: "Add Masala Dosa from Chaat Hub 1", exact: true })
      .click();
    await page.getByRole("button", { name: "Cart (1)", exact: true }).click();
    await expect(page.getByText("1x Masala Dosa")).toBeVisible();

    // 2. Live cart quantity increment
    await page.getByLabel("Increase quantity of Masala Dosa").click();
    await expect(page.getByText("2x Masala Dosa")).toBeVisible();
    await page.keyboard.press("Escape");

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
    await installStatefulBackendMock(page);
    await installVoiceMock(page);
    await page.route("**/api/voice/transcribe", (route) =>
      route.fulfill({ json: { text: "Haan, order kar do", language: "hi-IN" } }),
    );
    await page.goto("/chat");
    await expect(page.getByTestId("meal-time-greeting")).toBeVisible();
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await page.getByRole("button", { name: "Stop Voice", exact: true }).click();
    await expect(page.getByLabel("Message Genie")).toHaveValue("Haan, order kar do");
    await page.evaluate(() => {
      (window as unknown as { __voiceMock: { denied: boolean } }).__voiceMock.denied = true;
    });
    await page.getByRole("button", { name: "Start Voice", exact: true }).click();
    await expect(page.getByTestId("voice-error-notice")).toContainText("permission denied");
    await page.evaluate(() => {
      Object.defineProperty(window, "MediaRecorder", { configurable: true, value: undefined });
    });
    await page.getByRole("link", { name: "Orders", exact: true }).click();
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(page.getByTestId("voice-unsupported-notice")).toBeVisible();
  });

  test("group creation uses the shared restaurant cards and keeps setup in a drawer", async ({
    page,
  }) => {
    await installStatefulBackendMock(page, { restaurantCount: 3 });
    await page.route("**/api/groups", async (route) => {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toEqual({
          restaurantId: "R002",
          title: "Friday dinner",
          expiresInMinutes: 45,
          requireHostApproval: true,
        });
        return route.fulfill({ json: { group: { inviteCode: "new-group-invite" } } });
      }
      await route.fulfill({ json: { groups: [] } });
    });
    await page.route("**/api/groups/new-group-invite", (route) =>
      route.fulfill({ status: 403, json: { error: { message: "Join this group" } } }),
    );
    await page.goto("/group");
    await page.getByRole("button", { name: "Select Chaat Hub 2", exact: true }).click();
    await expect(page.getByText(/^\d+\/\d+$/)).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Select Chaat Hub 2", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Create Group Link", exact: true }).click();
    const setup = page.getByRole("dialog", { name: "Start a group order", exact: true });
    await expect(setup).toContainText("Chaat Hub 2");
    await setup.getByLabel("Group Title", { exact: true }).fill("Friday dinner");
    await setup.getByLabel("Link Expiry (minutes)", { exact: true }).fill("45");
    await setup.getByRole("button", { name: "Create Group Link", exact: true }).click();
    await page.waitForURL("**/group/new-group-invite");
  });

  for (const highValue of [false, true]) {
    test(`group ordering preserves approval, restaurant choice and ${highValue ? "budget and high-value confirmation" : "explicit confirmation"}`, async ({
      page,
    }) => {
      await installStatefulBackendMock(page, { restaurantCount: 3 });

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
        const quantity = (route.request().postDataJSON() as { quantity: number }).quantity;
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
            quantity,
            unitPriceInr: 343,
            lineTotalInr: 343 * quantity,
            canRemove: true,
          },
        ];
        groupState.totalQuantity = quantity;
        groupState.subtotalInr = 343 * quantity;
        groupState.totalInr = 343 * quantity;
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
                  quantity: groupState.totalQuantity,
                  unitPriceInr: 343,
                  lineTotalInr: groupState.totalInr,
                },
              ],
              subtotalInr: groupState.subtotalInr,
              totalInr: groupState.totalInr,
              etaMinutes: 25,
              defaultBudgetInr: 500,
              orderBudgetInr: null,
              requiresDefaultBudgetConfirmation: highValue,
              requiresHighValueConfirmation: highValue,
              crossContaminationDisclaimer: groupState.crossContaminationDisclaimer,
            },
          }),
        });
      });

      let acknowledged = false;
      await page.route(/\/api\/groups\/[^/]+\/acknowledge$/, async (route) => {
        expect(route.request().postDataJSON()).toEqual({
          confirmationId: "grp-conf-1",
          confirmHighValue: true,
          confirmDefaultBudgetExceeded: true,
        });
        acknowledged = true;
        await route.fulfill({ json: { acknowledged: true } });
      });
      await page.route(/\/api\/groups\/[^/]+\/place$/, async (route) => {
        expect(acknowledged).toBe(highValue);
        expect(route.request().postDataJSON()).toEqual({
          confirmationId: "grp-conf-1",
          ...(highValue ? { confirmHighValue: true, confirmDefaultBudgetExceeded: true } : {}),
        });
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
      await expect(page.getByRole("heading", { name: "Team Dinner", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Change restaurant", exact: true }).click();
      const picker = page.getByTestId("group-restaurant-picker");
      await expect(picker.locator("img")).toHaveCount(3);
      await expect(
        picker.getByRole("button", { name: "Select Chaat Hub 1", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "Keep this restaurant", exact: true }).click();
      await page.getByRole("button", { name: "Members (2)", exact: true }).click();
      const members = page.getByRole("dialog", { name: "Group members", exact: true });
      await members.getByRole("button", { name: "Approve", exact: true }).click();
      await expect(page.getByText("Participant marked APPROVED.")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(members).toHaveCount(0);
      await page.getByLabel("Search group menu").fill("Dosa");
      for (let count = 0; count < (highValue ? 7 : 1); count++) {
        await page.getByRole("button", { name: "+ Add", exact: true }).click();
        await expect(page.getByRole("button", { name: /^Group cart/ })).toContainText(
          `(${count + 1})`,
        );
      }
      if (!highValue) {
        let switchRequests = 0;
        page.on("request", (request) => {
          if (
            request.method() === "PATCH" &&
            request.url().endsWith(`/api/groups/${groupState.inviteCode}`)
          )
            switchRequests++;
        });
        await page.getByRole("button", { name: "Change restaurant", exact: true }).click();
        await picker.getByRole("button", { name: "Select Chaat Hub 2", exact: true }).click();
        await expect(picker.getByRole("alert")).toContainText("clear 1 items");
        await page.getByRole("button", { name: "Keep current restaurant", exact: true }).click();
        expect(switchRequests).toBe(0);
        await expect(page.getByRole("button", { name: /^Group cart/ })).toContainText("(1)");
        await page.getByRole("button", { name: "Keep this restaurant", exact: true }).click();
      }
      await page.getByRole("button", { name: /^Group cart/ }).click();
      const cart = page.getByRole("dialog", { name: "Group cart", exact: true });
      await expect(cart).toContainText(`${highValue ? 7 : 1}x Masala Dosa`);
      await cart.getByRole("button", { name: "Review group order", exact: true }).click();
      await expect(page.getByTestId("group-confirmation-card")).toBeVisible();
      const place = cart.getByRole("button", { name: /^Place group order/ });
      if (highValue) {
        await expect(place).toBeDisabled();
        await cart.getByLabel(/Exceeds host default budget/).check();
        await expect(place).toBeDisabled();
        await cart.getByTestId("group-high-value-checkbox").check();
      }
      await place.click();
      await page.waitForURL("**/orders/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    });
  }
});
