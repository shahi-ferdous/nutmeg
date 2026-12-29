-- Row-level security for task comments: visible and writable only inside the
-- active workspace, exactly like the other tenant tables (see 0001).
alter table "task_comment" enable row level security;
alter table "task_comment" force row level security;

create policy "task_comment_tenant_access" on "task_comment"
  using (workspace_id = app_current_workspace_id())
  with check (workspace_id = app_current_workspace_id());
