"use client";

/**
 * The capture box: one field, type or speak, a ticket comes out.
 *
 * The mic is deliberately optional at every level — no MediaRecorder, no
 * permission, or no transcription key all end in the same place: a textarea
 * that still works. Voice is an accelerator, never a dependency.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Button, Spinner, Textarea, Tooltip, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  submitCapture,
  transcribeAudio,
  type CaptureProject,
  type CaptureSubmission,
} from "@/lib/actions/capture";
import { DraftCard } from "./DraftCard";

/** Past this a recording is a meeting, not a ticket. Also keeps us under the 10MB cap. */
const MAX_RECORDING_MS = 120_000;
/** Below this a press reads as a click, so the mic latches on instead of stopping. */
const HOLD_THRESHOLD_MS = 400;
/** Matches the server guard; checked here too so an oversized clip is never uploaded. */
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export interface CaptureBoxProps {
  projects: CaptureProject[];
  /** Called after a ticket is filed, so a modal can close or a list can refresh. */
  onFiled?: (ticket: { id: string; key: string }) => void;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
}

type MicState = "checking" | "ready" | "unsupported" | "denied" | "unavailable";

/** Something that went wrong at runtime and rules the mic out for this session. */
type MicIssue = "denied" | "unavailable";

const noopSubscribe = () => () => {};

/** Capability detection must not run during SSR, or the markup mismatches. */
function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

function pickMimeType(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      // isTypeSupported throws on some older engines; fall through to the default.
    }
  }
  return "";
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}

export function CaptureBox({
  projects,
  onFiled,
  autoFocus = false,
  placeholder = "Describe the task or bug, or hold the mic to speak",
  className,
}: CaptureBoxProps) {
  const { toast } = useToast();

  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submission, setSubmission] = useState<CaptureSubmission | null>(null);

  const [micIssue, setMicIssue] = useState<MicIssue | null>(null);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAtRef = useRef(0);
  const pressedAtRef = useRef(0);
  /** "hold" = finger still down, "toggle" = latched by a short click. */
  const modeRef = useRef<"idle" | "hold" | "toggle">("idle");
  const pulseRef = useRef<HTMLSpanElement | null>(null);

  const isClient = useIsClient();
  const canRecord =
    isClient &&
    typeof MediaRecorder !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const micState: MicState = !isClient
    ? "checking"
    : !canRecord
      ? "unsupported"
      : (micIssue ?? "ready");

  const releaseHardware = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    if (pulseRef.current) {
      pulseRef.current.style.transform = "scale(1)";
      pulseRef.current.style.opacity = "0.35";
    }
  }, []);

  // Never leave the mic light on because a modal closed mid-recording.
  useEffect(() => releaseHardware, [releaseHardware]);

  const upload = useCallback(
    async (blob: Blob, mimeType: string) => {
      if (blob.size > MAX_AUDIO_BYTES) {
        toast("That recording is too long. Keep voice notes under two minutes.", {
          variant: "error",
        });
        return;
      }

      setTranscribing(true);
      try {
        const form = new FormData();
        form.append("audio", blob, `capture.${extensionFor(mimeType)}`);
        const result = await transcribeAudio(form);

        if (!result.ok) {
          // A missing key is permanent for this session, so stop offering the mic.
          if (result.error.includes("not configured")) setMicIssue("unavailable");
          toast(result.error, { variant: "error" });
          return;
        }

        setText((prev) => (prev.trim() ? `${prev.trim()} ${result.data.text}` : result.data.text));
        textareaRef.current?.focus();
      } finally {
        setTranscribing(false);
      }
    },
    [toast],
  );

  const stopRecording = useCallback(() => {
    modeRef.current = "idle";
    const recorder = recorderRef.current;
    if (!recorder) {
      setRecording(false);
      releaseHardware();
      return;
    }
    if (recorder.state !== "inactive") recorder.stop();
    setRecording(false);
  }, [releaseHardware]);

  const startRecording = useCallback(async () => {
    if (recorderRef.current) return;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      modeRef.current = "idle";
      setMicIssue("denied");
      return;
    }

    // The user may have let go while the permission prompt was up.
    if (modeRef.current === "idle") {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    streamRef.current = stream;
    const mimeType = pickMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
    chunksRef.current = [];

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const type = recorder.mimeType || mimeType || "audio/webm";
      const blob = new Blob(chunksRef.current, { type });
      chunksRef.current = [];
      recorderRef.current = null;
      releaseHardware();
      setElapsed(0);
      if (blob.size > 0) void upload(blob, type);
    };

    recorderRef.current = recorder;
    recorder.start();
    startedAtRef.current = Date.now();
    setElapsed(0);
    setRecording(true);

    timerRef.current = setInterval(() => {
      const ms = Date.now() - startedAtRef.current;
      setElapsed(ms);
      if (ms >= MAX_RECORDING_MS) {
        toast("Two minutes is the limit for a voice note.", { variant: "info" });
        stopRecording();
      }
    }, 200);

    // The level meter writes straight to the DOM: a 60fps setState would rerender
    // the whole composer for a decorative pulse.
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const deviation = (samples[i] - 128) / 128;
          sum += deviation * deviation;
        }
        const level = Math.min(1, Math.sqrt(sum / samples.length) * 6);
        const node = pulseRef.current;
        if (node) {
          node.style.transform = `scale(${(1 + level * 0.9).toFixed(3)})`;
          node.style.opacity = (0.3 + level * 0.5).toFixed(2);
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // No Web Audio: the recording still works, it just does not pulse.
    }
  }, [releaseHardware, stopRecording, toast, upload]);

  function onMicPointerDown() {
    if (transcribing) return;
    if (modeRef.current === "toggle") {
      stopRecording();
      return;
    }
    if (modeRef.current !== "idle") return;
    pressedAtRef.current = Date.now();
    modeRef.current = "hold";
    void startRecording();
  }

  function onMicPointerUp() {
    if (modeRef.current !== "hold") return;
    // A quick tap latches recording on; a real hold ends when the finger lifts.
    if (Date.now() - pressedAtRef.current < HOLD_THRESHOLD_MS) {
      modeRef.current = "toggle";
      return;
    }
    stopRecording();
  }

  function onMicKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.repeat) return;
    if (event.key !== " " && event.key !== "Enter") return;
    // Suppress the synthetic click so keyboard use is one toggle, not two.
    event.preventDefault();
    if (recording) {
      stopRecording();
      return;
    }
    if (transcribing) return;
    modeRef.current = "toggle";
    void startRecording();
  }

  async function handleSubmit() {
    const value = text.trim();
    if (!value || submitting) return;

    setSubmitting(true);
    const result = await submitCapture({ text: value, source: "WEB" });
    setSubmitting(false);

    if (!result.ok) {
      toast(result.error, { variant: "error" });
      return;
    }
    setSubmission(result.data);
  }

  function handleCreated(ticket: { id: string; key: string }) {
    setSubmission(null);
    setText("");
    toast(`${ticket.key} created`, { variant: "success" });
    onFiled?.(ticket);
  }

  const micDisabled = micState !== "ready" || transcribing;
  const micReason =
    micState === "unsupported"
      ? "This browser cannot record audio. Type the note instead."
      : micState === "denied"
        ? "Microphone access was blocked. Allow it in your browser settings."
        : micState === "unavailable"
          ? "Voice transcription is not configured. Type the note instead."
          : null;

  if (submission) {
    return (
      <DraftCard
        className={className}
        messageId={submission.messageId}
        draft={submission.draft}
        suggestion={submission.suggestion}
        projects={projects}
        onCreated={handleCreated}
        onDiscard={() => setSubmission(null)}
      />
    );
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div
        className={cn(
          "rounded-xl border bg-surface p-3 shadow-sm transition-colors",
          recording ? "border-accent" : "border-border",
        )}
      >
        <Textarea
          ref={textareaRef}
          value={text}
          autoFocus={autoFocus}
          minRows={3}
          maxRows={14}
          placeholder={placeholder}
          aria-label="What needs doing"
          disabled={submitting}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              void handleSubmit();
            }
          }}
          className="border-0 bg-transparent px-0 shadow-none hover:border-0 focus:outline-none"
          containerClassName="gap-0"
        />

        <div className="mt-2 flex items-center gap-2 border-t border-border pt-2">
          <Tooltip
            content={micReason ?? "Hold to speak, or click to start and stop"}
            side="top"
          >
            <button
              type="button"
              aria-label={recording ? "Stop recording" : "Record a voice note"}
              aria-pressed={recording}
              disabled={micDisabled}
              onPointerDown={onMicPointerDown}
              onPointerUp={onMicPointerUp}
              onPointerLeave={onMicPointerUp}
              onPointerCancel={onMicPointerUp}
              onKeyDown={onMicKeyDown}
              onContextMenu={(event) => event.preventDefault()}
              className={cn(
                "relative inline-flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full",
                "transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40",
                recording
                  ? "bg-danger-soft text-danger"
                  : "bg-surface-2 text-text-2 hover:bg-surface-3 hover:text-text",
              )}
            >
              {recording ? (
                <span
                  ref={pulseRef}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-danger/30"
                  style={{ opacity: 0.35 }}
                />
              ) : null}
              <span className="relative">
                {transcribing ? <Spinner size="sm" label={null} /> : <MicIcon />}
              </span>
            </button>
          </Tooltip>

          <div className="min-w-0 flex-1">
            <p role="status" aria-live="polite" className="truncate text-xs text-text-2">
              {recording
                ? `Recording ${formatElapsed(elapsed)}`
                : transcribing
                  ? "Transcribing"
                  : micReason
                    ? micReason
                    : "Cmd + Enter to submit"}
            </p>
          </div>

          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            disabled={!text.trim() || recording}
            onClick={() => void handleSubmit()}
          >
            {submitting ? "Reading" : "Continue"}
          </Button>
        </div>
      </div>

      {projects.length === 0 ? (
        <p className="text-xs text-text-3">
          You are not on any project yet, so there is nowhere to file this. Ask an admin to add you.
        </p>
      ) : null}
    </div>
  );
}

function MicIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  );
}

export default CaptureBox;
