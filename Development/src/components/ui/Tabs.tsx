"use client";

import {
  useId,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";

export interface TabItem {
  value: string;
  label: ReactNode;
  icon?: ReactNode;
  /** Rendered as a muted trailing number, e.g. an open-ticket count. */
  count?: number;
  disabled?: boolean;
}

export interface TabsProps {
  tabs: readonly TabItem[];
  value: string;
  onChange: (value: string) => void;
  /** Accessible name for the tablist. */
  label?: string;
  /** Shared id prefix so panels can point at their tab with aria-labelledby. */
  idPrefix?: string;
  className?: string;
  size?: "sm" | "md";
}

export function tabId(prefix: string, value: string): string {
  return `${prefix}-tab-${value}`;
}

export function tabPanelId(prefix: string, value: string): string {
  return `${prefix}-panel-${value}`;
}

export function Tabs({
  tabs,
  value,
  onChange,
  label = "Tabs",
  idPrefix,
  className,
  size = "md",
}: TabsProps) {
  const autoId = useId();
  const prefix = idPrefix ?? autoId;
  const listRef = useRef<HTMLDivElement>(null);

  const enabled = tabs.filter((t) => !t.disabled);

  function selectAndFocus(next: TabItem | undefined) {
    if (!next) return;
    onChange(next.value);
    // Focus follows selection, which is the expected pattern for automatic-activation tabs.
    listRef.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(tabId(prefix, next.value))}`)
      ?.focus();
  }

  function move(delta: number) {
    if (enabled.length === 0) return;
    const current = enabled.findIndex((t) => t.value === value);
    const nextIndex = ((current + delta) % enabled.length + enabled.length) % enabled.length;
    selectAndFocus(enabled[nextIndex]);
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    switch (e.key) {
      case "ArrowRight":
        e.preventDefault();
        move(1);
        break;
      case "ArrowLeft":
        e.preventDefault();
        move(-1);
        break;
      case "Home":
        e.preventDefault();
        selectAndFocus(enabled[0]);
        break;
      case "End":
        e.preventDefault();
        selectAndFocus(enabled[enabled.length - 1]);
        break;
      default:
        break;
    }
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn("flex max-w-full items-center gap-1 overflow-x-auto border-b border-border", className)}
    >
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            id={tabId(prefix, tab.value)}
            role="tab"
            type="button"
            aria-selected={active}
            // Only the active tab points at a panel: TabPanel unmounts when it is
            // not selected, so setting this on every tab leaves the inactive ones
            // referencing element ids that are not in the document.
            aria-controls={active ? tabPanelId(prefix, tab.value) : undefined}
            // Roving tabindex: only the active tab is in the tab order.
            tabIndex={active ? 0 : -1}
            disabled={tab.disabled}
            onClick={() => onChange(tab.value)}
            className={cn(
              "-mb-px inline-flex items-center gap-1.5 border-b-2 font-medium transition-colors",
              "disabled:pointer-events-none disabled:opacity-50",
              size === "sm"
                ? "min-h-11 shrink-0 px-2.5 py-1.5 text-xs sm:min-h-0"
                : "min-h-11 shrink-0 px-3 py-2 text-sm sm:min-h-0",
              active
                ? "border-accent text-text"
                : "border-transparent text-text-3 hover:text-text-2",
            )}
          >
            {tab.icon ? <span className="inline-flex shrink-0">{tab.icon}</span> : null}
            {tab.label}
            {typeof tab.count === "number" ? (
              <span
                className={cn(
                  "ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                  active ? "bg-accent-soft text-accent" : "bg-surface-2 text-text-3",
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  /** Must match the `idPrefix` handed to Tabs. */
  idPrefix: string;
  value: string;
  active: boolean;
  className?: string;
  children: ReactNode;
}

export function TabPanel({ idPrefix, value, active, className, children }: TabPanelProps) {
  if (!active) return null;
  return (
    <div
      role="tabpanel"
      id={tabPanelId(idPrefix, value)}
      aria-labelledby={tabId(idPrefix, value)}
      tabIndex={0}
      className={cn("outline-none", className)}
    >
      {children}
    </div>
  );
}

export default Tabs;
