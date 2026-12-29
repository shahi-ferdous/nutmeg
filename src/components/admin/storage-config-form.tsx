"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2Icon, Loader2Icon, XCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  clearStorageConfigAction,
  saveStorageConfigAction,
  testStorageConnectionAction,
} from "@/server/admin/actions";
import type { SavedStorageView } from "@/server/admin/storage-config";
import type { ProbeResult } from "@/server/storage/probe";

type Provider = "r2" | "s3" | "minio" | "b2" | "other" | "local";

export type LocalInfo = {
  /** The folder as the app sees it (inside the container). */
  dir: string;
  /** The same folder on the host, when the deployment tells us. */
  hostPath: string | null;
  freeBytes: number | null;
};

const PRESETS: Record<
  Provider,
  {
    label: string;
    endpoint: string;
    region: string;
    pathStyle: boolean;
    hint: string;
  }
> = {
  r2: {
    label: "Cloudflare R2",
    endpoint: "https://<account-id>.r2.cloudflarestorage.com",
    region: "auto",
    pathStyle: false,
    hint: "Create an API token with Object Read & Write on the bucket.",
  },
  s3: {
    label: "Amazon S3",
    endpoint: "https://s3.<region>.amazonaws.com",
    region: "us-east-1",
    pathStyle: false,
    hint: "Use an IAM user limited to this bucket.",
  },
  b2: {
    label: "Backblaze B2",
    endpoint: "https://s3.<region>.backblazeb2.com",
    region: "us-west-004",
    pathStyle: false,
    hint: "Create an application key restricted to the bucket.",
  },
  minio: {
    label: "MinIO / self-hosted",
    endpoint: "http://minio:9000",
    region: "us-east-1",
    pathStyle: true,
    hint: "Path-style addressing is normally required.",
  },
  local: {
    label: "This server's disk",
    endpoint: "",
    region: "auto",
    pathStyle: false,
    hint: "No bucket needed. Files are kept in a folder on the machine running Nutmeg.",
  },
  other: {
    label: "Other S3-compatible",
    endpoint: "https://",
    region: "auto",
    pathStyle: false,
    hint: "Any service that speaks the S3 API.",
  },
};

export function StorageConfigForm({
  saved,
  source,
  problem,
  appUrl,
  localInfo,
}: {
  saved: SavedStorageView | null;
  source: "admin" | "env" | null;
  problem: string | null;
  appUrl: string;
  localInfo: LocalInfo;
}) {
  const router = useRouter();
  const [provider, setProvider] = useState<Provider>(
    (saved?.provider as Provider) ?? "r2",
  );
  const s3Saved = saved && "endpoint" in saved ? saved : null;
  const [endpoint, setEndpoint] = useState(s3Saved?.endpoint ?? "");
  const [region, setRegion] = useState(s3Saved?.region ?? "auto");
  const [bucket, setBucket] = useState(s3Saved?.bucket ?? "");
  const [accessKeyId, setAccessKeyId] = useState(s3Saved?.accessKeyId ?? "");
  const [secret, setSecret] = useState("");
  const [pathStyle, setPathStyle] = useState(s3Saved?.forcePathStyle ?? false);
  const [busy, setBusy] = useState<null | "test" | "save" | "clear">(null);
  const [result, setResult] = useState<ProbeResult | null>(null);

  function pickProvider(next: Provider) {
    setProvider(next);
    const preset = PRESETS[next];
    if (
      !endpoint ||
      Object.values(PRESETS).some((p) => p.endpoint === endpoint)
    ) {
      setEndpoint(preset.endpoint);
    }
    setRegion(preset.region);
    setPathStyle(preset.pathStyle);
  }

  const payload = () =>
    provider === "local"
      ? { provider }
      : {
          provider,
          endpoint,
          region,
          bucket,
          accessKeyId,
          secretAccessKey: secret,
          forcePathStyle: pathStyle,
        };

  async function run(kind: "test" | "save") {
    setBusy(kind);
    setResult(null);
    const response =
      kind === "test"
        ? await testStorageConnectionAction(payload())
        : await saveStorageConfigAction(payload());
    setBusy(null);
    if (!response.ok) {
      toast.error(response.error);
      return;
    }
    setResult(response.data);
    if (kind === "save" && response.data.ok) {
      toast.success("Storage saved. New uploads use it right away.");
      setSecret("");
      router.refresh();
    } else if (kind === "save") {
      toast.error("Not saved: the connection test failed.");
    }
  }

  async function clear() {
    if (
      !confirm(
        "Remove the saved configuration? Nutmeg will fall back to the server environment, if set.",
      )
    )
      return;
    setBusy("clear");
    const response = await clearStorageConfigAction();
    setBusy(null);
    if (!response.ok) return void toast.error(response.error);
    toast.success("Saved configuration removed.");
    setResult(null);
    router.refresh();
  }

  const cors = JSON.stringify(
    [
      {
        AllowedOrigins: [appUrl.replace(/\/$/, "")],
        AllowedMethods: ["GET", "PUT", "HEAD"],
        AllowedHeaders: ["*"],
        ExposeHeaders: ["ETag"],
        MaxAgeSeconds: 3600,
      },
    ],
    null,
    2,
  );

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <span className="text-sm">Currently using</span>
        <Badge variant={source ? "secondary" : "destructive"}>
          {source === "admin"
            ? "Settings saved here"
            : source === "env"
              ? "Server environment"
              : "Nothing (uploads disabled)"}
        </Badge>
        {problem ? (
          <p className="w-full rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
            {problem}
          </p>
        ) : null}
      </section>

      <form
        className="grid max-w-2xl gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        onSubmit={(e) => {
          e.preventDefault();
          void run("save");
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="provider">Provider</Label>
          <select
            id="provider"
            value={provider}
            onChange={(e) => pickProvider(e.target.value as Provider)}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm"
          >
            {Object.entries(PRESETS).map(([key, p]) => (
              <option key={key} value={key}>
                {p.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            {PRESETS[provider].hint}
          </p>
        </div>

        {provider === "local" ? (
          <div className="grid gap-3 rounded-lg bg-muted p-3 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">
                Folder on the server
              </div>
              <code className="break-all text-xs">
                {localInfo.hostPath ??
                  "uploads/ (inside your Nutmeg install folder)"}
              </code>
              {localInfo.hostPath ? (
                <div className="text-xs text-muted-foreground">
                  The app sees it as <code>{localInfo.dir}</code>
                </div>
              ) : null}
            </div>
            {localInfo.freeBytes !== null ? (
              <div className="text-xs text-muted-foreground">
                Free disk space:{" "}
                <strong className="text-foreground">
                  {(localInfo.freeBytes / 1024 ** 3).toFixed(1)} GB
                </strong>
              </div>
            ) : null}
            <ul className="list-disc pl-5 text-xs text-muted-foreground">
              <li>
                Open that folder over SSH any time. Each workspace has its own
                folder: <code>workspaces/&lt;id&gt;/files/</code>.
              </li>
              <li>
                To remove everything, delete the folder from the terminal
                (usually <code>sudo rm -rf uploads</code> in the install
                folder), then clear stale entries with “Compare with storage” in
                a workspace’s storage settings.
              </li>
              <li>
                Database backups do <strong>not</strong> include these files.
                Back the folder up too.
              </li>
              <li>
                If you use a reverse proxy, allow request bodies of at least 8
                MB (nginx: <code>client_max_body_size 8m;</code>).
              </li>
            </ul>
          </div>
        ) : (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="endpoint">Endpoint</Label>
              <Input
                id="endpoint"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder={PRESETS[provider].endpoint}
                autoComplete="off"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="bucket">Bucket</Label>
                <Input
                  id="bucket"
                  value={bucket}
                  onChange={(e) => setBucket(e.target.value)}
                  autoComplete="off"
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="region">Region</Label>
                <Input
                  id="region"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  autoComplete="off"
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="akid">Access key ID</Label>
                <Input
                  id="akid"
                  value={accessKeyId}
                  onChange={(e) => setAccessKeyId(e.target.value)}
                  autoComplete="off"
                  required
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="secret">Secret access key</Label>
                <Input
                  id="secret"
                  type="password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder={s3Saved ? "Saved. Leave blank to keep it" : ""}
                  autoComplete="new-password"
                  required={!s3Saved}
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Switch
                id="pathstyle"
                checked={pathStyle}
                onCheckedChange={setPathStyle}
              />
              <Label htmlFor="pathstyle">
                Path-style addressing (MinIO and similar)
              </Label>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={() => void run("test")}
          >
            {busy === "test" ? <Loader2Icon className="animate-spin" /> : null}
            Test connection
          </Button>
          <Button type="submit" disabled={busy !== null}>
            {busy === "save" ? <Loader2Icon className="animate-spin" /> : null}
            {provider === "local"
              ? "Test and use this server's disk"
              : "Test and save"}
          </Button>
          {saved ? (
            <Button
              type="button"
              variant="destructive"
              disabled={busy !== null}
              onClick={() => void clear()}
            >
              Remove saved configuration
            </Button>
          ) : null}
        </div>

        {result ? (
          <ul className="flex flex-col gap-1 rounded-lg bg-muted p-3 text-sm">
            {result.steps.map((step) => (
              <li key={step.step} className="flex items-center gap-2">
                {step.ok ? (
                  <CheckCircle2Icon className="size-4 text-emerald-600 dark:text-emerald-500" />
                ) : (
                  <XCircleIcon className="size-4 text-destructive" />
                )}
                <span className="font-mono text-xs">{step.step}</span>
                {step.detail ? (
                  <span className="text-xs text-muted-foreground">
                    {step.detail}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </form>

      {provider === "local" ? null : (
        <section className="flex max-w-2xl flex-col gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <h2 className="font-medium">Bucket CORS</h2>
          <p className="text-sm text-muted-foreground">
            Browsers upload straight to the bucket, so it must allow this app’s
            origin. Paste this into the bucket’s CORS settings.
          </p>
          <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
            {cors}
          </pre>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => {
              void navigator.clipboard.writeText(cors);
              toast.success("CORS JSON copied");
            }}
          >
            Copy
          </Button>
        </section>
      )}
    </div>
  );
}
