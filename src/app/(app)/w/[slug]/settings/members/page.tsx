import { MembersSettings } from "@/components/settings/members-settings";
import { requireMembership } from "@/server/auth-guard";
import { listInvitations } from "@/server/services/invites";
import { listMembers } from "@/server/services/members";
import { MAX_MEMBERS_PER_WORKSPACE } from "@/server/storage/limits";

export default async function MembersSettingsPage(
  props: PageProps<"/w/[slug]/settings/members">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug, "admin");

  const [members, invitations] = await Promise.all([
    listMembers(ctx),
    listInvitations(ctx),
  ]);

  return (
    <MembersSettings
      slug={slug}
      ownerId={ctx.workspace.ownerId}
      currentUserId={ctx.user.id}
      maxMembers={MAX_MEMBERS_PER_WORKSPACE}
      members={members.map((member) => ({
        userId: member.userId,
        name: member.name,
        email: member.email,
        image: member.image,
        role: member.role,
        joinedAt: member.joinedAt.toISOString(),
      }))}
      invitations={invitations.map((invitation) => ({
        id: invitation.id,
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
        maxUses: invitation.maxUses,
        uses: invitation.uses,
        revokedAt: invitation.revokedAt?.toISOString() ?? null,
        createdAt: invitation.createdAt.toISOString(),
      }))}
    />
  );
}
