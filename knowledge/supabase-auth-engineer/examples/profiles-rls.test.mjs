// Runs the REAL migration supabase/migrations/20261213000000_profiles.sql against PGlite
// (Postgres in WASM), after the test-only Supabase emulation in ./profiles-rls.sql.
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

const MIGRATION_URL = new URL("../../../supabase/migrations/20261213000000_profiles.sql", import.meta.url);
const EMULATION_URL = new URL("./profiles-rls.sql", import.meta.url);
const MIGRATION = await readFile(MIGRATION_URL, "utf8");
const EMULATION = await readFile(EMULATION_URL, "utf8");

// The owner's promotion statement, exactly as in docs/how-to-set-up-supabase-auth.md Step 8 (not in the migration).
const PROMOTE = `update public.profiles set role = 'super_admin'
where id = (select id from auth.users where email = $1)
returning id, role;`;

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
let db;

async function freshDb() {
  const d = new PGlite();
  await d.exec(EMULATION);
  return d;
}
// Run fn inside a transaction as `role` with the given JWT claims (like a PostgREST request).
async function asRole(role, claims, fn, d = db) {
  return d.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ?? {})]);
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}
const asUser = (sub, fn) => asRole("authenticated", { sub, role: "authenticated", aud: "authenticated" }, fn);
const asAnon = (fn) => asRole("anon", { role: "anon" }, fn);
// Sign-up the way Supabase Auth does it: an insert into auth.users by its own role, which has no rights on profiles.
const signUp = (id, email, meta = {}, d = db) =>
  asRole("supabase_auth_admin", {}, (tx) =>
    tx.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [id, email, JSON.stringify(meta)]), d);
const denied = (err) => err?.code === "42501" || /permission denied/i.test(String(err?.message));

before(async () => {
  if (!PGlite) return;
  db = await freshDb();
  await db.exec(MIGRATION); // the file exactly as the owner pastes it
  await signUp(ALICE, "alice@example.edu");
  // Bob tries to give himself super_admin through user metadata at sign-up.
  await signUp(BOB, "bob@example.edu", { role: "super_admin" });
});
after(async () => { await db?.close(); });

// --- the migration file itself ---
test("migration file is pasteable: one transaction, no emulation, no promotion statement", () => {
  const code = MIGRATION.replace(/--.*$/gm, "").trim(); // strip comments
  assert.match(code, /^begin;/i);
  assert.match(code, /commit;$/i);
  assert.equal((code.match(/\bbegin;/gi) ?? []).length, 1);
  assert.equal((code.match(/\bcommit;/gi) ?? []).length, 1);
  assert.doesNotMatch(code, /create\s+role|create\s+schema\s+auth\b|create\s+table\s+auth\./i);
  assert.doesNotMatch(code, /update\s+public\.profiles/i);
  assert.doesNotMatch(code, /sb_secret_|service_role/i);
});

// Split the file into top-level statements (respecting $$ bodies), so each is sent on its own. A single
// multi-statement exec is already atomic in Postgres, which would hide a missing begin/commit; sending
// statements one by one is the worst case, and only the explicit begin/commit makes it all-or-nothing.
function statements(sql) {
  const out = []; let cur = ""; let inBody = false;
  for (const line of sql.replace(/--.*$/gm, "").split("\n")) {
    if ((line.match(/\$\$/g) ?? []).length % 2 === 1) inBody = !inBody;
    cur += line + "\n";
    if (!inBody && /;\s*$/.test(line)) { if (cur.trim()) out.push(cur.trim()); cur = ""; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

test("transaction wrapper: a failure late in the file leaves nothing behind (statements sent one by one)", { skip }, async () => {
  const d = await freshDb();
  try {
    // Make the second-to-last statement (create trigger) fail: a trigger with that name already exists.
    await d.exec(`create function public.noop() returns trigger language plpgsql as $$ begin return new; end; $$;
      create trigger on_auth_user_created after insert on auth.users for each row execute function public.noop();`);
    const stmts = statements(MIGRATION);
    assert.ok(stmts.length >= 10);
    let err = null;
    for (const s of stmts) { try { await d.exec(s); } catch (e) { err = e; break; } }
    assert.match(String(err?.message), /already exists/);
    await d.exec("rollback"); // what happens when the script stops on the error
    const { rows } = await d.query(`select to_regclass('public.profiles') as t,
      to_regprocedure('private.handle_new_user()') as f,
      (select count(*)::int from pg_namespace where nspname = 'private') as s`);
    assert.deepEqual(rows, [{ t: null, f: null, s: 0 }]);
  } finally { await d.close(); }
});

// --- sign-up trigger ---
test("signup trigger (fired by the auth admin role) creates a profile with role 'user'; metadata ignored", { skip }, async () => {
  const { rows } = await db.query(`select id, role from public.profiles order by id`);
  assert.deepEqual(rows.map((r) => [r.id, r.role]), [[ALICE, "user"], [BOB, "user"]]);
});

test("the auth admin role itself cannot write profiles directly", { skip }, async () => {
  await assert.rejects(asRole("supabase_auth_admin", {}, (tx) => tx.query(`update public.profiles set role = 'super_admin'`)), denied);
});

// --- RLS ---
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

// --- owner promotion (how-to Step 8) and the one-super_admin index ---
test("a misspelt email promotes nobody (0 rows)", { skip }, async () => {
  const res = await db.query(PROMOTE, ["Alice@example.edu "]);
  assert.equal(res.rows.length, 0);
});

test("owner promotion (as postgres) returns exactly 1 row, and the user then sees super_admin", { skip }, async () => {
  const res = await db.query(PROMOTE, ["alice@example.edu"]);
  assert.deepEqual(res.rows, [{ id: ALICE, role: "super_admin" }]);
  const rows = await asUser(ALICE, async (tx) => (await tx.query(`select role from public.profiles`)).rows);
  assert.deepEqual(rows, [{ role: "super_admin" }]);
});

test("one-super_admin index rejects a second super_admin, even by the owner", { skip }, async () => {
  await assert.rejects(db.query(PROMOTE, ["bob@example.edu"]), (e) => e?.code === "23505" && /profiles_one_super_admin/.test(e.message));
  const { rows } = await db.query(`select count(*)::int as n from public.profiles where role = 'super_admin'`);
  assert.equal(rows[0].n, 1);
});

test("deleting the auth user cascades to the profile", { skip }, async () => {
  await db.query(`delete from auth.users where id = $1`, [BOB]);
  const { rows } = await db.query(`select count(*)::int as n from public.profiles where id = $1`, [BOB]);
  assert.equal(rows[0].n, 0);
});
