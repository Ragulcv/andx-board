/** Canonical public origin used in emails and redirects. */
export function appUrl(path = "/"): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL ?? process.env.AUTH_URL;
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("NEXT_PUBLIC_APP_URL is required in production");
    }
    return new URL(path, "http://localhost:3000").toString();
  }

  const url = new URL(raw);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:" && !local) {
    throw new Error("NEXT_PUBLIC_APP_URL must use HTTPS in production");
  }
  return new URL(path, url.origin).toString();
}
