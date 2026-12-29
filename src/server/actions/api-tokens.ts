"use server";

import { z } from "zod";
import { fail, ok, runAction, type ActionResult } from "@/lib/result";
import { requireMembership } from "@/server/auth-guard";
import { rateLimit } from "@/server/rate-limit";
import { createApiToken, revokeApiToken } from "@/server/services/api-tokens";

const createSchema = z.object({
  slug: z.string(),
  name: z.string().trim().min(1, "Give the token a name").max(80),
  scope: z.enum(["read", "write"]),
  expiresInDays: z.number().int().min(1).max(730).nullable(),
});

/** The plaintext token is in the result exactly once. */
export async function createApiTokenAction(
  input: z.infer<typeof createSchema>,
): Promise<ActionResult<{ token: string }>> {
  return runAction(async () => {
    const parsed = createSchema.parse(input);
    const ctx = await requireMembership(parsed.slug, "admin");
    if (!rateLimit(`api-token:${ctx.user.id}`, 10, 60_000)) {
      return fail("Too many attempts. Please wait a minute.");
    }
    const { token } = await createApiToken(ctx, parsed);
    return ok({ token });
  });
}

export async function revokeApiTokenAction(input: {
  slug: string;
  tokenId: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const ctx = await requireMembership(input.slug, "admin");
    await revokeApiToken(ctx, z.uuid().parse(input.tokenId));
    return ok();
  });
}
