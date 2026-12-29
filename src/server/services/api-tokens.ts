import "server-only";
import { and, desc, eq } from "drizzle-orm";
import type { MembershipContext, SessionUser } from "@/server/auth-guard";
import { generateToken, hashToken } from "@/server/crypto";
import {
  apiToken,
  user,
  workspace,
  workspaceMember,
  type ApiToken,
} from "@/server/db/schema";
import {
  tenantScope,
  withApiTokenHash,
  withTenant,
  withUser,
} from "@/server/db/tenant";
import { UserError } from "@/server/errors";

export const TOKEN_PREFIX = "nmg_";
const MAX_ACTIVE_TOKENS = 25;

export type ApiTokenView = Omit<ApiToken, "tokenHash">;

function view(row: ApiToken): ApiTokenView {
  const { tokenHash: _hash, ...rest } = row;
  void _hash;
  return rest;
}

function requireAdmin(ctx: MembershipContext) {
  if (ctx.member.role !== "admin") {
    throw new UserError("Only workspace admins can manage API tokens.");
  }
}

/** Creates a token. The plaintext is returned once and cannot be recovered. */
export async function createApiToken(
  ctx: MembershipContext,
  input: {
    name: string;
    scope: "read" | "write";
    expiresInDays?: number | null;
  },
): Promise<{ token: string; record: ApiTokenView }> {
  requireAdmin(ctx);
  const name = input.name.trim();
  if (!name) throw new UserError("Give the token a name.");

  const token = `${TOKEN_PREFIX}${generateToken(32)}`;
  const expiresAt = input.expiresInDays
    ? new Date(Date.now() + input.expiresInDays * 86_400_000)
    : null;

  const record = await withTenant(tenantScope(ctx), async (tx) => {
    const active = await tx
      .select({ id: apiToken.id })
      .from(apiToken)
      .where(
        and(
          eq(apiToken.workspaceId, ctx.workspace.id),
          eq(apiToken.createdBy, ctx.user.id),
        ),
      );
    if (active.length >= MAX_ACTIVE_TOKENS) {
      throw new UserError("Too many tokens. Revoke some you no longer use.");
    }
    const [row] = await tx
      .insert(apiToken)
      .values({
        workspaceId: ctx.workspace.id,
        createdBy: ctx.user.id,
        name: name.slice(0, 80),
        tokenHash: hashToken(token),
        tokenPrefix: token.slice(0, 8),
        scope: input.scope,
        expiresAt,
      })
      .returning();
    return row;
  });
  return { token, record: view(record) };
}

export async function listApiTokens(
  ctx: MembershipContext,
): Promise<(ApiTokenView & { creatorName: string })[]> {
  requireAdmin(ctx);
  const rows = await withTenant(tenantScope(ctx), (tx) =>
    tx
      .select({ token: apiToken, creatorName: user.name })
      .from(apiToken)
      .innerJoin(user, eq(user.id, apiToken.createdBy))
      .where(eq(apiToken.workspaceId, ctx.workspace.id))
      .orderBy(desc(apiToken.createdAt)),
  );
  return rows.map((r) => ({ ...view(r.token), creatorName: r.creatorName }));
}

export async function revokeApiToken(
  ctx: MembershipContext,
  tokenId: string,
): Promise<void> {
  requireAdmin(ctx);
  await withTenant(tenantScope(ctx), (tx) =>
    tx
      .update(apiToken)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(apiToken.id, tokenId),
          eq(apiToken.workspaceId, ctx.workspace.id),
        ),
      ),
  );
}

export type ResolvedToken = {
  ctx: MembershipContext;
  tokenId: string;
  tokenName: string;
  scope: "read" | "write";
};

/**
 * Authenticates a bearer token. Returns null for anything that should not be
 * allowed in: unknown, revoked or expired tokens, a creator who is no longer a
 * member, and suspended workspaces. The reason is deliberately not reported.
 */
export async function resolveApiToken(
  bearer: string,
): Promise<ResolvedToken | null> {
  if (!bearer.startsWith(TOKEN_PREFIX) || bearer.length > 200) return null;
  const hash = hashToken(bearer);

  const [row] = await withApiTokenHash(hash, (tx) =>
    tx.select().from(apiToken).where(eq(apiToken.tokenHash, hash)).limit(1),
  );
  if (!row || row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;

  const found = await withUser(row.createdBy, (tx) =>
    tx
      .select({ workspace, member: workspaceMember, user })
      .from(workspace)
      .innerJoin(workspaceMember, eq(workspaceMember.workspaceId, workspace.id))
      .innerJoin(user, eq(user.id, workspaceMember.userId))
      .where(
        and(
          eq(workspace.id, row.workspaceId),
          eq(workspaceMember.userId, row.createdBy),
        ),
      )
      .limit(1),
  );
  const hit = found[0];
  if (!hit || hit.workspace.status === "suspended") return null;

  const sessionUser: SessionUser = {
    id: hit.user.id,
    name: hit.user.name,
    email: hit.user.email,
    image: hit.user.image ?? null,
  };
  const ctx: MembershipContext = {
    user: sessionUser,
    workspace: hit.workspace,
    member: hit.member,
  };

  // Record use at most once a minute.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await withTenant(tenantScope(ctx), (tx) =>
      tx
        .update(apiToken)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiToken.id, row.id)),
    );
  }

  return { ctx, tokenId: row.id, tokenName: row.name, scope: row.scope };
}
