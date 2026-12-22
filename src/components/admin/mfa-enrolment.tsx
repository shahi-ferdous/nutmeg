"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2Icon, CopyIcon, ShieldCheckIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

function secretFromUri(uri: string): string | null {
  const match = /[?&]secret=([^&]+)/.exec(uri);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * TOTP enrolment for platform admins.
 *
 * The secret is shown as text so it can be typed into any authenticator; a QR
 * would need another dependency. Backup codes are displayed once, at enrolment.
 */
export function MfaEnrolment() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");

  const secret = totpUri ? secretFromUri(totpUri) : null;

  async function startEnrolment(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);

    const result = await authClient.twoFactor.enable({ password });
    setPending(false);
    setPassword("");

    if (result.error) {
      toast.error(result.error.message ?? "Could not start enrolment");
      return;
    }

    const data = result.data as {
      totpURI?: string;
      backupCodes?: string[];
    };

    if (!data?.totpURI) {
      toast.error("No authenticator secret was returned.");
      return;
    }

    setTotpUri(data.totpURI);
    setBackupCodes(data.backupCodes ?? []);
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);

    const result = await authClient.twoFactor.verifyTotp({ code: code.trim() });
    setPending(false);

    if (result.error) {
      toast.error(result.error.message ?? "That code was not accepted");
      return;
    }

    toast.success("Two-factor enabled");
    router.replace("/admin/unlock");
    router.refresh();
  }

  if (!totpUri) {
    return (
      <form
        onSubmit={startEnrolment}
        className="flex w-full max-w-sm flex-col gap-4"
      >
        <div className="flex flex-col gap-1.5">
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            <ShieldCheckIcon className="size-5" />
            Set up two-factor
          </h1>
          <p className="text-sm text-muted-foreground">
            Operator accounts must use an authenticator app. Confirm your
            password to begin.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="mfa-password">Password</Label>
          <Input
            id="mfa-password"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        <Button type="submit" disabled={pending || password.length === 0}>
          {pending ? "Starting…" : "Begin enrolment"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={confirm} className="flex w-full max-w-md flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-xl font-semibold tracking-tight">
          Add Nutmeg to your authenticator
        </h1>
        <p className="text-sm text-muted-foreground">
          Enter this key in your authenticator app, then confirm with the
          generated code.
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-lg bg-muted p-3">
        <span className="text-xs text-muted-foreground">Authenticator key</span>
        <div className="flex items-center gap-2">
          <code className="flex-1 break-all font-mono text-xs">
            {secret ?? totpUri}
          </code>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Copy key"
            onClick={() => {
              void navigator.clipboard.writeText(secret ?? totpUri);
              toast.success("Key copied");
            }}
          >
            <CopyIcon />
          </Button>
        </div>
      </div>

      {backupCodes.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-lg bg-muted p-3">
          <span className="text-xs text-muted-foreground">
            Backup codes — store these somewhere safe. They are shown once.
          </span>
          <div className="grid grid-cols-2 gap-1 font-mono text-xs">
            {backupCodes.map((backupCode) => (
              <span key={backupCode}>{backupCode}</span>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="mfa-code">Code from your app</Label>
        <Input
          id="mfa-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="123456"
          className="font-mono tracking-widest"
        />
      </div>

      <Button type="submit" disabled={pending || code.trim().length < 6}>
        {pending ? "Verifying…" : "Enable two-factor"}
        {!pending ? <CheckCircle2Icon /> : null}
      </Button>
    </form>
  );
}
