"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import { cn } from "@/lib/cn";
import { Button, EmptyState, useToast } from "@/components/ui";
import { markAllRead, markRead } from "@/lib/actions/notifications";

export type NotificationItem = {
  id: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  read: boolean;
  /** ISO string: Date objects do not survive the server-to-client boundary cleanly. */
  createdAt: string;
};

export function NotificationList({
  notifications,
}: {
  notifications: NotificationItem[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  // Optimistic read state, so a row stops looking unread the moment it is clicked.
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [allRead, setAllRead] = useState(false);

  const isRead = (item: NotificationItem) =>
    allRead || item.read || readIds.has(item.id);

  const remaining = allRead ? 0 : notifications.filter((n) => !isRead(n)).length;

  function onMarkAll() {
    startTransition(async () => {
      const result = await markAllRead();
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      setAllRead(true);
      router.refresh();
    });
  }

  function onOpen(item: NotificationItem) {
    if (isRead(item)) return;
    setReadIds((prev) => new Set(prev).add(item.id));
    startTransition(async () => {
      const result = await markRead({ id: item.id });
      if (!result.ok) toast(result.error, { variant: "error" });
      router.refresh();
    });
  }

  return (
    <section aria-labelledby="notifications">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="notifications" className="text-sm font-medium text-text-2">
          Notifications
          {remaining > 0 ? (
            <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] text-accent tabular-nums">
              {remaining}
            </span>
          ) : null}
        </h2>
        {remaining > 0 ? (
          <Button size="sm" variant="ghost" onClick={onMarkAll} loading={pending}>
            Mark all read
          </Button>
        ) : null}
      </div>

      {notifications.length === 0 ? (
        <EmptyState
          size="sm"
          title="All quiet"
          description="Assignments, nudges and digests land here."
        />
      ) : (
        <ul className="space-y-1.5">
          {notifications.map((item) => {
            const read = isRead(item);
            const content = (
              <span className="flex items-start gap-2">
                <span
                  className={cn(
                    "mt-1.5 size-1.5 shrink-0 rounded-full",
                    read ? "bg-transparent" : "bg-accent",
                  )}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block text-sm",
                      read ? "text-text-2" : "font-medium text-text",
                    )}
                  >
                    {item.title}
                  </span>
                  {item.body ? (
                    <span className="mt-0.5 block text-xs text-text-2">{item.body}</span>
                  ) : null}
                  <span className="mt-1 block text-[11px] text-text-3">
                    {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                    {read ? "" : " · unread"}
                  </span>
                </span>
              </span>
            );

            const className = cn(
              "block w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
              read
                ? "border-border bg-surface hover:bg-surface-2"
                : "border-accent/40 bg-accent-soft hover:brightness-95",
            );

            return (
              <li key={item.id}>
                {item.linkUrl ? (
                  <Link
                    href={item.linkUrl}
                    className={className}
                    onClick={() => onOpen(item)}
                  >
                    {content}
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={className}
                    onClick={() => onOpen(item)}
                    aria-label={read ? item.title : `Mark read: ${item.title}`}
                  >
                    {content}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
