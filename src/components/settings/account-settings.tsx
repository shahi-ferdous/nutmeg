"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

const MIN_PASSWORD = 8;
const MAX_NAME = 80;

export function AccountSettings({
  name,
  email,
  hasPassword,
}: {
  name: string;
  email: string;
  hasPassword: boolean;
}) {
  const router = useRouter();

  const [displayName, setDisplayName] = useState(name);
  const [savingName, setSavingName] = useState(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [savingPassword, setSavingPassword] = useState(false);

  const trimmed = displayName.trim().replace(/\s+/g, " ");
  const nameChanged = trimmed !== name && trimmed.length > 0;

  async function saveName(event: React.FormEvent) {
    event.preventDefault();
    if (!nameChanged) return;
    setSavingName(true);
    const { error } = await authClient.updateUser({ name: trimmed });
    setSavingName(false);
    if (error) {
      toast.error(error.message ?? "Could not update your name.");
      return;
    }
    toast.success("Name updated");
    router.refresh();
  }

  async function savePassword(event: React.FormEvent) {
    event.preventDefault();
    if (next.length < MIN_PASSWORD) {
      toast.error(
        `The new password must be at least ${MIN_PASSWORD} characters.`,
      );
      return;
    }
    if (next !== confirm) {
      toast.error("The new passwords do not match.");
      return;
    }
    if (next === current) {
      toast.error("Choose a password different from the current one.");
      return;
    }
    setSavingPassword(true);
    const { error } = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: signOutOthers,
    });
    setSavingPassword(false);
    if (error) {
      toast.error(error.message ?? "Could not change your password.");
      return;
    }
    setCurrent("");
    setNext("");
    setConfirm("");
    toast.success(
      signOutOthers
        ? "Password changed. Other devices were signed out."
        : "Password changed",
    );
  }

  return (
    <div className="grid gap-6">
      <form
        onSubmit={saveName}
        className="grid gap-4 rounded-xl border border-border/60 p-4"
      >
        <div>
          <h2 className="text-sm font-semibold">Your details</h2>
          <p className="text-xs text-muted-foreground">
            Your name is shown to teammates on tasks, comments and the board.
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="profile-name">Name</Label>
          <Input
            id="profile-name"
            value={displayName}
            maxLength={MAX_NAME}
            autoComplete="name"
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="profile-email">Email</Label>
          <Input id="profile-email" value={email} disabled readOnly />
          <p className="text-xs text-muted-foreground">
            Your email is your sign-in and can&apos;t be changed here.
          </p>
        </div>
        <div>
          <Button type="submit" disabled={!nameChanged || savingName}>
            {savingName ? <Loader2Icon className="animate-spin" /> : null}
            Save name
          </Button>
        </div>
      </form>

      <section className="grid gap-4 rounded-xl border border-border/60 p-4">
        <div>
          <h2 className="text-sm font-semibold">Password</h2>
          <p className="text-xs text-muted-foreground">
            {hasPassword
              ? "Enter your current password, then choose a new one."
              : "You sign in with Google or GitHub, so there is no Nutmeg password to change."}
          </p>
        </div>
        {hasPassword ? (
          <form onSubmit={savePassword} className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="pw-current">Current password</Label>
              <Input
                id="pw-current"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pw-new">New password</Label>
              <Input
                id="pw-new"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                At least {MIN_PASSWORD} characters.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pw-confirm">Confirm new password</Label>
              <Input
                id="pw-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={signOutOthers}
                onChange={(e) => setSignOutOthers(e.target.checked)}
              />
              Sign out of my other devices
            </label>
            <div>
              <Button
                type="submit"
                disabled={!current || !next || !confirm || savingPassword}
              >
                {savingPassword ? (
                  <Loader2Icon className="animate-spin" />
                ) : null}
                Change password
              </Button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
