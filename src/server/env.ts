import "server-only";
import { z } from "zod";
import {
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_IMAGE_BYTES,
  DEFAULT_PRESIGN_GET_TTL_SECONDS,
} from "./storage/limits";

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_ADMIN_URL: optionalString,
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().default("http://localhost:3000"),
  NEXT_PUBLIC_APP_URL: z.string().default("http://localhost:3000"),

  // ── Object storage (Cloudflare R2, S3-compatible) ───────────────────────
  R2_ACCOUNT_ID: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalString,
  R2_BUCKET: optionalString,
  /** Overrides the derived `https://{account}.r2.cloudflarestorage.com`. */
  R2_ENDPOINT: optionalString,
  /**
   * Public bucket/CDN base URL. Deliberately NOT used for task attachments,
   * which are private and served via short-lived presigned GETs. Reserved for
   * genuinely public assets.
   */
  R2_PUBLIC_URL: optionalString,
  /** Region for non-R2 S3 providers (R2 uses "auto"). */
  S3_REGION: z.string().default("auto"),
  /** Set to "true" for MinIO and other path-style S3 servers. */
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /**
   * Keep files on this server's disk instead of an S3 bucket. The folder is
   * fixed by the deployment (never typed into the web UI), so an admin cannot
   * point the app at an arbitrary path.
   */
  STORAGE_DRIVER: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(["local", "s3"]).optional(),
  ),
  /** Where local files live, as seen by the app (inside the container). */
  LOCAL_STORAGE_DIR: z.string().default("./data/uploads"),
  /** The same folder as seen from the host's terminal. Display only. */
  LOCAL_STORAGE_HOST_PATH: optionalString,
  /** Shared with the backup service (Docker installs). */
  BACKUP_DIR: z.string().default("/backups"),
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_MAX_IMAGE_BYTES),
  /** Largest document (PDF, Office, CSV…) that can be attached. */
  MAX_FILE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_MAX_FILE_BYTES),
  STORAGE_PRESIGN_GET_TTL: z.coerce
    .number()
    .int()
    .positive()
    .max(604800)
    .default(DEFAULT_PRESIGN_GET_TTL_SECONDS),

  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optionalString,
  SMTP_PASSWORD: optionalString,
  EMAIL_FROM: z.string().default("Nutmeg <no-reply@nutmeg.local>"),

  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GITHUB_CLIENT_ID: optionalString,
  GITHUB_CLIENT_SECRET: optionalString,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `  • ${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid environment variables:\n${issues}`);
}

export const env = parsed.data;

/** The S3 endpoint, derived from the account id unless explicitly overridden. */
export function r2Endpoint(): string {
  return (
    env.R2_ENDPOINT ?? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
  );
}

/** True when SMTP is configured; otherwise emails are logged to the console. */
export const isEmailConfigured = Boolean(env.SMTP_HOST);
