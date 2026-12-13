-- profiles + RLS for News Pitch Desk (example migration, Garnet, 2026-12-13)
-- Project settings assumed: Data API ON, "Automatically expose new tables" OFF, auto-enable RLS ON.
-- So every privilege is GRANTed (or REVOKEd) explicitly here.
-- Tested by profiles-rls.test.mjs against PGlite with a small Supabase emulation (auth schema, roles, auth.uid()).

-- 1. Table. Role can only be one of two values and defaults to the least privilege.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now()
);

-- 2. RLS on (auto-enable is ON in the project, but say it anyway so the migration is self-contained).
alter table public.profiles enable row level security;

-- 3. Privileges: start from nothing, then grant only SELECT to signed-in users.
--    No grant to anon. No INSERT/UPDATE/DELETE for anyone but the table owner (postgres).
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;

-- 4. One policy: a signed-in user reads only their own row. (select auth.uid()) runs once per query.
create policy "profiles: read own row"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);
-- Deliberately NO insert, update or delete policies.

-- 5. Sign-up trigger: creates the profile with the default role. Lives in a non-exposed schema,
--    security definer with an empty search_path, every name schema-qualified.
--    Ignores raw_user_meta_data: a user can set that, so it never decides the role.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- 6. Owner promotion: run ONCE by hand in the Supabase Dashboard SQL editor (runs as postgres,
--    the table owner, so RLS does not apply). Never from the app, the console, or an agent proposal.
-- update public.profiles set role = 'super_admin'
--   where id = (select id from auth.users where email = 'OWNER_EMAIL_HERE');
