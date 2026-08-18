import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button, type ButtonVariant } from "./Button";

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  variant?: ButtonVariant;
}

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** Defaults to a neutral tray glyph. */
  icon?: ReactNode;
  action?: EmptyStateAction;
  /** Rendered under the primary action — a secondary link or hint. */
  children?: ReactNode;
  className?: string;
  size?: "sm" | "md";
}

function DefaultIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      width="20"
      height="20"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3.5 13.5h4l1.2 2.2h6.6l1.2-2.2h4" />
      <path d="M5.6 5.4 3.5 13.5v3.6a1.9 1.9 0 0 0 1.9 1.9h13.2a1.9 1.9 0 0 0 1.9-1.9v-3.6L18.4 5.4a1.9 1.9 0 0 0-1.7-1.1H7.3a1.9 1.9 0 0 0-1.7 1.1Z" />
    </svg>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  children,
  className,
  size = "md",
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        size === "sm" ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 text-text-3">
        {icon ?? <DefaultIcon />}
      </span>
      <div className="max-w-sm space-y-1">
        <p className="text-sm font-medium text-text">{title}</p>
        {description ? <p className="text-xs leading-5 text-text-2">{description}</p> : null}
      </div>
      {action ? (
        <Button size="sm" variant={action.variant ?? "primary"} onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
      {children}
    </div>
  );
}

export default EmptyState;
