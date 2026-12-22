"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { unlockAdminAction } from "@/server/admin/actions";

/** Password re-entry required before the panel will render. */
export function UnlockForm({ email }: { email: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);

    const result = await unlockAdminAction({ password });
    setPassword("");

    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }

    router.replace("/admin");
    router.refresh();
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full max-w-sm flex-col gap-4"
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="text-xl font-semibold tracking-tight">
          Confirm it&apos;s you
        </h1>
        <p className="text-sm text-muted-foreground">
          Re-enter the password for{" "}
          <span className="font-medium text-foreground">{email}</span> to open
          the operator panel. This confirmation lasts 30 minutes.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="admin-password">Password</Label>
        <Input
          id="admin-password"
          type="password"
          autoComplete="current-password"
          required
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>

      <Button type="submit" disabled={pending || password.length === 0}>
        {pending ? "Verifying…" : "Unlock panel"}
      </Button>
    </form>
  );
}
