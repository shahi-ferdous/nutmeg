import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TwoFactorForm } from "@/components/auth/two-factor-form";
import { getCurrentUser } from "@/server/auth-guard";

export const metadata: Metadata = { title: "Two-factor code" };

export default async function TwoFactorPage() {
  // A session exists only once verification has completed.
  const user = await getCurrentUser();
  if (user) redirect("/");

  return <TwoFactorForm />;
}
