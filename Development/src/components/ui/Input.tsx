"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export interface FieldChromeProps {
  id: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Shared label / hint / error chrome. Exported so Textarea (and any future field)
 * renders identical structure and wiring without a second copy of the a11y ids.
 */
export function FieldChrome({
  id,
  label,
  hint,
  error,
  required,
  className,
  children,
}: FieldChromeProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label ? (
        <label htmlFor={id} className="text-xs font-medium text-text-2">
          {label}
          {required ? (
            <span className="ml-0.5 text-danger" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}

      {children}

      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-text-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Shared control surface so input, textarea and select are visually identical. */
export const controlClass = (invalid: boolean): string =>
  cn(
    "w-full rounded-lg border bg-surface px-3 text-sm text-text",
    "placeholder:text-text-3",
    "transition-colors duration-150",
    "disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-text-3",
    invalid ? "border-danger" : "border-border hover:border-border-strong",
  );

/** ids for aria-describedby, mirroring what FieldChrome renders. */
export const describedBy = (
  id: string,
  hint: ReactNode,
  error: ReactNode,
): string | undefined => {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
};

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Wrapper class; use `className` for the input element itself. */
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, required, id, className, containerClassName, ...rest },
  ref,
) {
  const autoId = useId();
  const fieldId = id ?? autoId;

  return (
    <FieldChrome
      id={fieldId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      <input
        ref={ref}
        id={fieldId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(controlClass(Boolean(error)), "h-11 sm:h-9", className)}
        {...rest}
      />
    </FieldChrome>
  );
});

export default Input;
