-- Instance settings (object-storage connection, ...).
--
-- The application itself must READ the storage connection on ordinary requests
-- (to sign upload and download URLs), so SELECT is open to the app role. Only a
-- verified platform admin can change it: app_is_platform_admin() needs both the
-- transaction flag that withPlatformAdmin() sets and a row in platform_admin.
-- Secret fields inside `value` are encrypted by the application.
alter table "platform_setting" enable row level security;
alter table "platform_setting" force row level security;

create policy "platform_setting_read" on "platform_setting"
  for select using (true);

create policy "platform_setting_insert" on "platform_setting"
  for insert with check (app_is_platform_admin());

create policy "platform_setting_update" on "platform_setting"
  for update using (app_is_platform_admin())
  with check (app_is_platform_admin());

create policy "platform_setting_delete" on "platform_setting"
  for delete using (app_is_platform_admin());
