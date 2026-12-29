/**
 * The `?next=` value we send people back to after signing in or up.
 *
 * It must be a path inside this app. Anything else (another site, a
 * protocol-relative `//host`, a backslash trick) falls back to `fallback`, so
 * a crafted sign-in link can't bounce someone to a look-alike site.
 */
export function safeNext(value: string | null | undefined, fallback = "/") {
  if (!value || value.length > 2000) return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  if (value.includes("\\") || /[\u0000-\u001f]/.test(value)) return fallback;
  return value;
}
