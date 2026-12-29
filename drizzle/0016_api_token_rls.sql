-- API tokens: visible inside their workspace, or, for the single lookup done
-- while authenticating a request, when the row matches the token hash the
-- caller presented (same pattern as invitations, see 0001).
create or replace function app_current_api_token_hash() returns text
  language sql stable
  as $$ select nullif(current_setting('app.api_token_hash', true), '') $$;

alter table "api_token" enable row level security;
alter table "api_token" force row level security;

create policy "api_token_access" on "api_token"
  using (
    workspace_id = app_current_workspace_id()
    or token_hash = app_current_api_token_hash()
  )
  with check (workspace_id = app_current_workspace_id());
