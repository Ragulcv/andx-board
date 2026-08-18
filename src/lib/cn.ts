type ClassValue = string | number | false | null | undefined;

/** Joins truthy class fragments. Deliberately dependency-free — no clsx, no tailwind-merge. */
export function cn(...classes: ClassValue[]): string {
  let out = "";
  for (const c of classes) {
    if (!c && c !== 0) continue;
    const s = String(c).trim();
    if (!s) continue;
    out = out ? `${out} ${s}` : s;
  }
  return out;
}

export default cn;
