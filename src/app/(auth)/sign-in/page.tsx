import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-next";
import { AuthForm } from "@/components/auth/auth-form";
import { getCurrentUser } from "@/server/auth-guard";
import { getEnabledOAuthProviders } from "@/server/oauth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage(props: PageProps<"/sign-in">) {
  const user = await getCurrentUser();
  if (user) {
    const { next } = await props.searchParams;
    redirect(safeNext(typeof next === "string" ? next : null));
  }

  return (
    <AuthForm mode="sign-in" oauthProviders={getEnabledOAuthProviders()} />
  );
}
