"use client";

/**
 * Global quick capture: the box is one keystroke away from anywhere in the app.
 *
 * Project and member options load on first open rather than with every page —
 * capture is meant to be always available, so it must cost nothing until used.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Modal, Spinner } from "@/components/ui";
import { getCaptureOptions, type CaptureProject } from "@/lib/actions/capture";
import { CaptureBox } from "./CaptureBox";

export interface QuickCaptureApi {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

const QuickCaptureContext = createContext<QuickCaptureApi | null>(null);

export function useQuickCapture(): QuickCaptureApi {
  const ctx = useContext(QuickCaptureContext);
  if (!ctx) throw new Error("useQuickCapture must be used inside a <QuickCaptureProvider>");
  return ctx;
}

/** Cmd/Ctrl+K belongs to whatever the user is typing into, not to us. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export interface QuickCaptureProviderProps {
  children: ReactNode;
  /** Pass the options in to skip the on-open fetch, e.g. from a page that has them. */
  projects?: CaptureProject[];
  onFiled?: (ticket: { id: string; key: string }) => void;
}

export function QuickCaptureProvider({
  children,
  projects: provided,
  onFiled,
}: QuickCaptureProviderProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [projects, setProjects] = useState<CaptureProject[] | null>(provided ?? null);

  // Mirrors of state read from the keydown listener, so the shortcut can be
  // registered exactly once instead of re-binding on every open and close.
  const openRef = useRef(false);
  const requestedRef = useRef(provided !== undefined);

  const loadOptions = useCallback(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    void getCaptureOptions().then((result) => setProjects(result.ok ? result.data : []));
  }, []);

  const open = useCallback(() => {
    openRef.current = true;
    setIsOpen(true);
    loadOptions();
  }, [loadOptions]);

  const close = useCallback(() => {
    openRef.current = false;
    setIsOpen(false);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      if (openRef.current) close();
      else open();
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, close]);

  const api = useMemo<QuickCaptureApi>(() => ({ isOpen, open, close }), [isOpen, open, close]);

  return (
    <QuickCaptureContext.Provider value={api}>
      {children}

      <Modal
        open={isOpen}
        onClose={close}
        size="lg"
        title="Quick capture"
        description="Write what needs doing. You will confirm the draft before anything is filed."
        // A stray backdrop click would throw away a note the user just entered.
        closeOnBackdrop={false}
      >
        {projects === null ? (
          <div className="flex items-center gap-2 py-8 text-sm text-text-2">
            <Spinner size="sm" label={null} />
            Loading your projects
          </div>
        ) : (
          <CaptureBox
            autoFocus
            projects={projects}
            onFiled={(ticket) => {
              close();
              onFiled?.(ticket);
            }}
          />
        )}
      </Modal>
    </QuickCaptureContext.Provider>
  );
}

export interface QuickCaptureButtonProps {
  className?: string;
  label?: string;
}

/** Trigger for an app shell. Anything else can call `useQuickCapture().open()`. */
export function QuickCaptureButton({ className, label = "Capture" }: QuickCaptureButtonProps) {
  const { open } = useQuickCapture();

  return (
    <button
      type="button"
      onClick={open}
      className={
        className ??
        "inline-flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 text-xs font-medium text-text-2 transition-colors hover:bg-surface-2 hover:text-text sm:h-8"
      }
    >
      <PlusIcon />
      {label}
      <kbd className="rounded bg-surface-2 px-1 font-sans text-[10px] text-text-3">
        {"⌘K"}
      </kbd>
    </button>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

export default QuickCaptureProvider;
