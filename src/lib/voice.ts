export const MAX_VOICE_BYTES = 1_000_000;
export const MAX_VOICE_DURATION_MS = 30_000;
export const MAX_VOICE_TEXT_LENGTH = 4000;
export const VOICE_LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;
export const VOICE_MODEL_TIMEOUT_MS = 25_000;
// Include time for cold start, authentication, upload and response delivery.
export const VOICE_REQUEST_TIMEOUT_MS = 40_000;
export const VOICE_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

export function replySpeechLanguage(text: string, detectedLanguage = "en-IN"): string {
  if (/[\u0900-\u097f]/u.test(text)) return "hi-IN";
  if (/\b(aap|aapke|aapka|mujhe|chahiye|batao|kya|haan|nahi|karo|kijiye|hai|hain)\b/i.test(text))
    return "hi-IN";
  return detectedLanguage.startsWith("hi") && /[a-z]/i.test(text) ? "en-IN" : detectedLanguage;
}
