import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { AppDatabase } from "@/db";
import { createTwiggyMcpHttpHandler } from "@/mcp/handler";

export interface GenieMcpConnectionOptions {
  bearerToken: string;
  mcpUrl?: string;
  db?: AppDatabase;
  now?: () => Date;
}

export interface GenieMcpToolResult {
  isError: boolean;
  structured: Record<string, unknown>;
}

export interface GenieMcpConnection {
  listTools: () => ReturnType<Client["listTools"]>;
  callTool: (name: string, args?: Record<string, unknown>) => Promise<GenieMcpToolResult>;
  close: () => Promise<void>;
}

function parseToolResult(raw: Awaited<ReturnType<Client["callTool"]>>): GenieMcpToolResult {
  const isError = Boolean(raw.isError);
  let structured: Record<string, unknown> = {};

  if (raw.structuredContent && typeof raw.structuredContent === "object") {
    structured = raw.structuredContent as Record<string, unknown>;
  } else if (Array.isArray(raw.content) && raw.content.length > 0) {
    const first = raw.content[0];
    if (first && typeof first === "object" && "text" in first && typeof first.text === "string") {
      try {
        structured = JSON.parse(first.text) as Record<string, unknown>;
      } catch {
        structured = { message: first.text };
      }
    }
  }

  return { isError, structured };
}

/**
 * Connects an authenticated @modelcontextprotocol/client instance to `/mcp` using the caller's
 * Bearer JWT. By default dispatches in-process through `createTwiggyMcpHttpHandler` (the exact
 * HTTP + auth + JSON-RPC route logic) so Vercel preview/serverless deployments never hit loopback
 * network failures or Vercel Deployment Protection blocks.
 */
export async function connectGenieMcpClient(
  options: GenieMcpConnectionOptions,
): Promise<GenieMcpConnection> {
  const client = new Client({
    name: "twiggy-genie-agent",
    version: "0.1.0",
  });

  const targetUrl = new URL(options.mcpUrl ?? "http://twiggy.internal/mcp");
  const internalHandler = options.mcpUrl
    ? null
    : createTwiggyMcpHttpHandler({ db: options.db, now: options.now });

  const transport = new StreamableHTTPClientTransport(targetUrl, {
    requestInit: {
      headers: {
        Authorization: `Bearer ${options.bearerToken}`,
      },
    },
    ...(internalHandler
      ? {
          fetch: async (input, init) => {
            const req = new Request(input, init);
            return internalHandler(req);
          },
        }
      : {}),
  });

  await client.connect(transport);

  return {
    listTools: () => client.listTools(),
    callTool: async (name: string, args?: Record<string, unknown>) => {
      const raw = await client.callTool({ name, arguments: args ?? {} });
      return parseToolResult(raw);
    },
    close: async () => {
      await client.close();
    },
  };
}
