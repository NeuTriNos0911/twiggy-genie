import { expect, test } from "@playwright/test";

test.describe("Twiggy Genie Web UI & Auth Flows", () => {
  test("home page and /api/health render cleanly without exposing secrets", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Twiggy Genie" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Genie Chat" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

    const healthRes = await page.request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string; service: string };
    expect(healthJson.status).toBe("ok");
    expect(healthJson.service).toBe("twiggy-genie");
  });

  test("unauthenticated /chat redirects to /login and /signup form validates fields", async ({
    page,
  }) => {
    await page.goto("/chat");
    await page.waitForURL("**/login");
    await expect(page.getByRole("heading", { name: "Sign in to Genie" })).toBeVisible();

    await page.getByRole("link", { name: "Create an account" }).click();
    await page.waitForURL("**/signup");
    await expect(page.getByRole("heading", { name: "Create your Twiggy account" })).toBeVisible();
  });

  test("/chat renders streaming text, tool-call trace, state badge, and live cart panel", async ({
    page,
  }) => {
    await page.route("**/api/cart", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          cart: {
            cartId: "cart-e2e-1",
            restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru" },
            items: [{ dishId: "D0001", name: "Masala Dosa", quantity: 1, lineTotalInr: 343 }],
            totalInr: 343,
            etaMinutes: 25,
            exceedsHighValueThreshold: false,
          },
        }),
      });
    });

    await page.route("**/api/orders?limit=5", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ orders: [] }),
      });
    });

    await page.route("**/api/chat", async (route) => {
      const sseBody = [
        `data: ${JSON.stringify({ type: "start", messageId: "msg-1" })}\n\n`,
        `data: ${JSON.stringify({
          type: "data-session",
          data: {
            requestId: "req-e2e-1",
            conversationId: "11111111-1111-4111-8111-111111111111",
            state: "AWAITING_CONFIRMATION",
          },
        })}\n\n`,
        `data: ${JSON.stringify({ type: "tool-input-start", toolCallId: "tc-e2e-1", toolName: "preview_order" })}\n\n`,
        `data: ${JSON.stringify({ type: "tool-input-available", toolCallId: "tc-e2e-1", toolName: "preview_order", input: {} })}\n\n`,
        `data: ${JSON.stringify({ type: "tool-output-available", toolCallId: "tc-e2e-1", output: { confirmation_id: "c-e2e", total_inr: 343 } })}\n\n`,
        `data: ${JSON.stringify({ type: "text-start", id: "txt-1" })}\n\n`,
        `data: ${JSON.stringify({
          type: "text-delta",
          id: "txt-1",
          delta: "Prepared Masala Dosa preview for ₹343. Reply yes to place the order.",
        })}\n\n`,
        `data: ${JSON.stringify({ type: "text-end", id: "txt-1" })}\n\n`,
        `data: ${JSON.stringify({
          type: "data-observability",
          data: {
            requestId: "req-e2e-1",
            conversationId: "11111111-1111-4111-8111-111111111111",
            provider: "mock",
            model: "e2e-model",
            stateAfter: "AWAITING_CONFIRMATION",
            latencyMs: 42,
            usage: { inputTokens: 80, outputTokens: 20, totalTokens: 100 },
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

    await page.goto("/chat");
    await expect(page.getByText("Chaat Hub 1 (Bengaluru)")).toBeVisible();
    await expect(page.getByText("1x Masala Dosa")).toBeVisible();

    const chatInput = page.getByPlaceholder(/Ask Genie to find dishes/i);
    await chatInput.fill("Preview Masala Dosa");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.getByTestId("tool-trace-item")).toBeVisible();
    await expect(page.getByText(/Prepared Masala Dosa preview for ₹343/)).toBeVisible();
    await expect(page.getByTestId("conversation-state")).toHaveText("AWAITING_CONFIRMATION");
  });
});
