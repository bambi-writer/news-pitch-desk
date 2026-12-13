-- TEST-ONLY Supabase emulation for profiles-rls.test.mjs (Garnet, 2026-12-13).
-- NEVER run this in Supabase: it creates roles and an auth schema that Supabase already has.
--
-- The real, pasteable migration is NOT here. It is:
--   supabase/migrations/20261213000000_profiles.sql
-- profiles-rls.test.mjs loads this file first, then runs that migration file unchanged.
--
-- Just enough of Supabase for the migration to run and the tests to mean something:
-- the API roles, the auth admin role that inserts into auth.users, auth.users itself,
-- and auth.uid()/auth.jwt() reading request.jwt.claims the way PostgREST sets it.

create role anon nologin;
create role authenticated nologin;
-- Supabase Auth inserts sign-ups as its own role. It gets rights on auth.users only,
-- nothing on public.profiles, so a passing sign-up test proves the security definer
-- trigger (not the caller's privileges) creates the profile. Live behaviour is [U]
-- until the owner's first sign-up (migration "after running" checklist).
create role supabase_auth_admin nologin;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb
);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

grant usage on schema public, auth to anon, authenticated, supabase_auth_admin;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
grant select, insert, update, delete on auth.users to supabase_auth_admin;
