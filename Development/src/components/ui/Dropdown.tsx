"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

export interface DropdownItem {
  label: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
}

export interface DropdownProps {
  /** Content of the trigger button. Defaults to a horizontal-dots glyph. */
  trigger?: ReactNode;
  /** Accessible name for the trigger — required when `trigger` is icon-only. */
  label?: string;
  items?: readonly DropdownItem[];
  /** Custom menu content. Give interactive nodes role="menuitem" to join arrow-key nav. */
  children?: ReactNode;
  align?: "start" | "end";
  /** Prefer opening above the trigger when a menu sits near the bottom edge. */
  side?: "bottom" | "top";
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
  disabled?: boolean;
}

const MENU_ITEM_SELECTOR = '[role="menuitem"]:not([aria-disabled="true"]):not([disabled])';

export function Dropdown({
  trigger,
  label = "Open menu",
  items,
  children,
  align = "end",
  side = "bottom",
  className,
  triggerClassName,
  menuClassName,
  disabled = false,
}: DropdownProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const menuItems = useCallback(
    (): HTMLElement[] =>
      menuRef.current
        ? Array.from(menuRef.current.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR))
        : [],
    [],
  );

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const focusAt = useCallback(
    (index: number) => {
      const list = menuItems();
      if (list.length === 0) return;
      const next = ((index % list.length) + list.length) % list.length;
      list[next].focus();
    },
    [menuItems],
  );

  // Outside click / focus leaving the menu closes it.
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

  // Opening always lands focus on the first item so the keyboard path is immediate.
  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => focusAt(0));
    return () => window.cancelAnimationFrame(id);
  }, [open, focusAt]);

  function onTriggerKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      window.requestAnimationFrame(() => focusAt(-1));
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  function onMenuKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const list = menuItems();
    const current = list.indexOf(document.activeElement as HTMLElement);
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        focusAt(current + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        focusAt(current - 1);
        break;
      case "Home":
        e.preventDefault();
        focusAt(0);
        break;
      case "End":
        e.preventDefault();
        focusAt(list.length - 1);
        break;
      case "Escape":
        e.preventDefault();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
      default:
        break;
    }
  }

  return (
    <div ref={wrapRef} className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={typeof trigger === "string" ? undefined : label}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onTriggerKeyDown}
        className={cn(
          "inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-md px-2 text-sm text-text-2 sm:h-8 sm:min-w-0",
          "transition-colors hover:bg-surface-2 hover:text-text",
          "disabled:pointer-events-none disabled:opacity-50",
          open && "bg-surface-2 text-text",
          triggerClassName,
        )}
      >
        {trigger ?? (
          <svg viewBox="0 0 24 24" fill="none" width="18" height="18" aria-hidden="true">
            <circle cx="5" cy="12" r="1.25" fill="currentColor" />
            <circle cx="12" cy="12" r="1.25" fill="currentColor" />
            <circle cx="19" cy="12" r="1.25" fill="currentColor" />
          </svg>
        )}
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={typeof trigger === "string" ? trigger : label}
          onKeyDown={onMenuKeyDown}
          className={cn(
            "absolute z-40 min-w-44 overflow-hidden rounded-lg border border-border bg-surface p-1 shadow-lg",
            align === "end" ? "right-0" : "left-0",
            side === "top" ? "bottom-full mb-1" : "top-full mt-1",
            menuClassName,
          )}
        >
          {items
            ? items.map((item, i) => (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  aria-disabled={item.disabled || undefined}
                  onClick={() => {
                    if (item.disabled) return;
                    close(true);
                    item.onSelect();
                  }}
                  className={cn(
                    "flex min-h-11 w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm sm:min-h-0",
                    "transition-colors disabled:pointer-events-none disabled:opacity-50",
                    item.danger
                      ? "text-danger hover:bg-danger-soft"
                      : "text-text hover:bg-surface-2",
                  )}
                >
                  {item.icon ? (
                    <span className="inline-flex shrink-0 text-text-3">{item.icon}</span>
                  ) : null}
                  <span className="truncate">{item.label}</span>
                </button>
              ))
            : children}
        </div>
      ) : null}
    </div>
  );
}

export default Dropdown;
