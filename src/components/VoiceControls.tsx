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
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsId = useId();

  const controlsRef = useRef<HTMLDivElement>(null);
  const optionsButtonRef = useRef<HTMLButtonElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    if (!optionsOpen) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !controlsRef.current?.contains(event.target))
        setOptionsOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOptionsOpen(false);
        optionsButtonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [optionsOpen]);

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
    setOptionsOpen(false);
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

  return (
    <div ref={controlsRef} className="relative flex min-w-0 items-center gap-1">
      <button
        type="button"
        data-testid={sttSupported === false ? "voice-unsupported-notice" : "voice-toggle-btn"}
        aria-label={
          sttSupported === false
            ? "Voice unavailable in this browser"
            : listening
              ? "Stop Voice"
              : "Start Voice"
        }
        title={
          sttSupported === false
            ? "Voice is unavailable in this browser"
            : listening
              ? "Stop listening"
              : "Dictate a message"
        }
        aria-pressed={listening}
        disabled={disabled || sttSupported !== true}
        onClick={listening ? stopListening : startListening}
        className={`inline-flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-40 ${listening ? "bg-red-50 text-red-700" : "text-[#6B6861] hover:bg-[#F0EEE8]"}`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-[19px] w-[19px]"
          aria-hidden="true"
        >
          <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-3 0h6" />
        </svg>
      </button>
      <button
        ref={optionsButtonRef}
        type="button"
        aria-label="Voice options"
        title="Voice options"
        aria-expanded={optionsOpen}
        aria-controls={optionsId}
        onClick={() => {
          setVoiceError(null);
          setOptionsOpen((open) => !open);
        }}
        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#6B6861] hover:bg-[#F0EEE8] [&_svg]:h-[19px] [&_svg]:w-[19px]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        >
          <path d="M4 7h9m4 0h3M4 17h3m4 0h9" />
          <circle cx="15" cy="7" r="2" />
          <circle cx="9" cy="17" r="2" />
        </svg>
      </button>
      {speaking && (
        <button
          type="button"
          onClick={onStopSpeaking}
          className="min-h-10 px-2 text-sm font-medium text-[#6B6861]"
        >
          Stop audio
        </button>
      )}
      {listening && (
        <span
          data-testid="voice-transcript-banner"
          role="status"
          className="max-w-40 truncate text-[13px] text-[#6B6861]"
        >
          {interimTranscript || "Listening…"}
        </span>
      )}
      {optionsOpen && (
        <div
          id={optionsId}
          className="absolute bottom-full left-0 z-30 mb-3 w-64 max-w-[calc(100vw-56px)] rounded-xl border border-[#DEDAD1] bg-white p-4 text-sm text-[#292824] shadow-lg"
        >
          <label className="mb-2 block font-medium" htmlFor={`${optionsId}-language`}>
            Voice language
          </label>
          <select
            id={`${optionsId}-language`}
            aria-label="Voice language"
            data-testid="voice-lang-select"
            value={language}
            onChange={(event) => onLanguageChange(event.target.value as VoiceLanguage)}
            disabled={listening || disabled}
            className="min-h-11 w-full rounded-lg border border-[#B4AFA5] bg-white px-2 text-base"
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
              className="mt-3 min-h-11 w-full rounded-lg bg-[#F3F1EC] px-3 text-left"
            >
              Read replies aloud: {autoSpeak ? "On" : "Off"}
            </button>
          )}
        </div>
      )}
      {voiceError && (
        <p
          role="alert"
          data-testid="voice-error-notice"
          className="absolute bottom-full left-0 z-30 mb-3 w-64 max-w-[calc(100vw-56px)] rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-800"
        >
          {voiceError}
        </p>
      )}
    </div>
  );
}
