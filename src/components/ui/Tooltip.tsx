"use client";

import {
  cloneElement,
  isValidElement,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

export type TooltipSide = "top" | "bottom" | "left" | "right";

const SIDE: Record<TooltipSide, string> = {
  top: "bottom-full left-1/2 -translate-x-1/2 mb-1.5",
  bottom: "top-full left-1/2 -translate-x-1/2 mt-1.5",
  left: "right-full top-1/2 -translate-y-1/2 mr-1.5",
  right: "left-full top-1/2 -translate-y-1/2 ml-1.5",
};

export interface TooltipProps {
  content: ReactNode;
  children: ReactElement<{ "aria-describedby"?: string }>;
  side?: TooltipSide;
  /** Delay before showing on hover, in ms. Keyboard focus shows immediately. */
  delay?: number;
  className?: string;
  disabled?: boolean;
}

export function Tooltip({
  content,
  children,
  side = "top",
  delay = 250,
  className,
  disabled = false,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function show(immediate: boolean) {
    if (disabled) return;
    if (timer.current) clearTimeout(timer.current);
    if (immediate || delay <= 0) {
      setOpen(true);
      return;
    }
    timer.current = setTimeout(() => setOpen(true), delay);
  }

  function hide() {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
  }

  const describedBy = [children.props["aria-describedby"], open && !disabled ? id : null]
    .filter(Boolean)
    .join(" ") || undefined;
  const trigger = isValidElement(children)
    ? cloneElement(children, { "aria-describedby": describedBy })
    : children;

  return (
    <span
      className={cn("relative inline-flex", className)}
      onMouseEnter={() => show(false)}
      onMouseLeave={hide}
      onFocusCapture={() => show(true)}
      onBlurCapture={hide}
      // Escape dismisses without moving focus, per APG tooltip guidance.
      onKeyDown={(e) => {
        if (e.key === "Escape") hide();
      }}
    >
      {trigger}
      {open && !disabled ? (
        <span
          role="tooltip"
          id={id}
          className={cn(
            "pointer-events-none absolute z-50 max-w-56 rounded-md border border-border bg-surface px-2 py-1",
            "text-xs font-medium text-text shadow-lg",
            "w-max text-center",
            SIDE[side],
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}

export default Tooltip;
