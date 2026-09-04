"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ProjectTree, type TreeNode } from "./ProjectTree";
import { LinkPendingDot } from "./LinkPendingDot";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

type Props = {
  tree: TreeNode[];
  viewer: { name: string | null; email: string; orgRole: string };
  orgName: string;
  unreadCount: number;
};

const NAV = [
  { href: "/", label: "Overview", icon: GridIcon },
  { href: "/pulse", label: "Delivery pulse", icon: PulseIcon },
  { href: "/projects", label: "Projects", icon: FolderIcon },
  { href: "/organization", label: "Organisation", icon: OrganizationIcon },
  { href: "/my", label: "My work", icon: InboxIcon },
  { href: "/capture", label: "Capture", icon: CaptureIcon },
  { href: "/qa", label: "QA", icon: CheckIcon },
  { href: "/context", label: "Context", icon: FileIcon },
];

export function Sidebar({ tree, viewer, orgName, unreadCount }: Props) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;

    const body = document.body;
    const main = document.querySelector("main");
    const trigger = triggerRef.current;
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    main?.setAttribute("inert", "");
    closeRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      body.style.overflow = previousOverflow;
      main?.removeAttribute("inert");
      trigger?.focus();
    };
  }, [mobileOpen]);

  const content = (
    <div className="flex h-full flex-col gap-4 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="flex items-center justify-between px-1">
        <Link href="/" className="flex items-center gap-2 min-w-0">
          <span className="grid size-6 shrink-0 place-items-center rounded bg-accent text-[11px] font-bold text-accent-fg">
            A
          </span>
          <span className="truncate text-sm font-semibold">{orgName}</span>
        </Link>
        <ThemeToggle />
      </div>

      <nav aria-label="Main">
        <ul className="space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2.5 rounded px-2 py-1.5 text-sm lg:min-h-0",
                    active
                      ? "bg-accent-soft font-medium text-text"
                      : "text-text-2 hover:bg-surface-2 hover:text-text",
                  )}
                >
                  <Icon />
                  <span className="flex-1">{label}</span>
                  {href === "/my" && unreadCount > 0 ? (
                    <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-fg tabular-nums">
                      {unreadCount}
                    </span>
                  ) : null}
                  <LinkPendingDot />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-text-3">
          Projects
        </p>
        {tree.length > 0 ? (
          <ProjectTree nodes={tree} />
        ) : (
          <p className="px-2 text-xs text-text-3">
            No projects yet.
          </p>
        )}
      </div>

      <UserMenu viewer={viewer} />
    </div>
  );

  return (
    <>
      {/* Mobile trigger. The sidebar is a drawer below lg. */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        className="fixed left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-30 inline-flex size-11 items-center justify-center rounded-lg border border-border bg-surface text-text shadow-sm lg:hidden"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>

      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="absolute inset-y-0 left-0 w-[min(20rem,calc(100vw-1rem))] border-r border-border bg-surface shadow-lg"
          >
            <button
              ref={closeRef}
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute right-2 top-[max(0.5rem,env(safe-area-inset-top))] z-10 inline-flex size-11 items-center justify-center rounded-md text-text-3 transition-colors hover:bg-surface-2 hover:text-text"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
            {content}
          </div>
        </div>
      ) : null}

      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface lg:block">
        <div className="sticky top-0 h-dvh">{content}</div>
      </aside>
    </>
  );
}

function GridIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

function PulseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12h4l2.3-6 4.2 12 2.2-6H21" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18Z" />
    </svg>
  );
}

function InboxIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 13h4l2 3h4l2-3h4" />
      <path d="M5 6h14l2 7v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5Z" />
    </svg>
  );
}

function OrganizationIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="5" rx="1" />
      <rect x="3" y="16" width="6" height="5" rx="1" />
      <rect x="15" y="16" width="6" height="5" rx="1" />
      <path d="M12 8v4M6 16v-2h12v2" />
    </svg>
  );
}

function CaptureIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
      <rect x="3" y="3" width="18" height="18" rx="3" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3v5h5" />
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 11l2.5 2.5L16 9" />
      <rect x="3" y="4" width="18" height="16" rx="2" />
    </svg>
  );
}
