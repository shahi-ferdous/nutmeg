"use client";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";

type Mode = "sign-in" | "sign-up";
type OAuthProvider = { id: "google" | "github"; label: string };

export function AuthForm({
  mode,
  oauthProviders,
}: {
  mode: Mode;
  oauthProviders: OAuthProvider[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next"));
  const invited = searchParams.get("invite") === "1";
  // Keep the destination when moving between sign-in and sign-up.
  const otherQuery = new URLSearchParams();
  if (next !== "/") otherQuery.set("next", next);
  if (invited) otherQuery.set("invite", "1");
  const otherHref = `${mode === "sign-up" ? "/sign-in" : "/sign-up"}${
    otherQuery.size ? `?${otherQuery}` : ""
  }`;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [oauthPending, setOauthPending] = useState<string | null>(null);

  const isSignUp = mode === "sign-up";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setPending(true);

    const result = isSignUp
      ? await authClient.signUp.email({ name, email, password })
      : await authClient.signIn.email({ email, password });

    if (result.error) {
      setPending(false);
      toast.error(result.error.message ?? "Authentication failed");
      return;
    }

    // Accounts with TOTP enabled complete a second step before a session exists.
    if (
      result.data &&
      (result.data as { twoFactorRedirect?: boolean }).twoFactorRedirect
    ) {
      router.push(`/two-factor?next=${encodeURIComponent(next)}`);
      return;
    }

    router.push(next);
    router.refresh();
  }

  async function handleOAuth(provider: "google" | "github") {
    setOauthPending(provider);
    const result = await authClient.signIn.social({
      provider,
      callbackURL: next,
    });
    if (result.error) {
      setOauthPending(null);
      toast.error(result.error.message ?? "Could not start sign-in");
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-xl font-semibold tracking-tight">
          {isSignUp ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-sm text-muted-foreground">
          {isSignUp
            ? invited
              ? "You've been invited to a workspace. Create your account, then you'll join it."
              : "Start organising your team's work in seconds."
            : "Sign in to continue to your workspaces."}
        </p>
      </div>

      {oauthProviders.length > 0 ? (
        <>
          <div className="flex flex-col gap-2">
            {oauthProviders.map((provider) => (
              <Button
                key={provider.id}
                type="button"
                variant="outline"
                className="w-full"
                disabled={oauthPending !== null}
                onClick={() => handleOAuth(provider.id)}
              >
                {oauthPending === provider.id
                  ? "Redirecting…"
                  : `Continue with ${provider.label}`}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground uppercase">or</span>
            <Separator className="flex-1" />
          </div>
        </>
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {isSignUp ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="name">Name</Label>
            <Input
              id="name"
              name="name"
              autoComplete="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ada Lovelace"
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@company.com"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            required
            minLength={isSignUp ? 8 : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={isSignUp ? "At least 8 characters" : "••••••••"}
          />
        </div>

        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        {isSignUp ? "Already have an account? " : "New to Nutmeg? "}
        <Link
          href={otherHref}
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          {isSignUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}
