// supabase-js client (Garnet). PKCE flow, default localStorage persistence (Ruby R2, safe only with the strict CSP),
// we exchange the code ourselves on /auth/callback (detectSessionInUrl false). Publishable key only.
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

let client = null;

export function getClient() {
  if (client) return client;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL) || !SUPABASE_PUBLISHABLE_KEY || /^sb_secret_/i.test(SUPABASE_PUBLISHABLE_KEY)) {
    throw new Error("auth-misconfigured");
  }
  client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { flowType: "pkce", detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
  });
  return client;
}

/** Tests only: inject a fake client. */
export function setClientForTests(fake) { client = fake; }

/** UI hint only (never authority): decode the access token payload to read amr/aal. The server re-verifies everything. */
export function readTokenHint(accessToken) {
  try {
    const p = String(accessToken).split(".")[1];
    const json = atob(p.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(p.length / 4) * 4, "="));
    const c = JSON.parse(json);
    return { aal: c.aal === "aal2" ? "aal2" : "aal1", amr: Array.isArray(c.amr) ? c.amr : [] };
  } catch { return { aal: "aal1", amr: [] }; }
}

/** Same rule as the server's PRIMARY_METHODS (docs/11 §6): only password or Google sign-ins start an app session. */
export function hasPrimarySignIn(accessToken) {
  return readTokenHint(accessToken).amr.some((e) => e && (e.method === "password" || e.method === "oauth"));
}
