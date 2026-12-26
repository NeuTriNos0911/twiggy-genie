import { APICallError } from "ai";
import { connection, NextResponse, type NextRequest } from "next/server";
import {
  readBoundedBinaryBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { MAX_VOICE_BYTES } from "@/lib/voice";
import { AuthServiceError, enforceEvalRateLimit } from "@/services/auth";
import { CommerceError } from "@/services/errors";
import { transcribeVoice, voiceMediaType } from "@/services/voice";

export async function POST(request: NextRequest) {
  try {
    await connection();
    const auth = await requireAuthenticatedRequest(request);
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      throw new AuthServiceError("UNAUTHORIZED", 403, "Start voice input from this app.");
    }
    const contentType = request.headers.get("content-type") ?? "";
    voiceMediaType(contentType);
    const audio = await readBoundedBinaryBody(request, MAX_VOICE_BYTES);
    await enforceEvalRateLimit({
      clientKey: `voice:${auth.userId}`,
      maxRequests: 6,
      windowSeconds: 60,
    });
    const result = await transcribeVoice(audio, contentType, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]),
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CommerceError) return toApiErrorResponse(error);
    if (error instanceof AuthServiceError) {
      return toApiErrorResponse(
        error.status === 429
          ? new AuthServiceError(
              "RATE_LIMITED",
              429,
              "Voice input is busy. Wait a minute and try again.",
              error.retryAfterSeconds,
            )
          : error,
      );
    }
    const limited = APICallError.isInstance(error) && error.statusCode === 429;
    return NextResponse.json(
      {
        error: {
          code: limited ? "RATE_LIMITED" : "VOICE_UNAVAILABLE",
          message: limited
            ? "Voice input has reached its limit. Try again later or type your message."
            : "Couldn't transcribe that recording. Try again or type your message.",
        },
      },
      { status: limited ? 429 : 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
