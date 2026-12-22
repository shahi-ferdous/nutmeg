"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { redeemInvitationAction } from "@/server/actions/invites";

export function AcceptInviteButton({
  token,
  label = "Join workspace",
}: {
  token: string;
  label?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleClick() {
    if (pending) return;
    setPending(true);

    const result = await redeemInvitationAction({ token });
    if (!result.ok) {
      setPending(false);
      toast.error(result.error);
      return;
    }

    router.push(`/w/${result.data.workspaceSlug}`);
    router.refresh();
  }

  return (
    <Button onClick={handleClick} disabled={pending} className="w-full">
      {pending ? "Joining…" : label}
    </Button>
  );
}
