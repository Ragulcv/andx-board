import { cn } from "@/lib/cn";

export type SpinnerSize = "xs" | "sm" | "md";

const SIZE: Record<SpinnerSize, string> = {
  xs: "h-3 w-3",
  sm: "h-4 w-4",
  md: "h-5 w-5",
};

export interface SpinnerProps {
  size?: SpinnerSize;
  className?: string;
  /** Announced to screen readers; pass null on decorative spinners inside a labelled control. */
  label?: string | null;
}

export function Spinner({ size = "sm", className, label = "Loading" }: SpinnerProps) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-live={label ? "polite" : undefined}
      aria-hidden={label ? undefined : true}
      className={cn("inline-flex shrink-0 items-center justify-center", className)}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={cn("animate-spin", SIZE[size])}
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" opacity="0.25" />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

export default Spinner;
