"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DownloadIcon, Loader2Icon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import {
  deleteBackupAction,
  requestBackupAction,
} from "@/server/admin/actions";

type File = {
  name: string;
  kind: "manual" | "scheduled";
  sizeBytes: number;
  createdAt: string;
};
type Status = {
  agentAvailable: boolean;
  pending: boolean;
  lastResult: { ok: boolean; at: string; detail: string } | null;
  files: File[];
  dir: string;
};
type FilesWhere =
  | { kind: "local"; path: string | null }
  | { kind: "bucket"; bucket: string | null }
  | { kind: "none" };

function size(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
      {children}
    </pre>
  );
}

export function BackupsPanel({
  status,
  filesWhere,
}: {
  status: Status;
  filesWhere: FilesWhere;
}) {
  const router = useRouter();
  const [waiting, setWaiting] = useState(false);
  const [baseline, setBaseline] = useState<string>("");

  // While a backup is queued or running, look again every few seconds.
  const latest = status.files[0]?.name ?? "";
  useEffect(() => {
    if (!waiting && !status.pending) return;
    const id = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(id);
  }, [waiting, status.pending, router]);
  useEffect(() => {
    if (waiting && !status.pending && latest !== baseline) {
      queueMicrotask(() => {
        setWaiting(false);
        toast.success("Backup finished");
      });
    }
  }, [waiting, status.pending, latest, baseline]);

  async function take() {
    setBaseline(latest);
    const res = await requestBackupAction();
    if (!res.ok) return void toast.error(res.error);
    setWaiting(true);
    router.refresh();
  }

  async function remove(name: string) {
    const res = await deleteBackupAction({ name });
    if (!res.ok) return void toast.error(res.error);
    toast.success("Backup deleted");
    router.refresh();
  }

  const busy = waiting || status.pending;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="font-medium">Database backups</h2>
            <Badge
              variant={status.agentAvailable ? "secondary" : "destructive"}
            >
              {status.agentAvailable
                ? "Backup service running"
                : "Backup service not running"}
            </Badge>
          </div>
          <Button
            onClick={() => void take()}
            disabled={!status.agentAvailable || busy}
          >
            {busy ? <Loader2Icon className="animate-spin" /> : null}
            {busy ? "Backing up…" : "Take a backup now"}
          </Button>
        </div>

        {!status.agentAvailable ? (
          <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            Backups on demand need the Docker install’s <code>backup</code>{" "}
            service. Start it with <code>docker compose up -d backup</code>. On
            a manual install, use <code>pg_dump</code> yourself (see below).
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            A backup is also taken automatically every day and kept for 14 days.
            Backups taken here are kept until you delete them.
          </p>
        )}

        {status.lastResult && !status.lastResult.ok ? (
          <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            The last backup failed (
            {new Date(status.lastResult.at).toLocaleString()}):{" "}
            {status.lastResult.detail}
          </p>
        ) : null}

        {status.files.length === 0 ? (
          <p className="text-sm text-muted-foreground">No backups yet.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg ring-1 ring-foreground/10">
            {status.files.map((f) => (
              <li
                key={f.name}
                className="flex flex-wrap items-center gap-3 p-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-xs">{f.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(f.createdAt).toLocaleString()} ·{" "}
                    {size(f.sizeBytes)}
                  </div>
                </div>
                <Badge variant="outline">
                  {f.kind === "manual" ? "Manual" : "Daily"}
                </Badge>
                <Button asChild variant="outline" size="sm">
                  <a href={`/admin/backups/download/${f.name}`}>
                    <DownloadIcon /> Download
                  </a>
                </Button>
                <ConfirmAction
                  title="Delete this backup?"
                  description={`${f.name} is deleted from the server. This can't be undone.`}
                  onConfirm={() => void remove(f.name)}
                >
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${f.name}`}
                  >
                    <Trash2Icon />
                  </Button>
                </ConfirmAction>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Backups hold everyone’s data. Download them only over HTTPS, store
          them somewhere private, and copy them off this server regularly. Each
          download is recorded in the audit log.
        </p>
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <h2 className="font-medium">What else to back up</h2>
        <p className="text-sm text-muted-foreground">
          A database backup is not the whole picture. Keep these too:
        </p>
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">Uploaded files</h3>
          {filesWhere.kind === "local" ? (
            <>
              <p className="text-sm text-muted-foreground">
                Your files are in a folder on this server. Copy it from the
                server’s terminal:
              </p>
              <Code>{`tar -czf nutmeg-files-$(date +%F).tar.gz -C ${filesWhere.path ?? "/path/to/nutmeg"}/.. ${filesWhere.path?.split("/").pop() ?? "uploads"}
# or sync it elsewhere:
rsync -a ${filesWhere.path ?? "/path/to/nutmeg/uploads"}/ backup-host:/backups/nutmeg-files/`}</Code>
            </>
          ) : filesWhere.kind === "bucket" ? (
            <p className="text-sm text-muted-foreground">
              Your files are in the bucket
              {filesWhere.bucket ? (
                <>
                  {" "}
                  <code>{filesWhere.bucket}</code>
                </>
              ) : null}
              . Back it up with your provider’s tools (versioning, replication,
              or <code>rclone sync</code>).
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Storage is not configured, so there are no files yet.
            </p>
          )}
        </div>
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">The .env file</h3>
          <p className="text-sm text-muted-foreground">
            It holds your secrets. Keep a private copy. If you lose{" "}
            <code>BETTER_AUTH_SECRET</code>, sessions and the storage secret
            saved in the admin panel stop working.
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <h2 className="font-medium">Restoring a backup</h2>
        <p className="text-sm text-muted-foreground">
          Restoring replaces the current database, so it is done from the
          server’s terminal, not from this page. In your Nutmeg install folder:
        </p>
        <Code>{`docker compose stop app
docker compose exec -T db psql -U nutmeg -d nutmeg \\
  -c 'drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;'
gunzip -c nutmeg-XXXXXXXX-XXXXXX.sql.gz | docker compose exec -T db psql -U nutmeg -d nutmeg -v ON_ERROR_STOP=1
docker compose up -d`}</Code>
        <p className="text-xs text-muted-foreground">
          Use the exact file name, and download it to the server first if it is
          elsewhere. Try it on a test copy before you need it.
        </p>
      </section>
    </div>
  );
}
