import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { MAX_VOICE_BYTES, replySpeechLanguage } from "@/lib/voice";
import { transcribeVoice, voiceMediaType } from "@/services/voice";

function transcriptModel(text: string, language: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify({ text, language }) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 10, text: 10, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

describe("automatic voice transcription", () => {
  it.each([
    ["Show me dosa under 300", "en-IN"],
    ["मुझे दोसा दिखाओ", "hi-IN"],
    ["Mujhe dosa chahiye under 300", "hi-IN"],
  ])("preserves the detected speech: %s", async (text, language) => {
    const model = transcriptModel(text, language);
    const audio = new Uint8Array([1, 2, 3]);
    await expect(
      transcribeVoice(audio, "audio/webm;codecs=opus", { modelOverride: model }),
    ).resolves.toEqual({ text, language });
    const prompt = model.doGenerateCalls[0]!.prompt;
    expect(prompt[0]).toMatchObject({
      role: "system",
      content: expect.stringContaining("detecting its language automatically"),
    });
    expect(prompt[1]).toMatchObject({
      role: "user",
      content: [{ type: "file", data: { type: "data", data: audio }, mediaType: "audio/webm" }],
    });
  });

  it("reports silence rather than manufacturing a user message", async () => {
    await expect(
      transcribeVoice(new Uint8Array([1]), "audio/wav", {
        modelOverride: transcriptModel("  ", "und"),
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("rejects empty, oversized and unsupported audio before calling a model", async () => {
    const model = transcriptModel("irrelevant", "en-IN");
    await expect(
      transcribeVoice(new Uint8Array(), "audio/webm", { modelOverride: model }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      transcribeVoice(new Uint8Array(MAX_VOICE_BYTES + 1), "audio/webm", { modelOverride: model }),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      transcribeVoice(new Uint8Array([1]), "text/html", { modelOverride: model }),
    ).rejects.toMatchObject({ status: 415 });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(voiceMediaType("audio/mp4;codecs=mp4a.40.2")).toBe("audio/m4a");
  });

  it("chooses the spoken reply's language, including an English reply to Hindi input", () => {
    expect(replySpeechLanguage("आपके लिए दोसा उपलब्ध है।", "en-IN")).toBe("hi-IN");
    expect(replySpeechLanguage("Aapke liye dosa hai.", "en-IN")).toBe("hi-IN");
    expect(replySpeechLanguage("Your dosa is available.", "hi-IN")).toBe("en-IN");
  });
});
