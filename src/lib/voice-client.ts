import {
  MAX_VOICE_TEXT_LENGTH,
  VOICE_LANGUAGE_PATTERN,
  VOICE_REQUEST_TIMEOUT_MS,
} from "@/lib/voice";

export class VoiceTranscriptionError extends Error {
  constructor(
    message: string,
    readonly canRetry: boolean,
    readonly retryDelayMs = 1500,
  ) {
    super(message);
    this.name = "VoiceTranscriptionError";
  }
}

function retryDelay(header: string | null): number {
  if (!header) return 1500;
  const seconds = Number(header);
  return Number.isFinite(seconds)
    ? Math.max(0, seconds * 1000)
    : Math.max(0, Date.parse(header) - Date.now()) || 1500;
}

function waitForRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delayMs);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

async function transcribeAttempt(clip: Blob, signal: AbortSignal) {
  const deadline = new AbortController();
  const timer = setTimeout(
    () => deadline.abort(new DOMException("Voice request timed out", "TimeoutError")),
    VOICE_REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await fetch("/api/voice/transcribe", {
      method: "POST",
      headers: { "Content-Type": clip.type },
      body: clip,
      signal: AbortSignal.any([signal, deadline.signal]),
    });
    const body = (await response.json().catch(() => null)) as {
      text?: unknown;
      language?: unknown;
      error?: { message?: unknown; retryable?: boolean };
    } | null;
    signal.throwIfAborted();
    if (!response.ok) {
      const transient =
        [408, 502, 503, 504].includes(response.status) && body?.error?.retryable !== false;
      const message =
        typeof body?.error?.message === "string"
          ? body.error.message.slice(0, 300)
          : response.status === 401
            ? "Sign in again to use voice input."
            : "Voice input is temporarily unavailable. Your recording is kept for retry.";
      throw new VoiceTranscriptionError(
        message,
        transient,
        retryDelay(response.headers.get("Retry-After")),
      );
    }
    if (
      typeof body?.text !== "string" ||
      !body.text.trim() ||
      body.text.length > MAX_VOICE_TEXT_LENGTH ||
      typeof body.language !== "string" ||
      !VOICE_LANGUAGE_PATTERN.test(body.language)
    ) {
      throw new VoiceTranscriptionError(
        "Couldn't read the transcription. Your recording is kept for retry.",
        true,
      );
    }
    return { text: body.text.trim(), language: body.language };
  } catch (error) {
    signal.throwIfAborted();
    if (deadline.signal.aborted) {
      throw new VoiceTranscriptionError(
        "Voice input timed out. Your recording is kept for retry.",
        true,
      );
    }
    if (error instanceof VoiceTranscriptionError) throw error;
    throw new VoiceTranscriptionError(
      "Couldn't reach voice input. Your recording is kept for retry.",
      true,
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeRecording(
  clip: Blob,
  options: { signal: AbortSignal; onRetry?: () => void },
) {
  // Retry in one layer only: the service disables the SDK's nested retry loop.
  for (let attempt = 0; attempt < 2; attempt++) {
    options.signal.throwIfAborted();
    try {
      return await transcribeAttempt(clip, options.signal);
    } catch (error) {
      if (options.signal.aborted) throw options.signal.reason;
      if (
        !(error instanceof VoiceTranscriptionError) ||
        !error.canRetry ||
        attempt === 1 ||
        error.retryDelayMs > 5000
      )
        throw error;
      options.onRetry?.();
      await waitForRetry(error.retryDelayMs, options.signal);
    }
  }
  throw new Error("Unreachable voice attempt");
}
