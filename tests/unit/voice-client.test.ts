import { afterEach, describe, expect, it, vi } from "vitest";
import { VOICE_REQUEST_TIMEOUT_MS } from "@/lib/voice";
import { transcribeRecording, VoiceTranscriptionError } from "@/lib/voice-client";

const clip = new Blob(["recorded speech"], { type: "audio/webm" });
const transcript = { text: "dosa please", language: "en-IN" };
const success = () => Response.json(transcript);
const busy = (status = 503, headers = {}) =>
  Response.json({ error: { message: "Temporarily busy", retryable: true } }, { status, headers });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("voice recovery", () => {
  it.each([502, 503, 504])(
    "retries transient HTTP %s once with the identical audio body",
    async (status) => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(busy(status, { "Retry-After": "2" }))
        .mockResolvedValueOnce(success());
      vi.stubGlobal("fetch", fetchMock);
      const onRetry = vi.fn();
      const result = transcribeRecording(clip, { signal: new AbortController().signal, onRetry });
      await vi.advanceTimersByTimeAsync(1999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toEqual(transcript);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(onRetry).toHaveBeenCalledOnce();
      for (const [, init] of fetchMock.mock.calls) expect(init.body).toBe(clip);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("allows a delayed successful response beyond the old browser deadline without making another request", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      () => new Promise<Response>((resolve) => setTimeout(() => resolve(success()), 34_000)),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = transcribeRecording(clip, { signal: new AbortController().signal });
    await vi.advanceTimersByTimeAsync(34_000);
    await expect(result).resolves.toEqual(transcript);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("aborts a hung request at the deadline and recovers with a fresh attempt", async () => {
    vi.useFakeTimers();
    let firstSignal: AbortSignal | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        (_url, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            firstSignal = init.signal!;
            firstSignal.addEventListener("abort", () => reject(firstSignal!.reason), {
              once: true,
            });
          }),
      )
      .mockResolvedValueOnce(success());
    vi.stubGlobal("fetch", fetchMock);
    const result = transcribeRecording(clip, { signal: new AbortController().signal });
    await vi.advanceTimersByTimeAsync(VOICE_REQUEST_TIMEOUT_MS);
    expect(firstSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(result).resolves.toEqual(transcript);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([401, 403, 413, 422, 429])("never automatically retries HTTP %s", async (status) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ error: { message: "Try later" } }, { status }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      transcribeRecording(clip, { signal: new AbortController().signal }),
    ).rejects.toMatchObject({ canRetry: false });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    [busy(503, { "Retry-After": "60" })],
    [
      Response.json(
        { error: { message: "Configuration needed", retryable: false } },
        { status: 503 },
      ),
    ],
  ])("respects long retry delays and non-retryable server failures", async (response) => {
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      transcribeRecording(clip, { signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(VoiceTranscriptionError);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("recovers from network failure and a non-JSON gateway response", async () => {
    vi.useFakeTimers();
    for (const failure of [
      new TypeError("Failed to fetch"),
      new Response("gateway unavailable", { status: 503 }),
    ]) {
      const fetchMock = vi.fn();
      if (failure instanceof Error) fetchMock.mockRejectedValueOnce(failure);
      else fetchMock.mockResolvedValueOnce(failure);
      fetchMock.mockResolvedValueOnce(success());
      vi.stubGlobal("fetch", fetchMock);
      const result = transcribeRecording(clip, { signal: new AbortController().signal });
      await vi.advanceTimersByTimeAsync(1500);
      await expect(result).resolves.toEqual(transcript);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it("stops after two failures rather than making an unbounded retry loop", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(busy()));
    vi.stubGlobal("fetch", fetchMock);
    const result = transcribeRecording(clip, { signal: new AbortController().signal });
    const rejected = expect(result).rejects.toMatchObject({ canRetry: true });
    await vi.advanceTimersByTimeAsync(1500);
    await rejected;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels during backoff without starting another upload", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(busy());
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    const result = transcribeRecording(clip, { signal: controller.signal });
    const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    await rejected;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
