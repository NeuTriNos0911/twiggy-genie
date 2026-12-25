"use client";

import { useEffect, useId, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructorLike;
    webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
  }
}

export type VoiceLanguage = "en-IN" | "hi-IN";

interface VoiceControlsProps {
  language: VoiceLanguage;
  onLanguageChange: (lang: VoiceLanguage) => void;
  onTranscript: (finalTranscript: string) => void;
  autoSpeak: boolean;
  onAutoSpeakChange: (enabled: boolean) => void;
  speaking: boolean;
  onStopSpeaking: () => void;
  disabled?: boolean;
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

export function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/#+\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function VoiceControls({
  language,
  onLanguageChange,
  onTranscript,
  autoSpeak,
  onAutoSpeakChange,
  speaking,
  onStopSpeaking,
  disabled = false,
}: VoiceControlsProps) {
  const [sttSupported, setSttSupported] = useState<boolean | null>(null);
  const [ttsSupported, setTtsSupported] = useState<boolean>(false);
  const [listening, setListening] = useState(false);
  const [permissionState, setPermissionState] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsId = useId();

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      setSttSupported(getSpeechRecognitionCtor() !== null);
      setTtsSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    });

    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((status) => {
          setPermissionState(status.state);
          status.onchange = () => setPermissionState(status.state);
        })
        .catch(() => {
          // Permissions API may not support "microphone" in all browsers.
        });
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    };
  }, []);

  function startListening() {
    setVoiceError(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSttSupported(false);
      setVoiceError("Voice is unavailable in this browser. Type your request.");
      return;
    }

    if (permissionState === "denied") {
      setVoiceError(
        "Microphone permission denied. Allow microphone access in browser settings or type below.",
      );
      return;
    }

    recognitionRef.current?.abort();
    const recognition = new Ctor();
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = true;

    setInterimTranscript("");
    setFinalTranscript("");

    recognition.onresult = (event) => {
      let interim = "";
      let finals = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result?.[0]?.transcript ?? "";
        if (!text) continue;
        if (result?.isFinal) {
          finals += `${text} `;
        } else {
          interim += text;
        }
      }

      setInterimTranscript(interim.trim());
      const cleanedFinal = finals.trim();
      if (cleanedFinal) {
        setFinalTranscript(cleanedFinal);
        setInterimTranscript("");
        onTranscriptRef.current(cleanedFinal);
      }
    };

    recognition.onerror = (event) => {
      setListening(false);
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setPermissionState("denied");
        setVoiceError(
          "Microphone permission denied. Allow microphone access in browser settings or type below.",
        );
      } else if (event.error === "audio-capture") {
        setVoiceError("No microphone detected. Connect a microphone or type your order below.");
      } else if (event.error === "no-speech") {
        setVoiceError("No speech detected. Please try speaking again.");
      } else if (event.error !== "aborted") {
        setVoiceError(`Voice recognition error (${event.error}). You can type your order below.`);
      }
    };

    recognition.onend = () => {
      setListening(false);
      setInterimTranscript("");
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setVoiceError("Unable to start voice recognition. Please try again or type below.");
    }
  }

  function stopListening() {
    recognitionRef.current?.stop();
    setListening(false);
    setInterimTranscript("");
  }

  const shownTranscript = interimTranscript || finalTranscript;

  return (
    <div className="flex flex-col gap-2 rounded-b-2xl border-t border-[#E7DEC9] bg-[#FAF6EE] px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {sttSupported === false ? (
          <span
            data-testid="voice-unsupported-notice"
            className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[13px] font-medium text-amber-900"
          >
            Voice is unavailable in this browser. Type your request.
          </span>
        ) : (
          <button
            type="button"
            data-testid="voice-toggle-btn"
            aria-pressed={listening}
            disabled={disabled || sttSupported === null}
            onClick={listening ? stopListening : startListening}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold transition disabled:opacity-50 ${
              listening
                ? "bg-red-600 text-white hover:bg-red-700"
                : "border border-[#D6CBB8] bg-white text-[#1C1917] hover:bg-[#F5EFE3]"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
            {listening ? "Stop Voice" : "Start Voice"}
          </button>
        )}
        {speaking && (
          <button
            type="button"
            onClick={onStopSpeaking}
            className="min-h-11 rounded-lg border border-[#D6CBB8] bg-white px-2 py-2 text-sm font-semibold text-[#1C1917] hover:bg-[#F5EFE3]"
          >
            Stop Audio
          </button>
        )}
        <button
          type="button"
          aria-expanded={optionsOpen}
          aria-controls={optionsId}
          onClick={() => setOptionsOpen((open) => !open)}
          className="min-h-11 px-2 text-sm font-medium text-[#5A534C] underline-offset-4 hover:underline"
        >
          Voice options
        </button>
      </div>
      {optionsOpen && (
        <div
          id={optionsId}
          className="flex flex-wrap items-center gap-3 border-t border-[#E7DEC9] pt-3"
        >
          <select
            aria-label="Voice language"
            data-testid="voice-lang-select"
            value={language}
            onChange={(e) => onLanguageChange(e.target.value as VoiceLanguage)}
            disabled={listening || disabled}
            className="focus:border-action min-h-11 max-w-full rounded-lg border border-[#8A7F6D] bg-white px-2 py-1 text-base font-medium text-[#1C1917] disabled:opacity-50"
          >
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">Hindi / Hinglish</option>
          </select>

          {ttsSupported && (
            <button
              type="button"
              data-testid="tts-toggle-btn"
              aria-pressed={autoSpeak}
              onClick={() => onAutoSpeakChange(!autoSpeak)}
              className={`min-h-11 rounded-lg px-2.5 py-2 text-sm font-semibold transition ${
                autoSpeak
                  ? "bg-[#15803D] text-white hover:bg-green-800"
                  : "border border-[#D6CBB8] bg-white text-[#44403C] hover:bg-[#F5EFE3]"
              }`}
            >
              {autoSpeak ? "Speak Replies: On" : "Speak Replies: Off"}
            </button>
          )}
        </div>
      )}

      {(listening || shownTranscript) && (
        <div
          data-testid="voice-transcript-banner"
          className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-sm text-[#1C1917]"
        >
          <span className="mr-1.5 font-mono text-[13px] font-bold text-[#EA580C] uppercase">
            {listening ? (interimTranscript ? "Listening" : "Listening…") : "Transcript"}
          </span>
          <span>{shownTranscript || "Speak your order request clearly..."}</span>
        </div>
      )}

      {voiceError && (
        <div
          data-testid="voice-error-notice"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-800"
        >
          {voiceError}
        </div>
      )}
    </div>
  );
}
