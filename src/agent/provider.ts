import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { parseServerEnv, type LlmProvider, type ServerEnv } from "@/lib/env";

export class AgentConfigError extends Error {
  readonly code = "PROVIDER_UNAVAILABLE";
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = "AgentConfigError";
  }
}

export interface ResolvedLanguageModel {
  model: LanguageModel;
  provider: LlmProvider | "mock";
  modelId: string;
}

export interface ResolveLanguageModelOptions {
  modelOverride?: LanguageModel;
  provider?: LlmProvider;
  modelId?: string;
  envConfig?: ServerEnv;
}

// Documented approximate token rates (USD per 1M tokens) used solely for observability estimates.
const PROVIDER_PRICING_PER_1M_USD: Record<string, { input: number; output: number }> = {
  // Standard paid-tier estimate (free tier is free), verified 2026-12-23:
  // https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite
  "google:gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "google:gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "google:gemini-2.5-pro": { input: 1.25, output: 10.0 },
  "google:gemini-2.0-flash": { input: 0.1, output: 0.4 },
  "openai:gpt-4o-mini": { input: 0.15, output: 0.6 },
  "openai:gpt-4.1-mini": { input: 0.4, output: 1.6 },
  "groq:llama-3.3-70b-versatile": { input: 0.59, output: 0.79 },
};

export function resolveLanguageModel(
  options: ResolveLanguageModelOptions = {},
): ResolvedLanguageModel {
  if (options.modelOverride) {
    const modelObj = options.modelOverride as { modelId?: string; provider?: string };
    return {
      model: options.modelOverride,
      provider: "mock",
      modelId: modelObj.modelId ?? "mock-language-model",
    };
  }

  const config = options.envConfig ?? parseServerEnv(process.env);
  const provider = options.provider ?? config.LLM_PROVIDER;
  const modelId = options.modelId ?? config.LLM_MODEL;

  switch (provider) {
    case "google": {
      if (!config.GOOGLE_GENERATIVE_AI_API_KEY) {
        throw new AgentConfigError(
          "GOOGLE_GENERATIVE_AI_API_KEY is not configured for LLM_PROVIDER=google.",
        );
      }
      const google = createGoogleGenerativeAI({ apiKey: config.GOOGLE_GENERATIVE_AI_API_KEY });
      return { model: google(modelId), provider, modelId };
    }
    case "groq": {
      if (!config.GROQ_API_KEY) {
        throw new AgentConfigError("GROQ_API_KEY is not configured for LLM_PROVIDER=groq.");
      }
      const groq = createGroq({ apiKey: config.GROQ_API_KEY });
      return { model: groq(modelId), provider, modelId };
    }
    case "openai": {
      if (!config.OPENAI_API_KEY) {
        throw new AgentConfigError("OPENAI_API_KEY is not configured for LLM_PROVIDER=openai.");
      }
      const openai = createOpenAI({ apiKey: config.OPENAI_API_KEY });
      return { model: openai(modelId), provider, modelId };
    }
    case "openrouter": {
      if (!config.OPENROUTER_API_KEY) {
        throw new AgentConfigError(
          "OPENROUTER_API_KEY is not configured for LLM_PROVIDER=openrouter.",
        );
      }
      const openrouter = createOpenAI({
        baseURL: "https://openrouter.ai/api/v1",
        apiKey: config.OPENROUTER_API_KEY,
      });
      return { model: openrouter.chat(modelId), provider, modelId };
    }
  }
}

export function getProviderPricingAssumptions(
  provider: LlmProvider | "mock" | string,
  modelId: string,
): string {
  if (provider === "mock") {
    return "Test mock model ($0.00 estimated); not live provider billing.";
  }
  if (provider === "none" || modelId === "n/a") {
    return "Cost unavailable: no live LLM provider execution performed.";
  }
  const pricing = PROVIDER_PRICING_PER_1M_USD[`${provider}:${modelId}`];
  if (!pricing) {
    return `Cost unavailable: no verified pricing table entry for ${provider}:${modelId}.`;
  }
  return `Estimated from documented USD/1M token rates for ${provider}:${modelId} (input $${pricing.input}/1M, output $${pricing.output}/1M); actual provider invoice may vary.`;
}

export function estimateProviderCostUsd(
  provider: LlmProvider | "mock",
  modelId: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  if (provider === "mock") {
    return 0;
  }
  const pricing = PROVIDER_PRICING_PER_1M_USD[`${provider}:${modelId}`];
  if (!pricing) {
    return null;
  }
  const usd = (inputTokens * pricing.input + outputTokens * pricing.output) / 1_000_000;
  return Number(usd.toFixed(8));
}
