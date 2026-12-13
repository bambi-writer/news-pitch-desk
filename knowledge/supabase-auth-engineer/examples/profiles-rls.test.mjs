// Tests profiles-rls.sql against PGlite (Postgres in WASM) with a minimal Supabase emulation.
// Install once:  (cd knowledge/supabase-auth-engineer/examples && npm install)
// Run:           node --test knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs
// If PGlite is not installed, every test is skipped with a message.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

let PGlite = null;
try {
  ({ PGlite } = await import("@electric-sql/pglite"));
} catch {
  console.log("# PGlite not installed: run `npm install` in knowledge/supabase-auth-engineer/examples to run these tests");
}
const skip = PGlite ? false : "PGlite (@electric-sql/pglite) not installed";

// Just enough of Supabase: roles, auth schema, auth.users, auth.uid()/auth.jwt() reading request.jwt.claims
// the way PostgREST sets it. NOT part of the migration.
const SUPABASE_EMULATION = `
  create role anon nologin;
  create role authenticated nologin;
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
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
`;

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
let db;

// Run fn inside a transaction as `role` with the given JWT claims (like a PostgREST request).
async function asRole(role, claims, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ?? {})]);
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}
const asUser = (sub, fn) => asRole("authenticated", { sub, role: "authenticated", aud: "authenticated" }, fn);
const asAnon = (fn) => asRole("anon", { role: "anon" }, fn);
const denied = (err) => err?.code === "42501" || /permission denied/i.test(String(err?.message));

before(async () => {
  if (!PGlite) return;
  db = new PGlite();
  await db.exec(SUPABASE_EMULATION);
  await db.exec(await readFile(new URL("./profiles-rls.sql", import.meta.url), "utf8"));
  // Sign-ups (Supabase Auth inserts into auth.users as its own privileged role; here: postgres).
  await db.query(`insert into auth.users (id, email) values ($1, 'alice@example.edu')`, [ALICE]);
  // Bob tries to give himself super_admin through user metadata at sign-up.
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'bob@example.edu', '{"role":"super_admin"}')`, [BOB]);
});
after(async () => { await db?.close(); });

test("signup trigger creates a profile with role 'user' (metadata ignored)", { skip }, async () => {
  const { rows } = await db.query(`select id, role from public.profiles order by id`);
  assert.deepEqual(rows.map((r) => [r.id, r.role]), [[ALICE, "user"], [BOB, "user"]]);
});

test("a signed-in user reads only their own row", { skip }, async () => {
  const rows = await asUser(ALICE, async (tx) => (await tx.query(`select id, role from public.profiles`)).rows);
  assert.deepEqual(rows, [{ id: ALICE, role: "user" }]);
  const other = await asUser(ALICE, async (tx) => (await tx.query(`select * from public.profiles where id = $1`, [BOB])).rows);
  assert.equal(other.length, 0);
});

test("a token without sub (auth.uid() null) reads nothing", { skip }, async () => {
  const rows = await asRole("authenticated", { role: "authenticated" }, async (tx) => (await tx.query(`select * from public.profiles`)).rows);
  assert.equal(rows.length, 0);
});

test("anon reads nothing (no grant at all)", { skip }, async () => {
  await assert.rejects(asAnon((tx) => tx.query(`select * from public.profiles`)), denied);
});

test("a user cannot update their role", { skip }, async () => {
  await assert.rejects(
    asUser(ALICE, (tx) => tx.query(`update public.profiles set role = 'super_admin' where id = $1`, [ALICE])),
    denied,
  );
});

test("a user cannot insert or delete profiles", { skip }, async () => {
  const CAROL = "33333333-3333-4333-8333-333333333333";
  await assert.rejects(asUser(CAROL, (tx) => tx.query(`insert into public.profiles (id, role) values ($1, 'super_admin')`, [CAROL])), denied);
  await assert.rejects(asUser(ALICE, (tx) => tx.query(`delete from public.profiles where id = $1`, [ALICE])), denied);
});

test("a user cannot call the security-definer trigger function or see schema private", { skip }, async () => {
  await assert.rejects(asUser(ALICE, (tx) => tx.query(`select private.handle_new_user()`)), denied);
});

test("defence in depth: even an accidental UPDATE grant changes 0 rows (no update policy)", { skip }, async () => {
  await db.exec(`grant update on table public.profiles to authenticated`);
  try {
    const res = await asUser(ALICE, (tx) => tx.query(`update public.profiles set role = 'super_admin' where id = $1`, [ALICE]));
    assert.equal(res.affectedRows, 0);
  } finally {
    await db.exec(`revoke update on table public.profiles from authenticated`);
  }
  const { rows } = await db.query(`select role from public.profiles where id = $1`, [ALICE]);
  assert.equal(rows[0].role, "user");
});

test("grants are explicit: authenticated has SELECT only, anon has nothing", { skip }, async () => {
  const { rows } = await db.query(`
    select grantee, privilege_type from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon', 'authenticated')
    order by grantee, privilege_type`);
  assert.deepEqual(rows, [{ grantee: "authenticated", privilege_type: "SELECT" }]);
});

test("role check rejects unknown values", { skip }, async () => {
  await assert.rejects(db.query(`update public.profiles set role = 'admin' where id = $1`, [ALICE]), /check constraint/);
});

test("owner promotion SQL works as the table owner (postgres), and the user then sees super_admin", { skip }, async () => {
  const res = await db.query(`update public.profiles set role = 'super_admin'
    where id = (select id from auth.users where email = 'alice@example.edu')`);
  assert.equal(res.affectedRows, 1);
  const rows = await asUser(ALICE, async (tx) => (await tx.query(`select role from public.profiles`)).rows);
  assert.deepEqual(rows, [{ role: "super_admin" }]);
});

test("deleting the auth user cascades to the profile", { skip }, async () => {
  await db.query(`delete from auth.users where id = $1`, [BOB]);
  const { rows } = await db.query(`select count(*)::int as n from public.profiles where id = $1`, [BOB]);
  assert.equal(rows[0].n, 0);
});
