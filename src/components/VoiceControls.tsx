"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_VOICE_BYTES, MAX_VOICE_DURATION_MS, VOICE_MIME_TYPES } from "@/lib/voice";
import { transcribeRecording, VoiceTranscriptionError } from "@/lib/voice-client";
import styles from "./VoiceControls.module.css";

interface VoiceControlsProps {
  onTranscript: (text: string, language: string) => void;
  onVoiceStart: () => void;
  autoSpeak: boolean;
  onAutoSpeakChange: (enabled: boolean) => void;
  speaking: boolean;
  onStopSpeaking: () => void;
  disabled?: boolean;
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
  onTranscript,
  onVoiceStart,
  autoSpeak,
  onAutoSpeakChange,
  speaking,
  onStopSpeaking,
  disabled = false,
}: VoiceControlsProps) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [ttsSupported, setTtsSupported] = useState(false);
  const [phase, setPhase] = useState<
    "idle" | "requesting" | "listening" | "transcribing" | "retrying"
  >("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [retryAvailable, setRetryAvailable] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const clipRef = useRef<Blob | null>(null);
  const captureIdRef = useRef(0);
  const pendingRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const releaseMicrophone = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (silenceRef.current) clearInterval(silenceRef.current);
    timerRef.current = null;
    silenceRef.current = null;
    void audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
  }, []);

  const cancelCapture = useCallback(() => {
    captureIdRef.current++;
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    recorderRef.current = null;
    requestRef.current?.abort();
    clipRef.current = null;
    releaseMicrophone();
    pendingRef.current = false;
  }, [releaseMicrophone]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setSupported(
        typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia),
      );
      setTtsSupported("speechSynthesis" in window);
    });
    return () => {
      cancelAnimationFrame(raf);
      cancelCapture();
    };
  }, [cancelCapture]);

  function stopListening() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
    releaseMicrophone();
  }

  async function transcribeClip(clip: Blob, captureId: number) {
    setPhase("transcribing");
    setVoiceError(null);
    setRetryAvailable(false);
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const result = await transcribeRecording(clip, {
        signal: controller.signal,
        onRetry: () => {
          if (captureId === captureIdRef.current) setPhase("retrying");
        },
      });
      if (captureId !== captureIdRef.current) return;
      clipRef.current = null;
      onTranscriptRef.current(result.text, result.language);
    } catch (error) {
      if (captureId === captureIdRef.current) {
        const canRetry = error instanceof VoiceTranscriptionError && error.canRetry;
        if (!canRetry) clipRef.current = null;
        setVoiceError(
          error instanceof Error ? error.message : "Couldn't transcribe your recording. Try again.",
        );
        setRetryAvailable(canRetry);
      }
    } finally {
      if (captureId === captureIdRef.current) {
        requestRef.current = null;
        pendingRef.current = false;
        setPhase("idle");
      }
    }
  }

  function retryRecording() {
    const clip = clipRef.current;
    if (!clip || pendingRef.current || disabled) return;
    pendingRef.current = true;
    onVoiceStart();
    void transcribeClip(clip, ++captureIdRef.current);
  }

  function cancelTranscription() {
    cancelCapture();
    setPhase("idle");
    setVoiceError(null);
    setRetryAvailable(false);
  }

  async function startListening() {
    if (pendingRef.current || disabled) return;
    pendingRef.current = true;
    const captureId = ++captureIdRef.current;
    setVoiceError(null);
    setRetryAvailable(false);
    clipRef.current = null;
    setPhase("requesting");
    onVoiceStart();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      if (captureId !== captureIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = VOICE_MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error("UNSUPPORTED_RECORDING");
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        size += event.data.size;
        chunks.push(event.data);
        if (size > MAX_VOICE_BYTES && recorder.state === "recording") stopListening();
      };
      recorder.onerror = () => {
        cancelCapture();
        setPhase("idle");
        setVoiceError("Couldn't record your voice. Try again or type your message.");
      };
      recorder.onstop = async () => {
        releaseMicrophone();
        if (captureId !== captureIdRef.current) return;
        recorderRef.current = null;
        const clip = new Blob(chunks, { type: recorder.mimeType || mimeType });
        if (!clip.size || clip.size > MAX_VOICE_BYTES) {
          pendingRef.current = false;
          setPhase("idle");
          setVoiceError("Record a shorter message and try again.");
          return;
        }
        clipRef.current = clip;
        await transcribeClip(clip, captureId);
      };
      recorder.start(250);
      setPhase("listening");
      timerRef.current = setTimeout(stopListening, MAX_VOICE_DURATION_MS);
      // Finish after a pause, retaining tap-to-finish where Web Audio is unavailable.
      if (typeof AudioContext !== "undefined") {
        try {
          const context = new AudioContext();
          audioContextRef.current = context;
          void context.resume().catch(() => {});
          const analyser = context.createAnalyser();
          analyser.fftSize = 512;
          context.createMediaStreamSource(stream).connect(analyser);
          const samples = new Float32Array(analyser.fftSize);
          let heardSpeech = false;
          let lastSpeech = Date.now();
          silenceRef.current = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            const volume = Math.sqrt(
              samples.reduce((sum, value) => sum + value * value, 0) / samples.length,
            );
            if (volume > 0.015) {
              heardSpeech = true;
              lastSpeech = Date.now();
            } else if (heardSpeech && Date.now() - lastSpeech > 1400) stopListening();
          }, 150);
        } catch {
          /* Tap to finish remains available if the audio analyser is unsupported. */
        }
      }
    } catch (error) {
      if (captureId !== captureIdRef.current) return;
      cancelCapture();
      setPhase("idle");
      const name = error instanceof Error ? error.name : "";
      setVoiceError(
        name === "NotAllowedError" || name === "SecurityError"
          ? "Microphone permission denied. Allow microphone access in browser settings or type below."
          : name === "NotFoundError"
            ? "No microphone detected. Connect a microphone or type below."
            : "Couldn't start the microphone. Try again or type your message.",
      );
    }
  }

  const listening = phase === "listening";
  const waiting = phase !== "idle" && !listening;
  return (
    <div className={styles.controls}>
      <button
        type="button"
        data-testid={supported === false ? "voice-unsupported-notice" : "voice-toggle-btn"}
        aria-label={
          supported === false
            ? "Voice unavailable in this browser"
            : listening
              ? "Stop Voice"
              : "Start Voice"
        }
        title={
          supported === false
            ? "Voice is unavailable in this browser. Type your message."
            : listening
              ? "Finish recording"
              : "Speak in your language"
        }
        aria-pressed={listening}
        disabled={supported !== true || waiting || (disabled && !listening)}
        onClick={listening ? stopListening : () => void startListening()}
        className={styles.icon}
        data-listening={listening}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-3 0h6" />
        </svg>
      </button>
      {ttsSupported && (
        <button
          type="button"
          aria-label="Read replies aloud"
          title={`Read replies aloud: ${autoSpeak ? "On" : "Off"}`}
          data-testid="tts-toggle-btn"
          aria-pressed={autoSpeak}
          onClick={() => onAutoSpeakChange(!autoSpeak)}
          className={styles.icon}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M11 4 5 9H2v6h3l6 5V4Z" />
            {autoSpeak ? (
              <path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
            ) : (
              <path d="m16 9 6 6m0-6-6 6" />
            )}
          </svg>
        </button>
      )}
      {speaking && (
        <button type="button" onClick={onStopSpeaking} className={styles.stop}>
          Stop audio
        </button>
      )}
      {phase !== "idle" && (
        <span role="status" data-testid="voice-transcript-banner" className={styles.status}>
          {listening
            ? "Listening…"
            : phase === "requesting"
              ? "Allow microphone…"
              : phase === "retrying"
                ? "Retrying…"
                : "Transcribing…"}
        </span>
      )}
      {waiting && (
        <button type="button" onClick={cancelTranscription} className={styles.stop}>
          Cancel
        </button>
      )}
      {voiceError && (
        <p role="alert" data-testid="voice-error-notice" className={styles.error}>
          {voiceError}
          {retryAvailable && (
            <button
              type="button"
              onClick={retryRecording}
              disabled={disabled}
              className={styles.retry}
            >
              Retry recording
            </button>
          )}
        </p>
      )}
    </div>
  );
}
