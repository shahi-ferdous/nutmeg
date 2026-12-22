"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PauseIcon, PlayIcon } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  resumeWorkspaceAction,
  suspendWorkspaceAction,
} from "@/server/admin/actions";

/**
 * Suspend or resume a workspace.
 *
 * Suspension is a full lockout for its members: reads, writes, uploads and
 * invite redemption all stop. Nothing is deleted, and resuming restores
 * everything exactly as it was.
 */
export function WorkspaceActions({
  workspaceId,
  workspaceName,
  status,
}: {
  workspaceId: string;
  workspaceName: string;
  status: "active" | "suspended";
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const suspended = status === "suspended";

  async function suspend() {
    setPending(true);
    const result = await suspendWorkspaceAction({ workspaceId, reason });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setReason("");
    toast.success(`${workspaceName} suspended`);
    router.refresh();
  }

  async function resume() {
    setPending(true);
    const result = await resumeWorkspaceAction({ workspaceId });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(`${workspaceName} resumed`);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {suspended ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button size="sm" disabled={pending}>
              <PlayIcon />
              Resume workspace
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Resume {workspaceName}?</AlertDialogTitle>
              <AlertDialogDescription>
                Members will regain access immediately, with all projects, tasks
                and files unchanged.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void resume()}>
                Resume
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" size="sm" disabled={pending}>
              <PauseIcon />
              Suspend workspace
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Suspend {workspaceName}?</AlertDialogTitle>
              <AlertDialogDescription>
                Every member is locked out — they cannot open projects or tasks,
                load images, upload, or accept invitations. Nothing is deleted
                and storage is untouched; you can resume at any time.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex flex-col gap-2 py-2">
              <Label htmlFor="suspend-reason">
                Reason{" "}
                <span className="text-muted-foreground">
                  (shown to the workspace&apos;s members)
                </span>
              </Label>
              <Textarea
                id="suspend-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. Payment overdue — contact billing."
                maxLength={500}
                rows={3}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void suspend()}>
                Suspend
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
