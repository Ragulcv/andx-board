/**
 * Board glyph set. Inline SVG rather than an icon package: the board renders
 * hundreds of these at once, and a shared 24-box / 1.5 stroke keeps them
 * optically consistent with the UI kit's own icons.
 */
import { cn } from "@/lib/cn";
import type { Priority, TicketType } from "./types";

interface IconProps {
  size?: number;
  className?: string;
}

function svgProps(size: number) {
  return {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
}

/** Task: a checkable square. */
export function TaskIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="m8.5 12.2 2.4 2.4 4.6-5" />
    </svg>
  );
}

/** Bug: a beetle, unmistakable next to the square at small sizes. */
export function BugIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="M8 8a4 4 0 0 1 8 0" />
      <rect x="7" y="8" width="10" height="12" rx="5" />
      <path d="M7 12H3.5M17 12H20.5M7.5 16.5 4.5 18M16.5 16.5l3 1.5M7.5 9.5 5 7.5M16.5 9.5 19 7.5" />
    </svg>
  );
}

/** Chore: a maintenance wrench. */
export function ChoreIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="M15.6 4.4a4.5 4.5 0 0 0-5.9 5.6L4 15.7 8.3 20l5.7-5.7a4.5 4.5 0 0 0 5.6-5.9l-2.7 2.7-2.3-.6-.6-2.3z" />
    </svg>
  );
}

const TYPE_ICON: Record<TicketType, (p: IconProps) => React.JSX.Element> = {
  TASK: TaskIcon,
  BUG: BugIcon,
  CHORE: ChoreIcon,
};

/** Type hue is the one place a card is allowed colour beyond severity. */
const TYPE_TONE: Record<TicketType, string> = {
  TASK: "text-info",
  BUG: "text-danger",
  CHORE: "text-text-3",
};

export function TicketTypeIcon({
  type,
  size = 14,
  className,
}: IconProps & { type: TicketType }) {
  const Glyph = TYPE_ICON[type];
  return <Glyph size={size} className={cn(TYPE_TONE[type], className)} />;
}

/**
 * Priority reads as direction, not just colour, so it survives greyscale and
 * colour-blindness: double chevron up for urgent, single up for high, a bar for
 * medium, chevron down for low.
 */
const PRIORITY_TONE: Record<Priority, string> = {
  URGENT: "text-danger",
  HIGH: "text-warning",
  MEDIUM: "text-text-3",
  LOW: "text-text-3",
};

export function PriorityIcon({
  priority,
  size = 14,
  className,
}: IconProps & { priority: Priority }) {
  const tone = PRIORITY_TONE[priority];
  return (
    <svg {...svgProps(size)} className={cn(tone, className)}>
      {priority === "URGENT" ? (
        <path d="m7 13 5-5 5 5M7 18l5-5 5 5" />
      ) : priority === "HIGH" ? (
        <path d="m7 15 5-5 5 5" />
      ) : priority === "MEDIUM" ? (
        <path d="M7 12h10" />
      ) : (
        <path d="m7 10 5 5 5-5" />
      )}
    </svg>
  );
}

export function CommentIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="M20 12.5a7.5 7.5 0 0 1-10.9 6.7L4.5 20.5l1.3-4.4A7.5 7.5 0 1 1 20 12.5Z" />
    </svg>
  );
}

export function PullRequestIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <circle cx="7" cy="6" r="2.2" />
      <circle cx="7" cy="18" r="2.2" />
      <circle cx="17" cy="18" r="2.2" />
      <path d="M7 8.2v7.6M17 15.8V10a2.5 2.5 0 0 0-2.5-2.5H11" />
      <path d="m13 5.5-2 2 2 2" />
    </svg>
  );
}

export function SubtaskIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="M6 4v9.5A2.5 2.5 0 0 0 8.5 16H18" />
      <path d="m15 13 3 3-3 3" />
    </svg>
  );
}

export function CalendarIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <rect x="3.5" y="5.5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M8 3.5v4M16 3.5v4" />
    </svg>
  );
}

export function SearchIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

export function PlusIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  );
}

export function TrashIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="M4.5 7h15M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7" />
      <path d="M6.5 7l.8 11.1A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.9L17.5 7" />
    </svg>
  );
}

export function CloseIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

export function SortIcon({ size = 12, className, dir }: IconProps & { dir: "asc" | "desc" }) {
  return (
    <svg {...svgProps(size)} className={className}>
      {dir === "asc" ? <path d="m7 14 5-5 5 5" /> : <path d="m7 10 5 5 5-5" />}
    </svg>
  );
}

export function LockIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...svgProps(size)} className={className}>
      <rect x="4.5" y="10.5" width="15" height="9.5" rx="2.5" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </svg>
  );
}
