"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  CheckCircle2Icon,
  HardDriveIcon,
  Loader2Icon,
  XCircleIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { storageSelfTestAction } from "@/server/admin/actions";
import type { StorageHealth, SelfTestResult } from "@/server/admin/service";

/**
 * Storage credential status.
 *
 * Credentials live only in the environment and never reach this component —
 * there is no server function that can return them. The card reports what is
 * configured and, on demand, whether it actually works.
 */
export function StorageHealthCard({ health }: { health: StorageHealth }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<SelfTestResult | null>(null);

  async function runTest() {
    setPending(true);
    const response = await storageSelfTestAction();
    setPending(false);
    if (!response.ok) {
      toast.error(response.error);
      return;
    }
    setResult(response.data);
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 font-medium">
            <HardDriveIcon className="size-4 text-muted-foreground" />
            Object storage
          </h2>
          <p className="text-sm text-muted-foreground">
            Credentials are never sent to the browser. They come from the
            settings saved in this panel (stored encrypted) or, if none are
            saved, from the server environment.
          </p>
        </div>
        <Badge variant={health.configured ? "secondary" : "destructive"}>
          {health.configured ? "Configured" : "Not configured"}
        </Badge>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Bucket</dt>
          <dd className="truncate font-mono text-xs">{health.bucket ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Source</dt>
          <dd className="truncate font-mono text-xs">
            {health.source === "admin"
              ? "Admin panel"
              : health.source === "env"
                ? "Environment"
                : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Endpoint</dt>
          <dd className="truncate font-mono text-xs">
            {health.endpointHost ?? "—"}
          </dd>
        </div>
      </dl>

      {health.problem ? (
        <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {health.problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button asChild size="sm">
          <Link href="/admin/storage">Configure</Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void runTest()}
          disabled={pending}
        >
          {pending ? <Loader2Icon className="animate-spin" /> : null}
          Run self-test
        </Button>
        <p className="text-xs text-muted-foreground">
          {health.lastActionAt
            ? `Last self-test ${health.lastActionAt.toLocaleString()}`
            : "No self-test recorded yet."}
        </p>
      </div>

      {result ? (
        <div className="flex flex-col gap-2 rounded-lg bg-muted p-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            {result.ok ? (
              <CheckCircle2Icon className="size-4 text-emerald-600 dark:text-emerald-500" />
            ) : (
              <XCircleIcon className="size-4 text-destructive" />
            )}
            {result.ok
              ? "Write, stat, read and delete all succeeded."
              : "Self-test failed."}
          </div>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {result.steps.map((step) => (
              <li key={step.step} className="flex items-center gap-2">
                {step.ok ? (
                  <CheckCircle2Icon className="size-3 text-emerald-600 dark:text-emerald-500" />
                ) : (
                  <XCircleIcon className="size-3 text-destructive" />
                )}
                <span className="font-mono">{step.step}</span>
                {step.detail ? <span>— {step.detail}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
