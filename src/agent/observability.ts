import type { ConversationState } from "@/db/schema";
import type { LlmProvider } from "@/lib/env";

const SENSITIVE_KEY_PATTERNS = [
  /^(?:bearer|access|refresh|eval|session|auth|jwt|csrf|id)[_-]?token$|^tokens?$/i,
  /bearer/i,
  /password/i,
  /secret/i,
  /authorization/i,
  /cookie/i,
  /api[_-]?key/i,
  /email/i,
  /address/i,
  /delivery_coordinates/i,
];

const JWT_OR_BEARER_REGEX =
  /(?:Bearer\s+)?eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const GENERIC_KEY_REGEX = /(?:sk|gsk|AIza)[A-Za-z0-9_-]{12,}/g;

export interface ToolExecutionTrace {
  callId: string;
  toolName: string;
  durationMs: number;
  success: boolean;
  errorCode?: string;
  inputSummary: Record<string, unknown>;
}

export interface AgentObservabilityRecord {
  requestId: string;
  conversationId: string;
  provider: LlmProvider | "mock";
  model: string;
  stateBefore: ConversationState;
  stateAfter: ConversationState;
  latencyMs: number;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  estimatedCostUsd: number | null;
  toolTraces: ToolExecutionTrace[];
  status: "completed" | "failed";
  errorCode?: string;
}

export function redactSensitiveString(value: string): string {
  return value
    .replace(JWT_OR_BEARER_REGEX, "[REDACTED_TOKEN]")
    .replace(GENERIC_KEY_REGEX, "[REDACTED_KEY]");
}

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 5) {
    return "[TRUNCATED]";
  }
  if (typeof value === "string") {
    const trimmed = redactSensitiveString(value);
    return trimmed.length > 240 ? `${trimmed.slice(0, 237)}...` : trimmed;
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null ||
    value === undefined
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitiveValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(k)) {
        output[k] = "[REDACTED]";
      } else {
        output[k] = redactSensitiveValue(v, depth + 1);
      }
    }
    return output;
  }
  return "[UNSERIALIZABLE]";
}

export function summarizeToolInput(rawArgs: unknown): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) {
    return {};
  }
  const redacted = redactSensitiveValue(rawArgs, 0);
  if (!redacted || typeof redacted !== "object" || Array.isArray(redacted)) {
    return {};
  }
  return redacted as Record<string, unknown>;
}

export function logRedactedObservability(record: AgentObservabilityRecord): void {
  const safePayload = redactSensitiveValue(record);
  console.info(`[twiggy-genie][agent] ${JSON.stringify(safePayload)}`);
}
