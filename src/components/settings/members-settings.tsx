"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckIcon, CopyIcon, UserMinusIcon } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { formatDateTime, initialsOf } from "@/lib/format";
import {
  createInviteAction,
  revokeInviteAction,
} from "@/server/actions/invites";
import {
  addMemberWithPasswordAction,
  removeMemberAction,
  updateMemberRoleAction,
} from "@/server/actions/members";
import type { WorkspaceRole } from "@/server/db/schema";

export type MemberView = {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: WorkspaceRole;
  joinedAt: string;
};

export type InvitationView = {
  id: string;
  role: WorkspaceRole;
  expiresAt: string;
  maxUses: number;
  uses: number;
  revokedAt: string | null;
  createdAt: string;
};

export function MembersSettings({
  slug,
  members,
  invitations,
  ownerId,
  currentUserId,
  maxMembers,
}: {
  slug: string;
  members: MemberView[];
  invitations: InvitationView[];
  ownerId: string;
  currentUserId: string;
  maxMembers: number;
}) {
  const router = useRouter();
  const [role, setRole] = useState<WorkspaceRole>("member");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [maxUses, setMaxUses] = useState("1");
  const [pending, setPending] = useState(false);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<WorkspaceRole>("member");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{
    name: string;
    email: string;
    password: string;
    signInUrl: string;
  } | null>(null);

  const atMemberLimit = maxMembers > 0 && members.length >= maxMembers;

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);

    const result = await createInviteAction({
      slug,
      role,
      expiresInDays: Number(expiresInDays),
      maxUses: Number(maxUses),
    });

    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setInviteUrl(result.data.url);
    setCopied(false);
    router.refresh();
  }

  async function handleAddMember(event: React.FormEvent) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    const result = await addMemberWithPasswordAction({
      slug,
      name: newName,
      email: newEmail,
      role: newRole,
    });
    setCreating(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setCreated({ name: newName.trim(), ...result.data });
    setNewName("");
    setNewEmail("");
    router.refresh();
  }

  async function copyCredentials() {
    if (!created) return;
    await navigator.clipboard.writeText(
      `Hi ${created.name}, you've been added to our Nutmeg workspace.\nSign in: ${created.signInUrl}\nEmail: ${created.email}\nPassword: ${created.password}\nPlease change your password after signing in (Profile, in the menu at the bottom left).`,
    );
    toast.success("Sign-in details copied");
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    toast.success("Invite link copied");
  }

  async function changeRole(userId: string, nextRole: WorkspaceRole) {
    const result = await updateMemberRoleAction({
      slug,
      userId,
      role: nextRole,
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Role updated");
    router.refresh();
  }

  async function removeMember(userId: string) {
    const result = await removeMemberAction({ slug, userId });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Member removed");
    router.refresh();
  }

  async function revoke(invitationId: string) {
    const result = await revokeInviteAction({ slug, invitationId });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <div>
          <h2 className="font-medium">Invite people</h2>
          <p className="text-sm text-muted-foreground">
            Generate a link and share it. The person creates their own account
            (or signs in) and joins this workspace. Links are hashed at rest and
            can be revoked at any time.
          </p>
        </div>

        <form
          onSubmit={handleInvite}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-role">Role</Label>
            <Select
              value={role}
              onValueChange={(value) => setRole(value as WorkspaceRole)}
            >
              <SelectTrigger id="invite-role" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-expiry">Expires in (days)</Label>
            <Input
              id="invite-expiry"
              type="number"
              min={1}
              max={365}
              value={expiresInDays}
              onChange={(event) => setExpiresInDays(event.target.value)}
              className="w-28"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="invite-uses">Max uses</Label>
            <Input
              id="invite-uses"
              type="number"
              min={1}
              max={1000}
              value={maxUses}
              onChange={(event) => setMaxUses(event.target.value)}
              className="w-24"
            />
          </div>

          <Button type="submit" disabled={pending || atMemberLimit}>
            {pending ? "Generating…" : "Create invite link"}
          </Button>
        </form>

        {atMemberLimit ? (
          <p className="text-sm text-amber-600 dark:text-amber-500">
            This workspace is at its {maxMembers}-member limit. Remove a member
            to invite someone new.
          </p>
        ) : null}

        {inviteUrl ? (
          <div className="flex items-center gap-2 rounded-lg bg-muted p-2">
            <Input
              readOnly
              value={inviteUrl}
              className="border-0 bg-transparent"
            />
            <Button variant="outline" size="sm" onClick={copyInvite}>
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <div>
          <h2 className="font-medium">Add someone with a password</h2>
          <p className="text-sm text-muted-foreground">
            Enter their name and email. Nutmeg creates their account with a
            generated password that you share with them yourself. They can
            change it under Profile after signing in.
          </p>
        </div>

        <form
          onSubmit={handleAddMember}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-name">Name</Label>
            <Input
              id="add-name"
              required
              maxLength={80}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              className="w-44"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-email">Email</Label>
            <Input
              id="add-email"
              type="email"
              required
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              className="w-60"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-role">Role</Label>
            <Select
              value={newRole}
              onValueChange={(value) => setNewRole(value as WorkspaceRole)}
            >
              <SelectTrigger id="add-role" className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={creating || atMemberLimit}>
            {creating ? "Creating…" : "Create account"}
          </Button>
        </form>

        {created ? (
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
            <p className="font-medium">
              Account created for {created.name}. Share these details now:
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">Sign in</dt>
              <dd className="break-all">{created.signInUrl}</dd>
              <dt className="text-muted-foreground">Email</dt>
              <dd className="break-all">{created.email}</dd>
              <dt className="text-muted-foreground">Password</dt>
              <dd className="font-mono">{created.password}</dd>
            </dl>
            <p className="text-xs text-amber-600 dark:text-amber-500">
              The password is shown only once and can&apos;t be looked up later.
              If it&apos;s lost, they can use &ldquo;Forgot password&rdquo; if
              email is set up.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={copyCredentials}>
                <CopyIcon /> Copy details
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCreated(null)}
              >
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">
          Members ({members.length}
          {maxMembers > 0 ? ` of ${maxMembers}` : ""})
        </h2>
        <ul className="flex flex-col overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          {members.map((member) => {
            const isOwner = member.userId === ownerId;
            const isSelf = member.userId === currentUserId;
            return (
              <li
                key={member.userId}
                className="flex flex-wrap items-center gap-3 border-b border-border/50 px-3 py-2.5 last:border-b-0"
              >
                <Avatar className="size-8">
                  {member.image ? (
                    <AvatarImage src={member.image} alt="" />
                  ) : null}
                  <AvatarFallback className="text-xs">
                    {initialsOf(member.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {member.name}
                    {isSelf ? (
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        (you)
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {member.email}
                  </p>
                </div>

                {isOwner ? (
                  <Badge variant="secondary">Owner</Badge>
                ) : (
                  <Select
                    value={member.role}
                    onValueChange={(value) =>
                      void changeRole(member.userId, value as WorkspaceRole)
                    }
                  >
                    <SelectTrigger size="sm" className="w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Member</SelectItem>
                      <SelectItem value="admin">Admin</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${member.name}`}
                      disabled={isOwner || isSelf}
                    >
                      <UserMinusIcon />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove {member.name}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        {member.name} ({member.email}) will lose access to this
                        workspace straight away. Tasks assigned to them become
                        unassigned. Their account itself isn&apos;t deleted, and
                        you can invite them again later.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => void removeMember(member.userId)}
                      >
                        Remove member
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </li>
            );
          })}
        </ul>
      </section>

      {invitations.length > 0 ? (
        <>
          <Separator />
          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Invitation links</h2>
            <ul className="flex flex-col overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
              {invitations.map((invitation) => {
                const expired = new Date(invitation.expiresAt) < new Date();
                const exhausted = invitation.uses >= invitation.maxUses;
                const inactive =
                  expired || exhausted || invitation.revokedAt !== null;
                return (
                  <li
                    key={invitation.id}
                    className="flex flex-wrap items-center gap-3 border-b border-border/50 px-3 py-2.5 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium capitalize">
                        {invitation.role} invite
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Expires {formatDateTime(invitation.expiresAt)} ·{" "}
                        {invitation.uses}/{invitation.maxUses} used
                      </p>
                    </div>
                    <Badge variant={inactive ? "outline" : "secondary"}>
                      {invitation.revokedAt
                        ? "Revoked"
                        : exhausted
                          ? "Used up"
                          : expired
                            ? "Expired"
                            : "Active"}
                    </Badge>
                    <ConfirmAction
                      title="Revoke this invite link?"
                      description="Anyone who has the link won't be able to use it to join. People who already joined stay members."
                      confirmLabel="Revoke link"
                      onConfirm={() => void revoke(invitation.id)}
                    >
                      <Button variant="outline" size="sm" disabled={inactive}>
                        Revoke
                      </Button>
                    </ConfirmAction>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
}
