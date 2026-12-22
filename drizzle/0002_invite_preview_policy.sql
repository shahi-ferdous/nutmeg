-- Allow a workspace to be read by someone holding a valid invite for it, so the
-- invite landing page can show the workspace name before the user joins.
-- Only the exact token hash currently being redeemed is ever visible.
drop policy workspace_tenant_access on "workspace";

create policy workspace_tenant_access on "workspace"
  using (
    id = app_current_workspace_id()
    or owner_id = app_current_user_id()
    or exists (
      select 1 from "workspace_member" m
      where m.workspace_id = "workspace".id
        and m.user_id = app_current_user_id()
    )
    or exists (
      select 1 from "invitation" i
      where i.workspace_id = "workspace".id
        and i.token_hash = app_current_invite_token_hash()
        and i.revoked_at is null
        and i.expires_at > now()
        and i.uses < i.max_uses
    )
  )
  with check (
    id = app_current_workspace_id()
    or owner_id = app_current_user_id()
  );
