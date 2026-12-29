import { IntegrationsSettings } from "@/components/settings/integrations-settings";
import { requireMembership } from "@/server/auth-guard";
import { env } from "@/server/env";
import { listApiTokens } from "@/server/services/api-tokens";

export default async function IntegrationsPage(
  props: PageProps<"/w/[slug]/settings/integrations">,
) {
  const { slug } = await props.params;
  const ctx = await requireMembership(slug, "admin");
  const tokens = await listApiTokens(ctx);
  return (
    <IntegrationsSettings
      slug={slug}
      mcpUrl={`${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/mcp`}
      tokens={tokens.map((t) => ({
        id: t.id,
        name: t.name,
        prefix: t.tokenPrefix,
        scope: t.scope,
        creatorName: t.creatorName,
        createdAt: t.createdAt.toISOString(),
        lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
        expiresAt: t.expiresAt?.toISOString() ?? null,
        revokedAt: t.revokedAt?.toISOString() ?? null,
      }))}
    />
  );
}
