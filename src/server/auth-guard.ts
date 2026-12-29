import "server-only";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { forbidden } from "next/navigation";
import { cache } from "react";
import { auth } from "@/server/auth";
import { withUser } from "@/server/db/tenant";
import {
  workspace,
  workspaceMember,
  type Workspace,
  type WorkspaceMember,
  type WorkspaceRole,
} from "@/server/db/schema";

const ROLE_RANK: Record<WorkspaceRole, number> = { member: 1, admin: 2 };

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
};

/** The current authenticated user, or null. Deduped per request. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  const u = session.user;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    image: u.image ?? null,
  };
});

/** Redirects to sign-in when unauthenticated. */
export async function requireUser(next?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
  }
  return user;
}

export type MembershipContext = {
  user: SessionUser;
  workspace: Workspace;
  member: WorkspaceMember;
};

/** Look up a user's membership of the workspace named by `slug`. */
async function getMembershipForUser(
  user: SessionUser,
  slug: string,
): Promise<MembershipContext | null> {
  const rows = await withUser(user.id, (tx) =>
    tx
      .select({ workspace, member: workspaceMember })
      .from(workspace)
      .innerJoin(workspaceMember, eq(workspaceMember.workspaceId, workspace.id))
      .where(and(eq(workspace.slug, slug), eq(workspaceMember.userId, user.id)))
      .limit(1),
  );

  const row = rows[0];
  if (!row) return null;
  return { user, workspace: row.workspace, member: row.member };
}

/**
 * Resolve the workspace named by `slug` for the current user.
 *
 * Returns null when there is no session or the user is not a member. Callers
 * on page routes should use `requireMembership`, which turns a missing
 * membership into a 404 so the existence of another tenant's workspace is
 * never revealed.
 */
export async function getMembershipBySlug(
  slug: string,
): Promise<MembershipContext | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return getMembershipForUser(user, slug);
}

/**
 * Like `getMembershipBySlug` but requires a session (redirecting to sign-in
 * otherwise), renders a 404 for non-members, and enforces a minimum role.
 *
 * A suspended workspace short-circuits to `/suspended`: this is the single
 * chokepoint used by every workspace page and every workspace server action, so
 * suspending a workspace locks out reads and writes without needing a check in
 * each action.
 */
export async function requireMembership(
  slug: string,
  minRole: WorkspaceRole = "member",
): Promise<MembershipContext> {
  const user = await getCurrentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(`/w/${slug}`)}`);

  const ctx = await getMembershipForUser(user, slug);
  if (!ctx) notFound();
  if (ctx.workspace.status === "suspended") {
    redirect(`/suspended?w=${encodeURIComponent(slug)}`);
  }
  if (ROLE_RANK[ctx.member.role] < ROLE_RANK[minRole]) forbidden();
  return ctx;
}

export function isAdmin(ctx: MembershipContext): boolean {
  return ctx.member.role === "admin";
}

export function isWorkspaceSuspended(ctx: MembershipContext): boolean {
  return ctx.workspace.status === "suspended";
}
