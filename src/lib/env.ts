import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const postgresUrlSchema = z
  .url()
  .refine(
    (value) => value.startsWith("postgres://") || value.startsWith("postgresql://"),
    "Database URL must start with postgres:// or postgresql://",
  );

export const serverEnvShape = {
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: postgresUrlSchema.optional(),
  DATABASE_URL_UNPOOLED: postgresUrlSchema.optional(),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters").optional(),
  JWT_TTL_SECONDS: z.coerce.number().int().min(300).max(604800).default(86400),
  LLM_PROVIDER: z.enum(["google", "groq", "openai", "openrouter"]).default("google"),
  LLM_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  CONFIRMATION_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(300),
  ORDER_HIGH_VALUE_THRESHOLD_INR: z.coerce.number().int().positive().default(2000),
  RUN_LIVE_NEON_TESTS: z.enum(["true", "false"]).default("false"),
  EVAL_ENABLED: z.enum(["true", "false"]).default("true"),
  EVAL_RATE_LIMIT_PER_WINDOW: z.coerce.number().int().min(5).max(10000).default(120),
  EVAL_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
};

export const clientEnvShape = {
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default("Twiggy Genie"),
};

export const serverEnvSchema = z.object(serverEnvShape);
export const clientEnvSchema = z.object(clientEnvShape);

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;
export type LlmProvider = ServerEnv["LLM_PROVIDER"];

function stripEmptyStrings(raw: Record<string, string | undefined>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== undefined && value !== "") {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  return serverEnvSchema.parse(stripEmptyStrings(raw));
}

export function parseClientEnv(raw: Record<string, string | undefined>): ClientEnv {
  return clientEnvSchema.parse(stripEmptyStrings(raw));
}

export const env = createEnv({
  server: serverEnvShape,
  client: clientEnvShape,
  runtimeEnv: {
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED,
    AUTH_SECRET: process.env.AUTH_SECRET,
    JWT_TTL_SECONDS: process.env.JWT_TTL_SECONDS,
    LLM_PROVIDER: process.env.LLM_PROVIDER,
    LLM_MODEL: process.env.LLM_MODEL,
    GOOGLE_GENERATIVE_AI_API_KEY: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    CONFIRMATION_TTL_SECONDS: process.env.CONFIRMATION_TTL_SECONDS,
    ORDER_HIGH_VALUE_THRESHOLD_INR: process.env.ORDER_HIGH_VALUE_THRESHOLD_INR,
    RUN_LIVE_NEON_TESTS: process.env.RUN_LIVE_NEON_TESTS,
    EVAL_ENABLED: process.env.EVAL_ENABLED,
    EVAL_RATE_LIMIT_PER_WINDOW: process.env.EVAL_RATE_LIMIT_PER_WINDOW,
    EVAL_RATE_LIMIT_WINDOW_SECONDS: process.env.EVAL_RATE_LIMIT_WINDOW_SECONDS,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
  },
  emptyStringAsUndefined: true,
});

export function requireDatabaseUrl(config?: Pick<ServerEnv, "DATABASE_URL">): string {
  const candidate = config ? config.DATABASE_URL : (env.DATABASE_URL ?? process.env.DATABASE_URL);
  const parsed = candidate ? postgresUrlSchema.parse(candidate) : undefined;
  if (!parsed) {
    throw new Error("DATABASE_URL is required for database operations.");
  }
  return parsed;
}

export function requireDirectDatabaseUrl(
  config?: Pick<ServerEnv, "DATABASE_URL" | "DATABASE_URL_UNPOOLED">,
): string {
  const candidate = config
    ? (config.DATABASE_URL_UNPOOLED ?? config.DATABASE_URL)
    : (env.DATABASE_URL_UNPOOLED ??
      process.env.DATABASE_URL_UNPOOLED ??
      env.DATABASE_URL ??
      process.env.DATABASE_URL);
  const parsed = candidate ? postgresUrlSchema.parse(candidate) : undefined;
  if (!parsed) {
    throw new Error("DATABASE_URL_UNPOOLED or DATABASE_URL is required for migrations.");
  }
  return parsed;
}

export function requireAuthSecret(config?: Pick<ServerEnv, "AUTH_SECRET">): string {
  const candidate = config ? config.AUTH_SECRET : (env.AUTH_SECRET ?? process.env.AUTH_SECRET);
  if (!candidate || candidate.length < 32) {
    throw new Error("AUTH_SECRET (>= 32 chars) is required for JWT operations.");
  }
  return candidate;
}

export interface ConfigSummary {
  databaseConfigured: boolean;
  authSecretConfigured: boolean;
  llmProvider: LlmProvider;
  llmModel: string;
  llmApiKeyConfigured: boolean;
  confirmationTtlSeconds: number;
  highValueThresholdInr: number;
  evalEnabled: boolean;
}

function isProviderKeyConfigured(config: ServerEnv): boolean {
  switch (config.LLM_PROVIDER) {
    case "google":
      return Boolean(config.GOOGLE_GENERATIVE_AI_API_KEY);
    case "groq":
      return Boolean(config.GROQ_API_KEY);
    case "openai":
      return Boolean(config.OPENAI_API_KEY);
    case "openrouter":
      return Boolean(config.OPENROUTER_API_KEY);
  }
}

export function getConfigSummary(config: ServerEnv = env): ConfigSummary {
  return {
    databaseConfigured: Boolean(config.DATABASE_URL),
    authSecretConfigured: Boolean(config.AUTH_SECRET),
    llmProvider: config.LLM_PROVIDER,
    llmModel: config.LLM_MODEL,
    llmApiKeyConfigured: isProviderKeyConfigured(config),
    confirmationTtlSeconds: config.CONFIRMATION_TTL_SECONDS,
    highValueThresholdInr: config.ORDER_HIGH_VALUE_THRESHOLD_INR,
    evalEnabled: config.EVAL_ENABLED === "true",
  };
}
