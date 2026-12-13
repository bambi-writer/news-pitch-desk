// Pre-build check (B7). Fails the build if SUPABASE_URL (env) differs from the connect-src origin in netlify.toml.
// Prints variable NAMES only, never values. No env dump.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function tomlConnectOrigin(tomlText) {
  const m = /Content-Security-Policy\s*=\s*"([^"]*)"/.exec(tomlText);
  if (!m) return null;
  const c = /connect-src([^;]*)/.exec(m[1]);
  const o = c && c[1].split(/\s+/).find((t) => /^https:\/\//.test(t));
  return o ?? null;
}

export function checkSupabaseUrl(env, tomlText) {
  const connect = tomlConnectOrigin(tomlText);
  if (!connect) return { ok: false, reason: "netlify.toml CSP has no https connect-src origin" };
  const onNetlify = env.NETLIFY === "true"; // set by Netlify's build; a failed build keeps the last good deploy live
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (key && (key === "sb_publishable_test" || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) && onNetlify) return { ok: false, reason: "SUPABASE_PUBLISHABLE_KEY must be a real publishable key (sb_publishable_..., not the test value), never a secret or service key" };
  if (onNetlify && !key) return { ok: false, reason: "SUPABASE_PUBLISHABLE_KEY is not set in Netlify; set it before deploying" };
  const raw = env.SUPABASE_URL;
  if (!raw && onNetlify) return { ok: false, reason: "SUPABASE_URL is not set in Netlify; set it before deploying" };
  if (!raw) return { ok: true, warn: "SUPABASE_URL is not set; the build will use the toml origin and sign-in will not work until it is set" };
  let u;
  try { u = new URL(raw); } catch { return { ok: false, reason: "SUPABASE_URL is not a valid URL" }; }
  if (u.protocol !== "https:") return { ok: false, reason: "SUPABASE_URL must be https" };
  if (u.origin !== connect) return { ok: false, reason: "SUPABASE_URL does not match the connect-src origin in netlify.toml (update one of them)" };
  return { ok: true };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = checkSupabaseUrl(process.env, readFileSync(path.join(root, "netlify.toml"), "utf8"));
  if (r.warn) console.warn("check-build-env: " + r.warn);
  if (!r.ok) { console.error("check-build-env: " + r.reason); process.exit(1); }
  console.log("check-build-env: ok");
}
