-- =============================================================================
-- Migration 20261213000000_profiles
-- Project:  News Pitch Desk (Supabase Auth: accounts and roles only, no app data)
-- Purpose:  public.profiles (one row per auth user, role 'user' | 'super_admin',
--           default 'user'), RLS with one read-own-row policy, explicit grants
--           (project setting "auto-grant API access to new tables" is OFF),
--           at most one super_admin, and the sign-up trigger that creates the row.
-- How:      the owner runs this ONCE, by hand: Supabase Dashboard -> SQL Editor ->
--           new query -> paste this whole file -> Run. Never from the build, the
--           app, the Agent Console or an agent. Do not edit after it has run;
--           any change is a new migration file.
-- Promotion to super_admin is NOT in this file. It is one statement in
--           docs/how-to-set-up-supabase-auth.md Step 8, run by the owner after
--           enrolling the authenticator app (TOTP).
-- Written:  Garnet (supabase-auth-engineer), 2026-12-13.
-- Review:   Ruby (security-expert) ............ date: 2026-12-13
--           Quartz (qa-engineer) .............. date: 2026-12-13
--           Do not run until both lines are filled in.
-- Tested:   knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs runs
--           this exact file in PGlite (test-only emulation of the auth schema).
-- =============================================================================

begin;

-- 1. Table. Role can only be one of two values and defaults to least privilege.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'user' check (role in ('user', 'super_admin')),
  created_at timestamptz not null default now()
);

-- 2. At most one super_admin, ever (a second promotion fails with a unique violation).
create unique index profiles_one_super_admin
  on public.profiles (role)
  where role = 'super_admin';

-- 3. RLS on (the project auto-enables it; stated here so the file is self-contained).
alter table public.profiles enable row level security;

-- 4. Privileges: start from nothing, then grant only SELECT to signed-in users.
--    Nothing for anon. No INSERT/UPDATE/DELETE for anyone but the table owner.
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;

-- 5. One policy: a signed-in user reads only their own row.
--    (select auth.uid()) is evaluated once per query.
create policy "profiles: read own row"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);
-- Deliberately NO insert, update or delete policies.

-- 6. Sign-up trigger. Lives in a non-exposed schema; security definer with an
--    empty search_path; every name schema-qualified. Ignores raw_user_meta_data
--    (users can set it), so the role is always the column default 'user'.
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

commit;

-- =============================================================================
-- AFTER RUNNING (owner; read-only checks, nothing here changes data)
-- [ ] The editor reported success for the whole file. If it reported an error,
--     nothing was applied (the file is one transaction): send the error text to
--     the team; do not run parts of the file by hand.
-- [ ] Table Editor: public.profiles exists and shows RLS enabled.
-- [ ] Security Advisor (Advisors): no findings for public.profiles or
--     private.handle_new_user [U: menu name].
-- [ ] Optional check, paste and run on its own; expect exactly one row,
--     authenticated | SELECT:
--       select grantee, privilege_type from information_schema.role_table_grants
--       where table_schema = 'public' and table_name = 'profiles'
--         and grantee in ('anon', 'authenticated');
-- [ ] Sign up once with your own account (how-to Step 8). Table Editor then
--     shows one profiles row for you with role 'user'. [U] The trigger firing
--     under Supabase's own auth role from the private schema has only been
--     tested in an emulation; this sign-up is the live proof. If sign-up fails
--     with "Database error saving new user", stop and tell the team.
-- [ ] Enroll the authenticator app (TOTP) BEFORE the promotion statement in
--     how-to Step 8. The promotion must report exactly 1 row.
-- [ ] Turn sign-ups OFF right after the promotion (how-to).
-- =============================================================================
