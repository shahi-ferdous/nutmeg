import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/auth/auth-form";
import { getCurrentUser } from "@/server/auth-guard";
import { getEnabledOAuthProviders } from "@/server/oauth";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <AuthForm mode="sign-in" oauthProviders={getEnabledOAuthProviders()} />
  );
}
