-- ─────────────────────────────────────────────────────────────────────────────
-- The application database role.
--
-- Row-level security is bypassed entirely by superusers and by roles with
-- BYPASSRLS, regardless of FORCE ROW LEVEL SECURITY. The app must therefore
-- connect as this restricted role, never as the database owner.
--
--   DATABASE_URL       -> nutmeg_app   (runtime, RLS enforced)
--   DATABASE_ADMIN_URL -> the owner    (migrations only)
--
-- The role has no password by default. Set one before deploying:
--   ALTER ROLE nutmeg_app PASSWORD '<strong-password>';
-- ─────────────────────────────────────────────────────────────────────────────

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'nutmeg_app') then
    create role nutmeg_app login nosuperuser nobypassrls nocreatedb nocreaterole;
  end if;
end $$;

do $$
begin
  execute format('grant connect on database %I to nutmeg_app', current_database());
end $$;

grant usage on schema public to nutmeg_app;

grant select, insert, update, delete on all tables in schema public to nutmeg_app;
grant usage, select on all sequences in schema public to nutmeg_app;
grant execute on all functions in schema public to nutmeg_app;

-- Future objects created by the migration role are granted automatically.
alter default privileges in schema public
  grant select, insert, update, delete on tables to nutmeg_app;
alter default privileges in schema public
  grant usage, select on sequences to nutmeg_app;
alter default privileges in schema public
  grant execute on functions to nutmeg_app;
