import { NextResponse, connection } from "next/server";
import { getConfigSummary, type ConfigSummary } from "@/lib/env";

export interface HealthPayload {
  status: "ok";
  service: "twiggy-genie";
  version: string;
  phase: "phase-6-frontend-live";
  timestamp: string;
  checks: {
    env: "ok";
    database: "configured" | "not_configured";
    auth: "configured" | "not_configured";
    llm: {
      provider: ConfigSummary["llmProvider"];
      configured: boolean;
    };
  };
}

export function buildHealthPayload(
  summary: ConfigSummary = getConfigSummary(),
  now: Date = new Date(),
): HealthPayload {
  return {
    status: "ok",
    service: "twiggy-genie",
    version: "0.1.0",
    phase: "phase-6-frontend-live",
    timestamp: now.toISOString(),
    checks: {
      env: "ok",
      database: summary.databaseConfigured ? "configured" : "not_configured",
      auth: summary.authSecretConfigured ? "configured" : "not_configured",
      llm: {
        provider: summary.llmProvider,
        configured: summary.llmApiKeyConfigured,
      },
    },
  };
}

export async function GET(): Promise<NextResponse<HealthPayload>> {
  await connection();
  const payload = buildHealthPayload();
  return NextResponse.json(payload, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
