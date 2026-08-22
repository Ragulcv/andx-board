import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type AvatarSize = "xs" | "sm" | "md";

const SIZE: Record<AvatarSize, string> = {
  xs: "h-5 w-5 text-[9px]",
  sm: "h-7 w-7 text-[11px]",
  md: "h-9 w-9 text-xs",
};

/**
 * Palette is token pairs only — no hex anywhere. Hue here is decorative identity,
 * not status, so the set stays small and low-saturation-soft backgrounds.
 */
const TONES = [
  "bg-accent-soft text-accent",
  "bg-info-soft text-info",
  "bg-success-soft text-success",
  "bg-warning-soft text-warning",
  "bg-danger-soft text-danger",
  "bg-surface-3 text-text-2",
] as const;

/** FNV-1a, so the same person keeps the same colour across sessions and machines. */
function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function avatarTone(seed: string): string {
  return TONES[hashString(seed.trim().toLowerCase()) % TONES.length];
}

export function initialsFrom(name?: string | null, email?: string | null): string {
  const source = (name ?? "").trim();
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  const local = (email ?? "").split("@")[0] ?? "";
  const words = local.split(/[._-]+/).filter(Boolean);
  if (words.length >= 2) return `${words[0][0]}${words[1][0]}`.toUpperCase();
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return "?";
}

export interface AvatarProps {
  name?: string | null;
  email?: string | null;
  src?: string | null;
  size?: AvatarSize;
  className?: string;
  /** Renders a ring in the surface colour — used by AvatarStack to separate overlaps. */
  ring?: boolean;
  title?: string;
}

export function Avatar({
  name,
  email,
  src,
  size = "sm",
  className,
  ring = false,
  title,
}: AvatarProps) {
  const seed = (email ?? name ?? "").trim() || "unknown";
  const initials = initialsFrom(name, email);
  const label = title ?? name ?? email ?? "Unknown user";

  return (
    <span
      title={label}
      role="img"
      aria-label={label}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold uppercase",
        SIZE[size],
        !src && avatarTone(seed),
        ring && "ring-2 ring-surface",
        className,
      )}
    >
      {src ? (
        // Plain img: avatars come from arbitrary external hosts, which next/image would need configuring for.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}

export interface AvatarStackPerson {
  id?: string;
  name?: string | null;
  email?: string | null;
  src?: string | null;
}

export interface AvatarStackProps {
  people: readonly AvatarStackPerson[];
  size?: AvatarSize;
  max?: number;
  className?: string;
  /** Shown when `people` is empty. */
  empty?: ReactNode;
}

export function AvatarStack({
  people,
  size = "sm",
  max = 3,
  className,
  empty = null,
}: AvatarStackProps) {
  if (people.length === 0) return <>{empty}</>;

  const shown = people.slice(0, max);
  const overflow = people.length - shown.length;

  return (
    <span className={cn("inline-flex items-center -space-x-1.5", className)}>
      {shown.map((p, i) => (
        <Avatar
          key={p.id ?? p.email ?? p.name ?? i}
          name={p.name}
          email={p.email}
          src={p.src}
          size={size}
          ring
        />
      ))}
      {overflow > 0 ? (
        <span
          title={`${overflow} more`}
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-full bg-surface-2 font-semibold text-text-2 ring-2 ring-surface",
            SIZE[size],
          )}
        >
          +{overflow}
        </span>
      ) : null}
    </span>
  );
}

export default Avatar;
