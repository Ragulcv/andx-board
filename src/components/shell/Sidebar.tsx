"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { ProjectTree, type TreeNode } from "./ProjectTree";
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
  { href: "/projects", label: "Projects", icon: FolderIcon },
  { href: "/my", label: "My work", icon: InboxIcon },
  { href: "/capture", label: "Capture", icon: MicIcon },
  { href: "/qa", label: "QA", icon: CheckIcon },
  { href: "/context", label: "Context", icon: FileIcon },
];

export function Sidebar({ tree, viewer, orgName, unreadCount }: Props) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const content = (
    <div className="flex h-full flex-col gap-4 p-3">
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
                  className={cn(
                    "flex items-center gap-2.5 rounded px-2 py-1.5 text-sm",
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
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        className="fixed left-3 top-3 z-30 rounded border border-border bg-surface p-2 lg:hidden"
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
          <div className="absolute inset-y-0 left-0 w-64 border-r border-border bg-surface">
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

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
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
