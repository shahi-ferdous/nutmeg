"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CopyIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createApiTokenAction,
  revokeApiTokenAction,
} from "@/server/actions/api-tokens";

type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  scope: "read" | "write";
  creatorName: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
};

const SELECT =
  "h-9 rounded-lg border border-input bg-background px-2.5 text-sm";

function copy(text: string, label: string) {
  void navigator.clipboard.writeText(text);
  toast.success(`${label} copied`);
}

function Snippet({ title, text }: { title: string; text: string }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{title}</h3>
        <Button variant="ghost" size="sm" onClick={() => copy(text, "Snippet")}>
          <CopyIcon /> Copy
        </Button>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
        {text}
      </pre>
    </div>
  );
}

export function IntegrationsSettings({
  slug,
  mcpUrl,
  tokens,
}: {
  slug: string;
  mcpUrl: string;
  tokens: TokenRow[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("write");
  const [days, setDays] = useState("90");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await createApiTokenAction({
      slug,
      name,
      scope,
      expiresInDays: days === "never" ? null : Number(days),
    });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error);
    setFresh(res.data.token);
    setName("");
    router.refresh();
  }

  async function revoke(id: string) {
    if (
      !confirm(
        "Revoke this token? Anything using it stops working immediately.",
      )
    )
      return;
    const res = await revokeApiTokenAction({ slug, tokenId: id });
    if (!res.ok) return void toast.error(res.error);
    toast.success("Token revoked");
    router.refresh();
  }

  const token = fresh ?? "nmg_YOUR_TOKEN";
  const claudeCode = `claude mcp add --transport http nutmeg ${mcpUrl} --header "Authorization: Bearer ${token}"`;
  const json = JSON.stringify(
    {
      mcpServers: {
        nutmeg: {
          command: "npx",
          args: [
            "-y",
            "mcp-remote",
            mcpUrl,
            "--header",
            "Authorization:${NUTMEG_AUTH}",
          ],
          env: { NUTMEG_AUTH: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 sm:p-6">
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Connect AI tools</h2>
        <p className="text-sm text-muted-foreground">
          Let tools like Claude, Cursor or ChatGPT create and update tasks in
          this workspace over MCP. A token acts as you, only in this workspace,
          and can be revoked at any time.
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 truncate rounded-lg bg-muted px-3 py-2 text-xs">
            {mcpUrl}
          </code>
          <Button
            variant="outline"
            size="sm"
            onClick={() => copy(mcpUrl, "URL")}
          >
            <CopyIcon /> Copy URL
          </Button>
        </div>
      </section>

      <form
        onSubmit={create}
        className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      >
        <h3 className="font-medium">Create a token</h3>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div className="grid gap-1.5">
            <Label htmlFor="tname">Name</Label>
            <Input
              id="tname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Claude Desktop"
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="tscope">Access</Label>
            <select
              id="tscope"
              className={SELECT}
              value={scope}
              onChange={(e) => setScope(e.target.value as "read" | "write")}
            >
              <option value="write">Read and write</option>
              <option value="read">Read only</option>
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="texp">Expires</Label>
            <select
              id="texp"
              className={SELECT}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            >
              <option value="30">In 30 days</option>
              <option value="90">In 90 days</option>
              <option value="365">In a year</option>
              <option value="never">Never</option>
            </select>
          </div>
        </div>
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? <Loader2Icon className="animate-spin" /> : null}
            Create token
          </Button>
        </div>
      </form>

      {fresh ? (
        <section className="flex flex-col gap-2 rounded-xl bg-amber-50 p-4 ring-1 ring-amber-300 dark:bg-amber-950/30 dark:ring-amber-800">
          <p className="text-sm font-medium">
            Copy your token now. It will not be shown again.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 break-all rounded-lg bg-background px-3 py-2 text-xs">
              {fresh}
            </code>
            <Button size="sm" onClick={() => copy(fresh, "Token")}>
              <CopyIcon /> Copy
            </Button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => setFresh(null)}
          >
            I have saved it
          </Button>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="font-medium">Tokens</h3>
        {tokens.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tokens yet.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-xl bg-card ring-1 ring-foreground/10">
            {tokens.map((t) => {
              const expired = t.expiresAt && new Date(t.expiresAt) < new Date();
              const state = t.revokedAt
                ? "Revoked"
                : expired
                  ? "Expired"
                  : null;
              return (
                <li
                  key={t.id}
                  className="flex flex-wrap items-center gap-3 p-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{t.name}</span>
                      <span className="rounded bg-muted px-1.5 py-0.5 text-xs">
                        {t.scope === "write" ? "read & write" : "read only"}
                      </span>
                      {state ? (
                        <span className="text-xs text-destructive">
                          {state}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <code>{t.prefix}…</code> · by {t.creatorName} · created{" "}
                      {new Date(t.createdAt).toLocaleDateString()} ·{" "}
                      {t.lastUsedAt
                        ? `last used ${new Date(t.lastUsedAt).toLocaleString()}`
                        : "never used"}
                      {t.expiresAt
                        ? ` · expires ${new Date(t.expiresAt).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                  {!state ? (
                    <ConfirmAction
                      title={`Revoke “${t.name}”?`}
                      description="Every tool using this token (Claude, Cursor, scripts) stops working right away. This can't be undone; you'd create a new token instead."
                      confirmLabel="Revoke token"
                      onConfirm={() => void revoke(t.id)}
                    >
                      <Button variant="destructive" size="sm">
                        Revoke
                      </Button>
                    </ConfirmAction>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <h3 className="font-medium">Set it up</h3>
        <Snippet title="Claude Code" text={claudeCode} />
        <Snippet
          title="Claude Desktop, Cursor and other JSON-config clients"
          text={json}
        />
        <p className="text-xs text-muted-foreground">
          Tools available: list_projects, get_project_context, create_task,
          create_tasks, search_tasks, add_comment, update_task. Refer to
          projects, statuses and people by name. Images are not fetched; links
          are kept as text.
        </p>
      </section>
    </div>
  );
}
