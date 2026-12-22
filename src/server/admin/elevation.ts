import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "@/server/env";

/**
 * Admin elevation.
 *
 * Reaching `/admin` requires a fresh password confirmation, which mints a
 * short-lived cookie bound to that user. A stolen long-lived session cookie is
 * therefore not enough to reach the panel.
 *
 * The value is `userId.expiresAt.signature`, HMAC-SHA256 over the first two
 * parts with the auth secret. Comparison is constant-time.
 */

const COOKIE_NAME = "nutmeg_admin_elevation";
const TTL_MS = 30 * 60 * 1000;

function sign(payload: string): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(payload)
    .digest("base64url");
}

export async function issueElevation(userId: string): Promise<void> {
  const expiresAt = Date.now() + TTL_MS;
  const payload = `${userId}.${expiresAt}`;

  const store = await cookies();
  store.set(COOKIE_NAME, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(TTL_MS / 1000),
  });
}

export async function isElevated(userId: string): Promise<boolean> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return false;

  const parts = raw.split(".");
  if (parts.length !== 3) return false;

  const [cookieUserId, expiresAt, signature] = parts;
  if (cookieUserId !== userId) return false;

  const expires = Number(expiresAt);
  if (!Number.isFinite(expires) || expires <= Date.now()) return false;

  const expected = sign(`${cookieUserId}.${expiresAt}`);
  const provided = Buffer.from(signature);
  const wanted = Buffer.from(expected);

  return provided.length === wanted.length && timingSafeEqual(provided, wanted);
}

export async function clearElevation(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export const ELEVATION_TTL_MINUTES = TTL_MS / 60_000;
