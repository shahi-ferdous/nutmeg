import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "./env";

/** A high-entropy, URL-safe token for invites. */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Tokens are stored hashed so a database leak does not expose live invites. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/* ── secrets at rest ──────────────────────────────────────────────────────── */

/**
 * AES-256-GCM key derived from BETTER_AUTH_SECRET with HKDF, so no extra
 * secret has to be provisioned. Consequence: rotating BETTER_AUTH_SECRET makes
 * stored secrets undecryptable, and they must be entered again.
 */
function secretKey(): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      env.BETTER_AUTH_SECRET,
      "nutmeg-secrets-v1",
      "settings-encryption",
      32,
    ),
  );
}

/** Encrypt a short secret for storage. Format: `v1.<iv>.<tag>.<ciphertext>`. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    body.toString("base64url"),
  ].join(".");
}

/** Inverse of `encryptSecret`. Throws if the value was tampered with or the key changed. */
export function decryptSecret(stored: string): string {
  const [version, iv, tag, body] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !body) {
    throw new Error("Unrecognised secret format");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    secretKey(),
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(body, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/* ── signed, expiring tokens (local-disk file URLs) ───────────────────────── */

function tokenKey(): Buffer {
  return Buffer.from(
    hkdfSync(
      "sha256",
      env.BETTER_AUTH_SECRET,
      "nutmeg-secrets-v1",
      "file-url-signing",
      32,
    ),
  );
}

/** `<payload>.<hmac>`; the payload is JSON and carries its own expiry (`exp`, ms). */
export function signToken(
  payload: Record<string, unknown> & { exp: number },
): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", tokenKey()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verifyToken<T extends { exp: number }>(
  token: string,
): T | null {
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const expected = createHmac("sha256", tokenKey())
    .update(body)
    .digest("base64url");
  if (!safeEqual(mac, expected)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as T;
    return typeof payload.exp === "number" && payload.exp > Date.now()
      ? payload
      : null;
  } catch {
    return null;
  }
}
