import { ZodError } from "zod";
import { AuthServiceError } from "@/services/auth";
import { CommerceError } from "@/services/errors";

export interface McpToolErrorPayload {
  [key: string]: unknown;
  error_code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface McpToolSuccessResult<T extends Record<string, unknown>> {
  [key: string]: unknown;
  content: [{ type: "text"; text: string }];
  structuredContent: T;
  isError?: false;
}

export interface McpToolErrorResult {
  [key: string]: unknown;
  isError: true;
  content: [{ type: "text"; text: string }];
  structuredContent: McpToolErrorPayload;
}

export function formatMcpToolSuccess<T extends Record<string, unknown>>(
  payload: T,
): McpToolSuccessResult<T> {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}

export function formatMcpToolError(error: unknown): McpToolErrorResult {
  let payload: McpToolErrorPayload;

  if (error instanceof CommerceError) {
    payload = {
      error_code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  } else if (error instanceof AuthServiceError) {
    payload = {
      error_code: error.code,
      message: error.message,
    };
  } else if (error instanceof ZodError) {
    payload = {
      error_code: "INVALID_REQUEST",
      message: "Tool arguments failed schema validation.",
      details: {
        issues: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    };
  } else {
    const safeName = error instanceof Error ? error.name : "UnknownError";
    console.error(`[twiggy-genie][mcp] Unexpected tool execution failure (${safeName})`);
    payload = {
      error_code: "INTERNAL_ERROR",
      message: "An unexpected error occurred while processing the MCP tool request.",
    };
  }

  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload) }],
    structuredContent: payload,
  };
}
