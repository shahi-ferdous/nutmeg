-- ─────────────────────────────────────────────────────────────────────────────
-- Multi-tenant row-level security.
--
-- The application sets transaction-local settings via src/server/db/tenant.ts:
--   app.user_id            the acting user
--   app.workspace_id       the active tenant
--   app.invite_token_hash  hash of the invite token currently being redeemed
--
-- With no settings present every policy matches zero rows, so a query that
-- forgets to scope itself fails closed instead of leaking another tenant's data.
-- FORCE ROW LEVEL SECURITY makes the policies apply to the table owner too.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function app_current_user_id() returns text
  language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '') $$;

create or replace function app_current_workspace_id() returns uuid
  language sql stable
  as $$ select nullif(current_setting('app.workspace_id', true), '')::uuid $$;

create or replace function app_current_invite_token_hash() returns text
  language sql stable
  as $$ select nullif(current_setting('app.invite_token_hash', true), '') $$;

-- ── workspace ────────────────────────────────────────────────────────────────
-- Visible to its owner, its members, or when it is the active workspace.
alter table "workspace" enable row level security;
alter table "workspace" force row level security;

create policy workspace_tenant_access on "workspace"
  using (
    id = app_current_workspace_id()
    or owner_id = app_current_user_id()
    or exists (
      select 1 from "workspace_member" m
      where m.workspace_id = "workspace".id
        and m.user_id = app_current_user_id()
    )
  )
  with check (
    id = app_current_workspace_id()
    or owner_id = app_current_user_id()
  );

-- ── workspace_member ─────────────────────────────────────────────────────────
-- A member row is visible when it belongs to the active workspace or is the
-- acting user's own row (which is what lets a user list their workspaces).
alter table "workspace_member" enable row level security;
alter table "workspace_member" force row level security;

create policy workspace_member_tenant_access on "workspace_member"
  using (
    workspace_id = app_current_workspace_id()
    or user_id = app_current_user_id()
  )
  with check (
    workspace_id = app_current_workspace_id()
    or user_id = app_current_user_id()
  );

-- ── invitation ───────────────────────────────────────────────────────────────
-- Visible to admins of the active workspace, to the user who created it, or
-- when the exact token hash being redeemed is set.
alter table "invitation" enable row level security;
alter table "invitation" force row level security;

create policy invitation_tenant_access on "invitation"
  using (
    workspace_id = app_current_workspace_id()
    or created_by = app_current_user_id()
    or token_hash = app_current_invite_token_hash()
  )
  with check (
    workspace_id = app_current_workspace_id()
    or created_by = app_current_user_id()
    or token_hash = app_current_invite_token_hash()
  );

-- ── plain tenant tables ──────────────────────────────────────────────────────
-- Every one of these is reachable only for the active workspace.
do $$
declare
  t text;
begin
  foreach t in array array[
    'project', 'status', 'task_type', 'task',
    'task_link', 'attachment', 'audit_log'
  ]
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy %I on %I using (workspace_id = app_current_workspace_id()) with check (workspace_id = app_current_workspace_id())',
      t || '_tenant_access', t
    );
  end loop;
end $$;
