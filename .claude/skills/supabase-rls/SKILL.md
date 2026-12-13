---
name: supabase-rls
description: "Supabase profiles table and row-level security rules for roles: trigger, policies, grants, testing with PGlite. Use when writing or reviewing SQL migrations under supabase/."
user-invocable: false
---

# Supabase RLS for profiles

- **Table:** `public.profiles(id uuid primary key references auth.users on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), ...)`. RLS enabled (the project auto-enables it; still write `enable row level security`).
- **Profile trigger:** `security definer` function on `auth.users` insert, with a **fixed `search_path`** (empty, schema-qualified names). It is the only way rows are created: no INSERT or DELETE policy.
- **Select-own policy:** `for select to authenticated using ((select auth.uid()) = id)`. The `select` wrapper lets Postgres cache the call.
- **Role cannot change:** no UPDATE policy, and `revoke update` on the table (or at least the `role` column) from `anon` and `authenticated`. Promotion to `super_admin` is one SQL statement run by the owner in the dashboard.
- **Explicit GRANTs:** the project has auto-grant API access to new tables **off**, so every migration grants exactly what is needed (for example `grant select on public.profiles to authenticated`) and nothing to `anon`.
- **Never** use `user_metadata` in a policy or role check (users can edit it). Never expose the secret key to bypass RLS.
- **Test with PGlite** (in-process Postgres): simulate `anon` and `authenticated` with the JWT claims; prove a user reads only their own row, cannot read others, cannot update `role`, cannot insert or delete, and that the trigger creates a `user` profile. See `knowledge/supabase-auth-engineer/examples/profiles-rls.sql` and `profiles-rls.test.mjs`.
- Migrations live in `supabase/` (console deny list). The owner runs them; Ruby reviews first.
