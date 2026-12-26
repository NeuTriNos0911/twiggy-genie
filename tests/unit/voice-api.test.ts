import { APICallError, NoOutputGeneratedError } from "ai";
import { connection, NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentConfigError } from "@/agent/provider";
import { POST } from "@/app/api/voice/transcribe/route";
import { readBoundedBinaryBody, requireAuthenticatedRequest } from "@/lib/http-auth";
import { MAX_VOICE_BYTES } from "@/lib/voice";
import { AuthServiceError, enforceEvalRateLimit } from "@/services/auth";
import { transcribeVoice } from "@/services/voice";

// Direct handler tests run outside Next's request store.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: vi.fn(),
}));

vi.mock("@/lib/http-auth", async (original) => ({
  ...(await original<typeof import("@/lib/http-auth")>()),
  requireAuthenticatedRequest: vi.fn(),
}));
vi.mock("@/services/auth", async (original) => ({
  ...(await original<typeof import("@/services/auth")>()),
  enforceEvalRateLimit: vi.fn(),
}));
vi.mock("@/services/voice", async (original) => ({
  ...(await original<typeof import("@/services/voice")>()),
  transcribeVoice: vi.fn(),
}));

function request(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/voice/transcribe", {
    method: "POST",
    headers: { "content-type": "audio/webm", ...headers },
    body: new Uint8Array([1, 2, 3]),
  });
}

describe("authenticated voice endpoint", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(connection).mockResolvedValue(undefined);
    vi.mocked(requireAuthenticatedRequest).mockResolvedValue({ userId: "voice-user" } as Awaited<
      ReturnType<typeof requireAuthenticatedRequest>
    >);
    vi.mocked(enforceEvalRateLimit).mockResolvedValue();
    vi.mocked(transcribeVoice).mockResolvedValue({ text: "मुझे दोसा दिखाओ", language: "hi-IN" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("authenticates, scopes the durable rate bucket and returns uncached detected speech", async () => {
    const response = await POST(request());
    expect(connection).toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ text: "मुझे दोसा दिखाओ", language: "hi-IN" });
    expect(enforceEvalRateLimit).toHaveBeenCalledWith({
      clientKey: "voice:voice-user",
      maxRequests: 6,
      windowSeconds: 60,
    });
    expect(transcribeVoice).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), "audio/webm", {
      signal: expect.any(AbortSignal),
    });
  });

  it("rejects missing authentication before consuming audio or provider access", async () => {
    vi.mocked(requireAuthenticatedRequest).mockRejectedValue(
      new AuthServiceError("UNAUTHORIZED", 401, "Sign in first."),
    );
    expect((await POST(request())).status).toBe(401);
    expect(transcribeVoice).not.toHaveBeenCalled();
    expect(enforceEvalRateLimit).not.toHaveBeenCalled();
  });

  it.each([
    [{ origin: "https://other.example" }, 403],
    [{ "content-type": "text/html" }, 415],
    [{ "content-length": String(MAX_VOICE_BYTES + 1) }, 413],
  ])("rejects invalid voice input %j", async (headers, status) => {
    expect((await POST(request(headers))).status).toBe(status);
    expect(transcribeVoice).not.toHaveBeenCalled();
  });

  it("enforces the byte limit on chunked bodies without a Content-Length", async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8));
        controller.enqueue(new Uint8Array(8));
      },
      cancel() {
        cancelled = true;
      },
    });
    const input = new Request("http://localhost/voice", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(readBoundedBinaryBody(input, 10)).rejects.toMatchObject({ status: 413 });
    expect(cancelled).toBe(true);
  });

  it("returns actionable rate limits without leaking evaluator-specific copy", async () => {
    vi.mocked(enforceEvalRateLimit).mockRejectedValue(
      new AuthServiceError("RATE_LIMITED", 429, "Too many eval token requests", 20),
    );
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("20");
    expect(await response.text()).not.toContain("eval token");
    expect(transcribeVoice).not.toHaveBeenCalled();
  });

  it.each([
    new Error("private-provider-response"),
    new APICallError({
      message: "private-provider-response",
      url: "https://provider.example",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: "private-provider-response",
    }),
  ])("redacts provider failures", async (error) => {
    vi.mocked(transcribeVoice).mockRejectedValue(error);
    const response = await POST(request());
    expect(response.status).toBe(APICallError.isInstance(error) ? 429 : 503);
    expect(await response.text()).not.toContain("private-provider-response");
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "private-provider-response",
    );
    expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("distinguishes a model timeout from an unknown 503 and marks it safe to retry", async () => {
    vi.mocked(transcribeVoice).mockRejectedValue(
      new DOMException("private timeout detail", "TimeoutError"),
    );
    const response = await POST(request());
    expect(response.status).toBe(504);
    expect(await response.json()).toMatchObject({
      error: { code: "VOICE_TIMEOUT", retryable: true },
    });
  });

  it("does not turn a permanent provider request error into a retryable 503", async () => {
    vi.mocked(transcribeVoice).mockRejectedValue(
      new APICallError({
        message: "private bad request",
        url: "https://provider.example",
        requestBodyValues: {},
        statusCode: 400,
      }),
    );
    const response = await POST(request());
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { retryable: false } });
  });

  it.each([
    [
      new NoOutputGeneratedError({ message: "private generated content" }),
      502,
      "VOICE_INVALID_RESPONSE",
      true,
    ],
    [new AgentConfigError("private key detail"), 503, "VOICE_NOT_CONFIGURED", false],
    [
      new APICallError({
        message: "private unauthorized",
        url: "https://provider.example",
        requestBodyValues: {},
        statusCode: 403,
      }),
      503,
      "VOICE_NOT_CONFIGURED",
      false,
    ],
    [
      new APICallError({
        message: "private unavailable",
        url: "https://provider.example",
        requestBodyValues: {},
        statusCode: 503,
      }),
      503,
      "VOICE_UNAVAILABLE",
      true,
    ],
  ] as const)(
    "classifies provider failures without exposing their content",
    async (error, status, code, retryable) => {
      vi.mocked(transcribeVoice).mockRejectedValue(error);
      const response = await POST(request());
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code, retryable } });
      expect(response.headers.get("retry-after")).toBe(retryable ? "2" : null);
      const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
      expect(logged).toContain(code);
      expect(logged).not.toContain("private");
    },
  );
});
