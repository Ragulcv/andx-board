"use client";

import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export interface DatePickerProps {
  value: Date | null;
  onChange: (value: Date | null) => void;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  /** date-fns format for the trigger text. */
  displayFormat?: string;
  min?: Date;
  max?: Date;
  disabled?: boolean;
  clearable?: boolean;
  align?: "start" | "end";
  className?: string;
  id?: string;
}

export function DatePicker({
  value,
  onChange,
  label,
  hint,
  error,
  placeholder = "Pick a date",
  displayFormat = "d MMM yyyy",
  min,
  max,
  disabled = false,
  clearable = true,
  align = "start",
  className,
  id,
}: DatePickerProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Date>(() => startOfMonth(value ?? new Date()));
  const [cursor, setCursor] = useState<Date>(() => startOfDay(value ?? new Date()));
  // Only steal focus into the grid after a keyboard move, so opening by mouse stays calm.
  const focusGrid = useRef(false);

  const isDisabledDay = useCallback(
    (d: Date) => (min ? d < startOfDay(min) : false) || (max ? d > startOfDay(max) : false),
    [min, max],
  );

  // Opening re-syncs month + cursor to the selected value, so a reopened picker
  // never shows a stale month left over from browsing.
  const openPicker = useCallback(
    (moveFocusToGrid: boolean) => {
      const base = startOfDay(value ?? new Date());
      setView(startOfMonth(base));
      setCursor(base);
      focusGrid.current = moveFocusToGrid;
      setOpen(true);
    },
    [value],
  );

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent | TouchEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !focusGrid.current) return;
    gridRef.current?.querySelector<HTMLElement>('[data-cursor="true"]')?.focus();
  }, [open, cursor]);

  const close = useCallback((restoreFocus: boolean) => {
    focusGrid.current = false;
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  function commit(d: Date) {
    if (isDisabledDay(d)) return;
    onChange(startOfDay(d));
    close(true);
  }

  function moveCursor(next: Date) {
    focusGrid.current = true;
    setCursor(next);
    if (!isSameMonth(next, view)) setView(startOfMonth(next));
  }

  function onGridKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    switch (e.key) {
      case "ArrowLeft":
        e.preventDefault();
        moveCursor(addDays(cursor, -1));
        break;
      case "ArrowRight":
        e.preventDefault();
        moveCursor(addDays(cursor, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        moveCursor(addDays(cursor, -7));
        break;
      case "ArrowDown":
        e.preventDefault();
        moveCursor(addDays(cursor, 7));
        break;
      case "PageUp":
        e.preventDefault();
        moveCursor(addMonths(cursor, -1));
        break;
      case "PageDown":
        e.preventDefault();
        moveCursor(addMonths(cursor, 1));
        break;
      case "Home":
        e.preventDefault();
        moveCursor(startOfWeek(cursor));
        break;
      case "End":
        e.preventDefault();
        moveCursor(endOfWeek(cursor));
        break;
      case "Escape":
        e.preventDefault();
        close(true);
        break;
      default:
        break;
    }
  }

  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(view)),
    end: endOfWeek(endOfMonth(view)),
  });

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label ? (
        <label htmlFor={fieldId} className="text-xs font-medium text-text-2">
          {label}
        </label>
      ) : null}

      <div ref={wrapRef} className="relative">
        <button
          ref={triggerRef}
          id={fieldId}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
          onClick={() => (open ? close(false) : openPicker(false))}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && !open) {
              e.preventDefault();
              openPicker(true);
            }
          }}
          className={cn(
            "flex h-11 w-full items-center justify-between gap-2 rounded-lg border bg-surface px-3 text-sm sm:h-9",
            "transition-colors disabled:cursor-not-allowed disabled:bg-surface-2",
            error ? "border-danger" : "border-border hover:border-border-strong",
          )}
        >
          <span className={value ? "text-text" : "text-text-3"}>
            {value ? format(value, displayFormat) : placeholder}
          </span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            width="16"
            height="16"
            aria-hidden="true"
            className="shrink-0 text-text-3"
          >
            <rect
              x="3.5"
              y="5"
              width="17"
              height="15"
              rx="2.5"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M3.5 9.5h17M8 3.5v3M16 3.5v3"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>

        {open ? (
          <div
            role="dialog"
            aria-label="Choose date"
            className={cn(
              "absolute z-40 mt-1 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface p-3 shadow-lg sm:w-64",
              align === "end" ? "right-0" : "left-0",
            )}
          >
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setView((v) => addMonths(v, -1))}
                className="inline-flex size-10 items-center justify-center rounded-md text-text-3 transition-colors hover:bg-surface-2 hover:text-text sm:size-7"
              >
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16" aria-hidden="true">
                  <path
                    d="m14 6-6 6 6 6"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <span aria-live="polite" className="text-xs font-semibold text-text">
                {format(view, "MMMM yyyy")}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setView((v) => addMonths(v, 1))}
                className="inline-flex size-10 items-center justify-center rounded-md text-text-3 transition-colors hover:bg-surface-2 hover:text-text sm:size-7"
              >
                <svg viewBox="0 0 24 24" fill="none" width="16" height="16" aria-hidden="true">
                  <path
                    d="m10 6 6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>

            <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold text-text-3">
              {DOW.map((d) => (
                <span key={d} className="py-1">
                  {d}
                </span>
              ))}
            </div>

            <div ref={gridRef} onKeyDown={onGridKeyDown} className="grid grid-cols-7 gap-0.5">
              {days.map((day) => {
                const selected = value ? isSameDay(day, value) : false;
                const outside = !isSameMonth(day, view);
                const dayDisabled = isDisabledDay(day);
                const isCursor = isSameDay(day, cursor);
                return (
                  <button
                    key={day.toISOString()}
                    type="button"
                    data-cursor={isCursor || undefined}
                    tabIndex={isCursor ? 0 : -1}
                    disabled={dayDisabled}
                    aria-current={isToday(day) ? "date" : undefined}
                    aria-pressed={selected}
                    aria-label={format(day, "EEEE d MMMM yyyy")}
                    onClick={() => commit(day)}
                    className={cn(
                      "flex h-10 items-center justify-center rounded-md text-xs transition-colors sm:h-8",
                      "disabled:pointer-events-none disabled:opacity-30",
                      selected
                        ? "bg-accent font-semibold text-accent-fg"
                        : isToday(day)
                          ? "font-semibold text-accent ring-1 ring-accent hover:bg-surface-2"
                          : outside
                            ? "text-text-3 hover:bg-surface-2"
                            : "text-text hover:bg-surface-2",
                    )}
                  >
                    {format(day, "d")}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
              <button
                type="button"
                onClick={() => commit(startOfDay(new Date()))}
                className="min-h-11 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-surface-2 sm:min-h-0"
              >
                Today
              </button>
              {clearable && value ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange(null);
                    close(true);
                  }}
                  className="min-h-11 rounded-md px-2 py-1 text-xs font-medium text-text-3 transition-colors hover:bg-surface-2 hover:text-text sm:min-h-0"
                >
                  Clear
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {error ? (
        <p id={`${fieldId}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fieldId}-hint`} className="text-xs text-text-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export default DatePicker;
