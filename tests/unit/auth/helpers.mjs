// Shared fixtures for tests/unit/auth/*.test.mjs (Garnet). Not a test file. No network: fetch is routed
// in-process to tests/mocks/supabase.mjs, Blobs is tests/helpers/fake-blobs.mjs, the clock is fake.
import { handle, mintToken, MOCK_SUPABASE_URL } from "../../mocks/supabase.mjs";
import { fakeStore } from "../../helpers/fake-blobs.mjs";

export const ORIGIN = "https://news-pitch-desk.netlify.app"; // production placeholder [U]
export const BASE = "http://mock.test/supabase";
export const ADMIN = "00000000-0000-4000-8000-000000000001";
export const USER = "00000000-0000-4000-8000-000000000002";
export const SECRET = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"; // fake, as tests/mocks/dev.env

/**
 * setup({override}) → {deps, store, state, calls, clock, token(), request(), spyStore}
 * override(path, req) may return a Response to replace the mock for that call.
 * The fake clock starts at real "now" and only moves forward, so the mock's own exp checks agree.
 */
export function setup({ override = null, start = Date.now() } = {}) {
  const state = {};
  let t = start;
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const inner = new URL(u);
    inner.pathname = u.pathname.replace(/^\/supabase/, "");
    calls.push(inner.pathname);
    const r = new Request(inner, { method: init.method ?? "GET", headers: init.headers });
    if (override) { const o = await override(inner.pathname, r, u); if (o) return o; }
    return (await handle(r, inner, state)) ?? new Response("{}", { status: 404 });
  };
  const deps = { supabaseUrl: MOCK_SUPABASE_URL, supabaseBase: BASE, publishableKey: "sb_publishable_test", allowedOrigin: ORIGIN, fetchImpl, now: () => t, sessionSecret: SECRET };
  const inner = fakeStore();
  const writes = [];
  const store = {
    async getWithMetadata(k, o) { return inner.getWithMetadata(k, o); },
    async setJSON(k, v, o) { writes.push({ key: k, value: structuredClone(v), opts: o }); return inner.setJSON(k, v, o); },
  };
  const clock = { get ms() { return t; }, get sec() { return Math.floor(t / 1000); }, advance(ms) { t += ms; } };
  const token = ({ sub = ADMIN, role = sub === ADMIN ? "super_admin" : "user", aal = "aal2", amr, sessionId, claims, header, exp, iat } = {}) => {
    const now = clock.sec;
    const a = amr ?? (aal === "aal2" ? [{ method: "totp", timestamp: now }, { method: "password", timestamp: now }] : [{ method: "password", timestamp: now }]);
    return mintToken({ sub, role, aal, amr: a, sessionId: sessionId ?? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", now, claims, header, exp, iat });
  };
  return { deps, store, inner, writes, state, calls, clock, token };
}

export function request(token, { method = "GET", site = "same-origin", origin = null, headers = {}, url = `${ORIGIN}/api/stories` } = {}) {
  const h = new Headers(headers);
  if (token !== null && token !== undefined) h.set("authorization", `Bearer ${token}`);
  if (site !== null) h.set("sec-fetch-site", site);
  if (origin !== null) h.set("origin", origin);
  return new Request(url, { method, headers: h, body: method === "GET" || method === "HEAD" ? undefined : "{}" });
}

/** Run fn, expect an AuthFailure; return it. */
export async function refused(fn) {
  try { await fn(); } catch (e) { if (e?.name === "AuthFailure") return e; throw e; }
  throw new Error("expected AuthFailure, request was allowed");
}
