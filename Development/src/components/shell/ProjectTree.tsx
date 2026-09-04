"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { LinkPendingDot } from "./LinkPendingDot";

export type TreeNode = {
  id: string;
  name: string;
  key: string;
  color: string;
  depth: number;
  open: number;
  overdue: number;
  rollup: { total: number; open: number; overdue: number };
  children: TreeNode[];
};

/**
 * The sidebar project tree. What a person sees here IS their permission set —
 * the server only sends projects they may open, so there is no client filtering.
 */
export function ProjectTree({ nodes }: { nodes: TreeNode[] }) {
  return (
    <ul className="space-y-0.5">
      {nodes.map((node) => (
        <TreeItem key={node.id} node={node} />
      ))}
    </ul>
  );
}

function TreeItem({ node }: { node: TreeNode }) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(true);

  const hasChildren = node.children.length > 0;
  const active = pathname === `/p/${node.id}`;
  // A parent shows its subtree's numbers while collapsed, its own when open.
  const counts = hasChildren && !expanded ? node.rollup : node;

  return (
    <li>
      <div
        className={cn(
          "group flex items-center gap-1 rounded pr-1",
          active ? "bg-accent-soft" : "hover:bg-surface-2",
        )}
        style={{ paddingLeft: `${node.depth * 12}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
            aria-expanded={expanded}
            className="inline-flex size-11 shrink-0 items-center justify-center text-text-3 hover:text-text-2 lg:size-5"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={cn("transition-transform", expanded && "rotate-90")}
              aria-hidden="true"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        ) : (
          <span className="w-11 shrink-0 lg:w-[20px]" aria-hidden="true" />
        )}

        <Link
          href={`/p/${node.id}`}
          aria-current={active ? "page" : undefined}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-1.5 text-sm lg:min-h-0"
        >
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: node.color }}
            aria-hidden="true"
          />
          <span
            className={cn(
              "truncate",
              active ? "font-medium text-text" : "text-text-2 group-hover:text-text",
            )}
          >
            {node.name}
          </span>
          <LinkPendingDot />
        </Link>

        {counts.overdue > 0 ? (
          <span
            className="shrink-0 rounded bg-danger-soft px-1.5 py-0.5 text-[11px] font-medium text-danger tabular-nums"
            title={`${counts.overdue} overdue`}
          >
            {counts.overdue}
          </span>
        ) : counts.open > 0 ? (
          <span className="shrink-0 text-[11px] text-text-3 tabular-nums">
            {counts.open}
          </span>
        ) : null}
      </div>

      {hasChildren && expanded ? (
        <ul className="space-y-0.5">
          {node.children.map((child) => (
            <TreeItem key={child.id} node={child} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
