// signInAs: put a mock-minted Supabase session into localStorage before the app loads.
// Tokens come from tests/mocks/supabase.mjs (Garnet) mintToken({sub, sessionId, aal, amr, role}).
// The browser's supabase-js reads key `sb-<ref>-auth-token`. All values are fake.
import { SUPABASE_REF } from "../playwright.config.mjs";

export const TEST_USERS = {
  super_admin: { sub: "00000000-0000-4000-8000-000000000001", role: "super_admin" },
  user: { sub: "00000000-0000-4000-8000-000000000002", role: "user" },
};

async function getMint() {
  try {
    const mod = await import(new URL("../../mocks/supabase.mjs", import.meta.url).href);
    if (typeof mod.mintToken === "function") return mod.mintToken;
  } catch (err) { if (err?.code !== "ERR_MODULE_NOT_FOUND") throw err; }
  return null;
}

// opts: {role: "super_admin"|"user", aal: "aal1"|"aal2", sessionId?, amr?}
export async function signInAs(pageOrContext, { role = "super_admin", aal = "aal2", sessionId, amr } = {}) {
  const mint = await getMint();
  if (!mint) throw new Error("tests/mocks/supabase.mjs (Garnet) not present yet: signInAs needs mintToken");
  const u = TEST_USERS[role] ?? TEST_USERS.user;
  const sid = sessionId ?? crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const methods = amr ?? (aal === "aal2" ? [{ method: "password", timestamp: now }, { method: "totp", timestamp: now }] : [{ method: "password", timestamp: now }]);
  const access = await mint({ sub: u.sub, sessionId: sid, aal, amr: methods, role: u.role });
  const session = {
    access_token: access, refresh_token: "test-refresh-not-real", token_type: "bearer",
    expires_in: 3600, expires_at: now + 3600,
    user: { id: u.sub, aud: "authenticated", role: "authenticated", email: `${role}@example.edu`, app_metadata: {}, user_metadata: {} },
  };
  const key = `sb-${SUPABASE_REF}-auth-token`;
  await pageOrContext.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch {} }, [key, JSON.stringify(session)]);
  return { token: access, sessionId: sid, userId: u.sub };
}
