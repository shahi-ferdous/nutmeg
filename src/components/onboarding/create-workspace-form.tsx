"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createWorkspaceAction } from "@/server/actions/workspaces";

export function CreateWorkspaceForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);

    const result = await createWorkspaceAction({ name });
    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }

    router.push(`/w/${result.data.slug}`);
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="workspace-name">Workspace name</Label>
        <Input
          id="workspace-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Acme Inc."
          required
          minLength={2}
          maxLength={60}
          autoFocus
        />
        <p className="text-xs text-muted-foreground">
          You can rename this later. A starter project with default columns will
          be created for you.
        </p>
      </div>
      <Button type="submit" disabled={pending || name.trim().length < 2}>
        {pending ? "Creating…" : "Create workspace"}
      </Button>
    </form>
  );
}
