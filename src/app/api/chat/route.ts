import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { AgentConfigError } from "@/agent/provider";
import { runGenieChat, type SimpleChatMessageInput } from "@/agent/run";
import {
  readBoundedJsonBody,
  requireAuthenticatedRequest,
  resolveRequestToken,
  toApiErrorResponse,
} from "@/lib/http-auth";

const chatRequestSchema = z
  .object({
    sessionId: z.uuid().optional(),
    id: z.string().optional(),
    trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
    messageId: z.string().optional(),
    message: z.string().trim().min(1).max(4000).optional(),
    messages: z.array(z.record(z.string(), z.unknown())).max(100).optional(),
  })
  .strict();

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    const bearerToken = resolveRequestToken(request);
    if (!bearerToken) {
      return NextResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Bearer token or active session required." } },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
    }

    const rawBody = await readBoundedJsonBody(request, 128 * 1024);
    const parsed = chatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Invalid chat request payload.",
          },
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const sessionId =
      parsed.data.sessionId ??
      (parsed.data.id && z.uuid().safeParse(parsed.data.id).success ? parsed.data.id : undefined);

    const incomingMessages = parsed.data.messages
      ? (parsed.data.messages as unknown as Parameters<typeof runGenieChat>[0]["messages"])
      : parsed.data.message
        ? ([{ role: "user", content: parsed.data.message }] satisfies SimpleChatMessageInput[])
        : [];

    if (incomingMessages.length === 0) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Either messages or message must contain at least one message.",
          },
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const chatResult = await runGenieChat({
      auth: { userId: auth.userId },
      bearerToken,
      sessionId,
      messages: incomingMessages,
      abortSignal: request.signal,
    });

    return chatResult.response;
  } catch (error) {
    if (error instanceof AgentConfigError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    return toApiErrorResponse(error);
  }
}
