const CONTROL_OR_BACKSLASH = /[\\\u0000-\u001f\u007f]/;

/**
 * Accept a callback only when it is an ordinary path on this origin.
 * Backslashes are rejected explicitly because browsers normalize `/\\host`
 * into a scheme-relative external URL during navigation.
 */
export function safeRedirectPath(raw: string | null | undefined): string {
  if (!raw || CONTROL_OR_BACKSLASH.test(raw)) return "/";

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return "/";
  }
  if (CONTROL_OR_BACKSLASH.test(decoded) || !decoded.startsWith("/") || decoded.startsWith("//")) {
    return "/";
  }

  const base = new URL("https://andx.invalid");
  const parsed = new URL(raw, base);
  if (parsed.origin !== base.origin || !parsed.pathname.startsWith("/")) return "/";
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
