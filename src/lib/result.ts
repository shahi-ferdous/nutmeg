import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";

export type ActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: string };

export function ok(): ActionResult<undefined>;
export function ok<T>(data: T): ActionResult<T>;
export function ok<T>(data?: T): ActionResult<T | undefined> {
  return { ok: true, data };
}

export function fail(error: string): ActionResult<never> {
  return { ok: false, error };
}

/**
 * Errors that carry a message which is already safe to show a user.
 *
 * Structural rather than a named import so this module stays free of server
 * dependencies and can be imported from client components.
 */
type UserFacingError = { userMessage?: unknown; code?: unknown };

function userMessageOf(error: unknown): string | null {
  const candidate = error as UserFacingError | null;
  return candidate && typeof candidate.userMessage === "string"
    ? candidate.userMessage
    : null;
}

/**
 * Run a server action body, translating thrown errors into a typed failure
 * result. Next.js control-flow errors (redirect, notFound, forbidden,
 * unauthorized) are re-thrown so they behave normally.
 */
export async function runAction<T>(
  fn: () => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ZodError) {
      return fail(error.issues[0]?.message ?? "Invalid input");
    }
    // Storage errors (and anything else implementing the same shape) expose a
    // curated message; the underlying detail stays in the server log.
    const curated = userMessageOf(error);
    if (curated) {
      console.warn("[action]", (error as Error)?.name, curated);
      return fail(curated);
    }
    console.error("[action]", error);
    return fail("Something went wrong. Please try again.");
  }
}
