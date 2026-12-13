# Row-level security for `profiles` (for Garnet)

Sources (retrieved 2026-12-13):
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/auth/managing-user-data
- https://supabase.com/docs/guides/database/postgres/column-level-security
- https://supabase.com/docs/guides/api/securing-your-api

Owner's project settings (brief, 2026-12-13): Data API ON, **auto-grant (Automatically expose new tables) OFF**, auto-enable RLS ON.

## Policies

- Enable RLS on every table in an exposed schema. With RLS on and no policies, the API returns nothing.
- One policy per operation ("Postgres does not accept multiple operations in one `for` clause"). `select`/`delete` use `using`; `insert` uses `with check`; `update` both.
- "Always name the role a policy applies to, using the `to` clause."
- `auth.uid()` "returns `null` for any request whose JWT has no `sub` claim". Never add `or auth.uid() is null`.
- Performance: wrap as `(select auth.uid())` so Postgres runs it once as an initPlan.
- Restrictive policies: `as restrictive` (useful e.g. to require `aal2`).

## Grants (auto-grant OFF)

- With the setting off, new tables don't get Data API privileges, but **some remain**: tables keep `truncate`, `references`, `trigger`, `maintain`; sequences keep `update`; **new functions stay executable by `PUBLIC`** (Postgres default).
- Missing grant → PostgREST error `42501` with a hint naming the grant.
- So the migration must say exactly what each role gets, and also revoke what's left over:

```sql
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;        -- RLS still applies
-- no grant to anon; no insert/update/delete grant to authenticated
revoke execute on function public.handle_new_user() from public, anon, authenticated;
```

- "Adding policies doesn't remove [grants]", so revoke too.

## Column privileges

- Table-level and column-level privileges co-exist; revoking a column privilege doesn't remove a table-level one. To protect `role`, first revoke table-wide `update`, then (if ever needed) grant `update (col, ...)` on safe columns only.
- Supabase: "We do not recommend using column-level privileges for most users." Caveat: a role with column restrictions can't use `select *`.
- Our design: `authenticated` gets **no UPDATE at all** on `profiles` and there is no update policy, so `role` can't change. Belt and braces: a `check (role in ('user','super_admin'))`.

## Signup trigger

- Pattern from the docs: `security definer` function with `set search_path = ''`, schema-qualify everything, `after insert on auth.users for each row`.
- "If the trigger fails, it could block signups, so test your code thoroughly." A missing schema prefix → every sign-up fails with `Database error saving new user`.
- Don't insert profiles from the client: no insert policy means RLS rejects it.
- Never create a `security definer` function in an exposed schema (RLS page). The docs example puts `handle_new_user` in `public`; safer: put it in a private schema (e.g. `private`) or at least `revoke execute ... from public, anon, authenticated` **[design choice; a trigger function can't be called as an RPC with normal args anyway, U]**.
- The trigger ignores `raw_user_meta_data` for role: role is always the column default `'user'`.

## Metadata

- `raw_user_meta_data` (`user_metadata`) can be changed by the user: "not a good place to store authorization data".
- `raw_app_meta_data` (`app_metadata`) can't be changed by the user. We still keep the role in `profiles` so changes apply on the next request without waiting for a new JWT.

## At most one super_admin (Ruby R4)

```sql
create unique index profiles_one_super_admin on public.profiles (role) where role = 'super_admin';
```

A second promotion fails with unique violation `23505`.

## Owner promotion (once, in the Dashboard SQL editor)

**Not in the migration file** (Ruby R4). It lives in `docs/how-to-set-up-supabase-auth.md` Step 8, run after TOTP enrollment:

```sql
update public.profiles set role = 'super_admin'
where id = (select id from auth.users where email = '<your email>')
returning id, role;
```

Expect exactly 1 row. Runs as `postgres` (table owner; RLS doesn't apply to owners unless `force row level security`). Never through the app, the console or an agent proposal. Turn sign-ups off right after (R6).

## Views

On Postgres 15+, use `security_invoker = true` so a view obeys the table's RLS.

## Migration file

`supabase/migrations/20261213000000_profiles.sql`: header, one `begin; … commit;` transaction, pasteable into the SQL Editor as-is (no emulation), "after running" checklist. Tested by [`../examples/profiles-rls.test.mjs`](../examples/profiles-rls.test.mjs), which loads the test-only emulation [`../examples/profiles-rls.sql`](../examples/profiles-rls.sql) first.
