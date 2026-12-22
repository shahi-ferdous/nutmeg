import "server-only";
import { env } from "./env";

export type OAuthProviderOption = { id: "google" | "github"; label: string };

/** Social providers that have credentials configured. */
export function getEnabledOAuthProviders(): OAuthProviderOption[] {
  const providers: OAuthProviderOption[] = [];
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.push({ id: "google", label: "Google" });
  }
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    providers.push({ id: "github", label: "GitHub" });
  }
  return providers;
}
