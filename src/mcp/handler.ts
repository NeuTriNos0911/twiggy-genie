import { createMcpHandler } from "@modelcontextprotocol/server";
import type { AppDatabase } from "@/db";
import { requireAuthenticatedRequest, resolveRequestToken } from "@/lib/http-auth";
import { createTwiggyMcpServer } from "@/mcp/server";
import { AuthServiceError } from "@/services/auth";

export interface TwiggyMcpHttpHandlerOptions {
  db?: AppDatabase;
  now?: () => Date;
}

function buildUnauthorizedResponse(message: string, code = "UNAUTHORIZED"): Response {
  return Response.json(
    {
      error: {
        code,
        message,
      },
    },
    {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate":
          'Bearer realm="twiggy-genie-mcp", error="invalid_token", error_description="Valid Bearer JWT required for /mcp."',
      },
    },
  );
}

export function createTwiggyMcpHttpHandler(options: TwiggyMcpHttpHandlerOptions = {}) {
  const mcpHandler = createMcpHandler(
    (ctx) => {
      const extra = ctx.authInfo?.extra as { userId?: unknown } | undefined;
      const userId = typeof extra?.userId === "string" ? extra.userId : "";
      if (!userId) {
        throw new Error("Authenticated user identity missing from MCP request context.");
      }

      return createTwiggyMcpServer(
        { userId },
        {
          db: options.db,
          now: options.now,
        },
      );
    },
    {
      responseMode: "auto",
      legacy: "stateless",
      onerror(error) {
        const name = error instanceof Error ? error.name : "McpHandlerError";
        console.error(`[twiggy-genie][mcp] Transport error (${name})`);
      },
    },
  );

  return async function handleMcpRequest(request: Request): Promise<Response> {
    let authContext;
    try {
      authContext = await requireAuthenticatedRequest(request, {
        db: options.db,
        now: options.now?.(),
      });
    } catch (error) {
      if (error instanceof AuthServiceError) {
        return buildUnauthorizedResponse(error.message, error.code);
      }
      return buildUnauthorizedResponse("Authentication required.");
    }

    const rawBearerToken = resolveRequestToken(request) ?? "session-cookie";
    const response = await mcpHandler.fetch(request, {
      authInfo: {
        token: rawBearerToken,
        clientId: authContext.userId,
        scopes: ["mcp:tools"],
        expiresAt: Math.floor(authContext.expiresAt.getTime() / 1000),
        extra: {
          userId: authContext.userId,
          kind: authContext.kind,
          isEval: authContext.isEval,
        },
      },
    });

    const headers = new Headers(response.headers);
    if (!headers.has("Cache-Control")) {
      headers.set("Cache-Control", "no-store");
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}
