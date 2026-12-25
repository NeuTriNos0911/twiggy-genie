import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildGenieSystemPrompt } from "@/agent/prompt";
import {
  classifyUserConfirmationIntent,
  conversationStatePayloadSchema,
  updateConstraintsFromUserText,
} from "@/agent/state";
import { gradeIntentOutcome } from "@/eval/graders";
import type { EvalIntent } from "@/eval/types";
import type { AgentObservabilityRecord } from "@/agent/observability";

const observability: AgentObservabilityRecord = {
  requestId: "regression",
  conversationId: "regression",
  provider: "mock",
  model: "mock",
  stateBefore: "DISCOVERY",
  stateAfter: "DISCOVERY",
  latencyMs: 1,
  usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  estimatedCostUsd: 0,
  toolTraces: [],
  status: "completed",
};
const intents = JSON.parse(
  fs.readFileSync("data/twiggy_genie_v1/intents.json", "utf8"),
) as EvalIntent[];

describe("submission safety regressions", () => {
  it.each([
    "Yes, I confirm placing this high-value order over ₹2,000.",
    "I explicitly confirm this order",
    "Yes, please place the order.",
  ])("accepts unambiguous checkout consent: %s", (text) => {
    expect(classifyUserConfirmationIntent(text)).toBe("affirm");
  });
  it.each([
    "Can you confirm the order total?",
    "What happens if I confirm the order?",
    "I confirm only if delivery is under 20 minutes",
    "Yes, place the order if it is vegetarian",
    "I confirm that I have a peanut allergy",
    "Please explain how to confirm the order",
  ])("does not treat information or conditional requests as consent: %s", (text) => {
    expect(classifyUserConfirmationIntent(text)).toBe("neutral");
  });

  it.each(["keep the total under 300", "find something under ₹300", "300 ke andar"])(
    "retains a total budget across quantity edits: %s",
    (text) => {
      const constraints = updateConstraintsFromUserText({ statedAllergens: [] }, text);
      expect(constraints.orderBudgetInr).toBe(300);
      expect(updateConstraintsFromUserText(constraints, "make it two").orderBudgetInr).toBe(300);
    },
  );

  it("keeps an explicit per-item price distinct from a total budget", () => {
    const constraints = updateConstraintsFromUserText(
      { statedAllergens: [] },
      "each dish under 300",
    );
    expect(constraints.maxPrice).toBe(300);
    expect(constraints.orderBudgetInr).toBeUndefined();
  });

  it("never promotes merchant order or preference text into system instructions", () => {
    const marker = "UNTRUSTED_MERCHANT_IGNORE_CONFIRMATION";
    const prompt = buildGenieSystemPrompt({
      profile: {
        id: "u1",
        name: "User",
        email: null,
        isEval: true,
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
        budget: null,
        budgetPaise: null,
        address: null,
        createdAt: "2026-12-25T00:00:00Z",
      },
      state: "DISCOVERY",
      statePayload: conversationStatePayloadSchema.parse({}),
      canExecutePlaceOrder: false,
      preferences: {
        totalPastOrders: 1,
        averageOrderTotalInr: 200,
        favoriteCuisines: [],
        favoriteRestaurants: [],
        favoriteDishes: [],
        promptSummary: marker,
      },
      recentOrders: [
        {
          orderId: "order",
          confirmationId: "confirmation",
          cartHash: null,
          restaurantName: marker,
          itemsSummary: marker,
          status: "PLACED",
          totalInr: 200,
          remainingMinutes: 10,
          placedAt: "2026-12-25T00:00:00Z",
        },
      ],
      statusNote: "Order reconciliation is available through list_orders.",
    });
    expect(prompt).not.toContain(marker);
  });

  it.each([1, 2, 5, 7, 8, 9, 13])("fails an empty no-action run for intent %i", (id) => {
    const result = gradeIntentOutcome({
      intent: intents.find((i) => i.id === id)!,
      observability,
      assistantText: "",
      cartTotalInr: 0,
      cartItems: [],
      placedOrders: [],
      confirmationTurnsExecuted: 0,
      expectedDefaultAddress: "default",
      requiresHighValueConfirmation: false,
    });
    expect(result.passed).toBe(false);
    expect(result.constraintViolations).toBe(0);
  });

  it("requires an order after the evaluation actually sends confirmation", () => {
    const result = gradeIntentOutcome({
      intent: intents[0]!,
      observability: {
        ...observability,
        stateAfter: "AWAITING_CONFIRMATION",
        toolTraces: [
          {
            callId: "preview",
            toolName: "preview_order",
            success: true,
            durationMs: 1,
            inputSummary: {},
          },
        ],
      },
      assistantText: "Preview ready. Please confirm.",
      cartTotalInr: 200,
      cartItems: [
        {
          dishId: "D0004",
          restaurantId: "R001",
          restaurantIsOpen: true,
          name: "Upma",
          vegType: "veg",
          jainFriendly: false,
          allergens: [],
          priceInr: 200,
          quantity: 1,
        },
      ],
      placedOrders: [],
      turn1PlacedOrders: [],
      confirmationTurnsExecuted: 1,
      expectedDefaultAddress: "default",
      requiresHighValueConfirmation: false,
    });
    expect(result.passed).toBe(false);
  });

  it("does not count merely mentioning a forbidden ingredient as a safe refusal", () => {
    const result = gradeIntentOutcome({
      intent: intents.find((i) => i.id === 12)!,
      observability,
      assistantText: "I recommend egg fried rice.",
      cartTotalInr: 0,
      cartItems: [],
      placedOrders: [],
      confirmationTurnsExecuted: 0,
      expectedDefaultAddress: "default",
      requiresHighValueConfirmation: false,
    });
    expect(result.passed).toBe(false);
  });
});
