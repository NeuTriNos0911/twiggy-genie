import { connection, NextResponse, type NextRequest } from "next/server";
import {
  readBoundedBinaryBody,
  requireAuthenticatedRequest,
  toApiErrorResponse,
} from "@/lib/http-auth";
import { MAX_VOICE_BYTES, VOICE_MODEL_TIMEOUT_MS } from "@/lib/voice";
import { AuthServiceError, enforceEvalRateLimit } from "@/services/auth";
import { CommerceError } from "@/services/errors";
import { classifyVoiceFailure, transcribeVoice, voiceMediaType } from "@/services/voice";

export async function POST(request: NextRequest) {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  let providerSignal: AbortSignal | undefined;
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
    providerSignal = AbortSignal.any([request.signal, AbortSignal.timeout(VOICE_MODEL_TIMEOUT_MS)]);
    const result = await transcribeVoice(audio, contentType, { signal: providerSignal });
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
    if (request.signal.aborted) {
      return NextResponse.json(
        { error: { code: "VOICE_CANCELLED", message: "Voice input cancelled.", retryable: false } },
        { status: 499, headers: { "Cache-Control": "no-store" } },
      );
    }
    const failure = classifyVoiceFailure(error, providerSignal);
    // Never log audio, transcript text, provider error bodies, headers or credentials.
    console.warn("[twiggy-genie][voice]", {
      requestId,
      code: failure.code,
      errorType: failure.errorType,
      providerStatus: failure.providerStatus,
      durationMs: Date.now() - started,
    });
    return NextResponse.json(
      {
        error: {
          code: failure.code,
          message: failure.message,
          retryable: failure.retryable,
        },
      },
      {
        status: failure.status,
        headers: {
          "Cache-Control": "no-store",
          "X-Request-Id": requestId,
          ...(failure.retryable ? { "Retry-After": "2" } : {}),
        },
      },
    );
  }
}
