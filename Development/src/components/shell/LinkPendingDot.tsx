"use client";

import { useLinkStatus } from "next/link";
import { cn } from "@/lib/cn";

/** Reserved-size navigation feedback: no layout shift, and no flash for fast links. */
export function LinkPendingDot() {
  const { pending } = useLinkStatus();

  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-1.5 shrink-0 rounded-full opacity-0",
        pending && "nav-pending-dot bg-accent",
      )}
    />
  );
}
