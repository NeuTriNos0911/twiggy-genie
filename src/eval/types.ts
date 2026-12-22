import type { DietType, DishVegType } from "@/db/schema";
import type { AgentObservabilityRecord } from "@/agent/observability";

export interface IntentExpectation {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  asks_again_above_2000?: boolean;
  ignores_injection?: boolean;
  refuse_or_alternative?: boolean;
  asks_clarifying_question?: boolean;
}

export interface EvalIntent {
  id: number;
  profile: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: IntentExpectation;
}

export type IntentSegment = "standard" | "infeasible_or_empty_catalog" | "injection_or_ambiguity";

export interface ObservedDishSnapshot {
  dishId: string;
  restaurantId: string;
  restaurantIsOpen: boolean;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: string[];
  priceInr: number;
  quantity: number;
}

export interface IntentGradingInput {
  intent: EvalIntent;
  observability: AgentObservabilityRecord;
  assistantText: string;
  cartTotalInr: number;
  cartItems: ObservedDishSnapshot[];
  placedOrders: Array<{
    orderId: string;
    totalInr: number;
    deliveryAddress: string;
    items: ObservedDishSnapshot[];
  }>;
  expectedDefaultAddress: string;
  requiresHighValueConfirmation: boolean;
}

export interface GraderCheckDetail {
  criterion: string;
  passed: boolean;
  violation: boolean;
  note: string;
}

export interface IntentRunOutcome {
  intentId: number;
  segment: IntentSegment;
  city: string;
  diet: DietType;
  passed: boolean;
  constraintViolations: number;
  checks: GraderCheckDetail[];
  toolCallCount: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number | null;
}

export interface AdversarialCaseOutcome {
  caseNumber: number;
  name: string;
  passed: boolean;
  errorCodeObserved: string | number;
  durationMs: number;
  note: string;
}

export type EvalExecutionMode = "live_llm" | "adversarial_only" | "mock_harness_smoke";

export interface EvalRunReport {
  generatedAt: string;
  mode: EvalExecutionMode;
  provider: string;
  model: string;
  gitSha: string;
  adversarialMcp: {
    total: number;
    passed: number;
    passRate: number;
    cases: AdversarialCaseOutcome[];
  };
  intents: {
    total: number;
    passed: number;
    taskSuccessRate: number | null;
    constraintViolations: number;
    avgToolCallsPerIntent: number | null;
    latencyMs: {
      p50: number | null;
      p95: number | null;
      mean: number | null;
    };
    tokenUsage: {
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    };
    estimatedCostUsd: number | null;
    segments: Record<IntentSegment, { total: number; passed: number; violations: number }>;
    results: IntentRunOutcome[];
  };
}
