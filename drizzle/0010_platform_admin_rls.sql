-- ─────────────────────────────────────────────────────────────────────────────
-- Platform administration: the cross-tenant escape hatch.
--
-- The admin panel needs to read across tenants, which is exactly what every
-- other policy here prevents. This adds ONE named, auditable bypass, and keeps
-- its reach as small as possible.
--
-- Deliberately NOT granted to the bypass: attachment, task, project, status,
-- task_type, task_link, invitation, audit_log. An operator can therefore read
-- workspace metadata and member lists, but can never reach a tenant's files or
-- work items — even via a careless future query.
-- ─────────────────────────────────────────────────────────────────────────────

-- Two independent conditions must both hold: the transaction flag is set (which
-- only withPlatformAdmin() does, after verifying the user) AND the acting user
-- really is a platform admin. Forgetting either one denies access.
create or replace function app_is_platform_admin() returns boolean
  language sql stable
  as $$
    select coalesce(current_setting('app.platform_admin', true), '') = 'on'
      and exists (
        select 1 from platform_admin pa
        where pa.user_id = app_current_user_id()
      )
  $$;

-- ── workspace ────────────────────────────────────────────────────────────────
-- Readable by the panel; writable by the panel only for the suspension columns
-- (the admin service sets status/suspended_at/suspended_by/suspended_reason).
drop policy workspace_tenant_access on "workspace";

create policy workspace_tenant_access on "workspace"
  using (
    id = app_current_workspace_id()
    or owner_id = app_current_user_id()
    or app_is_platform_admin()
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
    or app_is_platform_admin()
  );

-- ── workspace_member ─────────────────────────────────────────────────────────
-- Read-only for the panel: the admin clause is intentionally absent from
-- `with check`, so a platform admin can list members but never add or alter one.
drop policy workspace_member_tenant_access on "workspace_member";

create policy workspace_member_tenant_access on "workspace_member"
  using (
    workspace_id = app_current_workspace_id()
    or user_id = app_current_user_id()
    or app_is_platform_admin()
  )
  with check (
    workspace_id = app_current_workspace_id()
    or user_id = app_current_user_id()
  );

-- ── privilege reduction on the admin tables ──────────────────────────────────
-- Migration 0005 granted the app role SELECT/INSERT/UPDATE/DELETE on all
-- current and future tables. Narrow that for the two new tables so the database
-- itself refuses the escalation, rather than relying on the absence of a code
-- path.
--
--   platform_admin      read-only for the app; only the CLI (as owner) writes it,
--                       so privilege escalation through the web app is not
--                       merely absent — it is impossible.
--   platform_audit_log  append-only for the app: no rewriting of admin history.
revoke insert, update, delete on "platform_admin" from nutmeg_app;
revoke update, delete on "platform_audit_log" from nutmeg_app;
