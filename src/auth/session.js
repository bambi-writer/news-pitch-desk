// Browser session interface (Garnet). Pearl's app and pages code against these exports only.
//   initAuth({navigate?, onSignedOut?})  → Promise<{signedIn:boolean}>
//   authFetch(url, init)                 → Promise<Response>   (same-origin /api/* only; adds the Bearer)
//   getRole()                            → Promise<{role:"user"|"super_admin"|null, needsTotp?:boolean, error?:string}>
//   signOut({everywhere})                → Promise<void>        (POST /api/auth/logout, then global sign-out)
//   getTwoStepStatus()                   → Promise<"on"|"off"|"unknown">   (same mfa.listFactors call as the setup screens)
//   getSignedInEmail()                   → Promise<string|null> (from the local session; display only)
//   navigate(path)                       → the navigation function in use
// Rules: the token goes only in the Authorization header of same-origin /api/* requests (never a URL, cookie,
// storage we own, log or console). The browser never calls getUser() in a loop (B17); getSession() is local.
// 401 → session-expired screen, return path kept in sessionStorage (B5 rules); 403 need_totp → code screen;
// 403 no_access → No access yet. Nothing here renders untrusted text as HTML.
import { getClient, hasPrimarySignIn } from "./client.js";
import { AUTH_PATHS, IDLE_WARN_MS } from "./config.js";
import { rememberReturnPath, isAuthPath } from "./paths.js";

let nav = (path) => { history.pushState(null, "", path); dispatchEvent(new PopStateEvent("popstate")); };
let onSignedOutHook = null;
let expiring = false;
let lastRequestAt = Date.now();
let idleTimer = null;
const listeners = new Set();

/** One-shot message for the next auth screen (e.g. "You were signed out. Log in to continue."). */
let flash = null;
export function setFlash(kind, text) { flash = { kind, text }; }
export function takeFlash() { const f = flash; flash = null; return f; }

export function navigate(path) { nav(path); }

export async function initAuth({ navigate: navFn, onSignedOut } = {}) {
  if (typeof navFn === "function") nav = navFn;
  if (typeof onSignedOut === "function") onSignedOutHook = onSignedOut;
  let client;
  try { client = getClient(); } catch { return { signedIn: false, error: "unavailable" }; }
  client.auth.onAuthStateChange((event) => {
    // Keep this callback synchronous (supabase-js advice); defer work.
    if (event === "PASSWORD_RECOVERY") setTimeout(() => nav(AUTH_PATHS.reset), 0);
    if (event === "SIGNED_OUT") setTimeout(() => {
      clearAppMemory();
      if (!isAuthPath(location.pathname)) { setFlash("info", "You were signed out. Log in to continue. (reason: signed_out_event)"); nav(AUTH_PATHS.login); }
    }, 0);
    for (const l of listeners) { try { l(event); } catch { /* ignore */ } }
  });
  const { data } = await client.auth.getSession();
  startIdleWatch();
  return { signedIn: !!data?.session };
}

/** Subscribe to auth events ("SIGNED_IN", "SIGNED_OUT", "TOKEN_REFRESHED", ...). Returns an unsubscribe function. */
export function onAuthEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); }

async function accessToken() {
  try { const { data } = await getClient().auth.getSession(); return data?.session?.access_token ?? null; }
  catch { return null; }
}

export async function getSignedInEmail() {
  try { const { data } = await getClient().auth.getSession(); return data?.session?.user?.email ?? null; } catch { return null; }
}

function clearAppMemory() {
  if (onSignedOutHook) { try { onSignedOutHook(); } catch { /* ignore */ } }
  try { dispatchEvent(new CustomEvent("npd:signed-out")); } catch { /* ignore */ }
}

const synthetic = (status, code) => new Response(JSON.stringify({ code }), { status, headers: { "content-type": "application/json" } });

/** Called on the first 401: stop, keep the page, clear the local session, show "You were signed out". No retry loop. */
export async function expireSession() {
  if (expiring) return;
  expiring = true;
  try {
    if (!isAuthPath(location.pathname)) rememberReturnPath(location.pathname + location.search);
    try { await getClient().auth.signOut({ scope: "local" }); } catch { /* still leave */ }
    clearAppMemory();
    nav(AUTH_PATHS.sessionExpired);
  } finally { setTimeout(() => { expiring = false; }, 1000); }
}

/**
 * fetch for our own API. `url` must be a same-origin path under /api/. Adds Authorization: Bearer <token>.
 * Never follows redirects off-site, never sends cookies. Returns the Response (also for 4xx/5xx) so pages show their states.
 */
export async function authFetch(url, init = {}, { redirectOnAuthError = true } = {}) {
  if (typeof url !== "string" || !url.startsWith("/api/") || url.startsWith("//")) throw new TypeError("authFetch: same-origin /api/ paths only");
  if (typeof navigator !== "undefined" && navigator.onLine === false) return synthetic(503, "offline");
  const token = await accessToken();
  if (!token) { if (redirectOnAuthError) await expireSession(); return synthetic(401, "sign_in_again"); }
  const headers = new Headers(init.headers ?? {});
  headers.set("authorization", `Bearer ${token}`);
  if (init.body !== undefined && !headers.has("content-type") && typeof init.body === "string") headers.set("content-type", "application/json");
  let res;
  try { res = await fetch(url, { ...init, headers, credentials: "omit", mode: "same-origin", redirect: "error", cache: "no-store" }); }
  catch { return synthetic(503, navigator.onLine === false ? "offline" : "unreachable"); }
  if (res.status < 400) lastRequestAt = Date.now(), hideIdleWarning();
  if (!redirectOnAuthError) return res;
  if (res.status === 401) { await expireSession(); return res; }
  if (res.status === 403) {
    let code = null;
    try { code = (await res.clone().json())?.code ?? null; } catch { /* not JSON */ }
    if (code === "need_totp") { rememberReturnPath(location.pathname + location.search); nav(await twoStepRoute()); }
    else if (code === "no_access") nav(AUTH_PATHS.noAccess);
  }
  return res;
}

// TEMPORARY DIAGNOSTIC (remove after login incident): /api/me adds a fixed reason word (and, for a server bug, the
// error class) to its 401 body. Keep only words that match these patterns; anything else is dropped.
const REASON_WORD = /^[a-z0-9_]{1,40}$/;
const CLASS_WORD = /^[A-Za-z]{1,40}$/;
export async function serverCause(res) {
  let b = null;
  try { b = await res.clone().json(); } catch { /* not JSON */ }
  const parts = ["server_401"];
  if (typeof b?.reason === "string" && REASON_WORD.test(b.reason)) {
    parts.push(b.reason);
    if (typeof b?.error === "string" && CLASS_WORD.test(b.error)) parts.push(b.error);
  }
  return parts.join(": ");
}

/** GET /api/me without side effects. */
export async function getRole() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { role: null, error: "offline" };
  // cause (diagnostic only, fixed words): "no_local_session" = supabase-js had no session, /api/me was never called;
  // "server_401" = our Function refused the token (its log line says why).
  if (!(await accessToken())) return { role: null, error: "signed_out", cause: "no_local_session" };
  const res = await authFetch("/api/me", { method: "GET" }, { redirectOnAuthError: false });
  if (res.status === 401) return { role: null, error: "signed_out", cause: await serverCause(res) };
  if (!res.ok) return { role: null, error: res.status === 503 ? "unavailable" : "error" };
  try {
    const b = await res.json();
    if (b?.role === "super_admin") return { role: "super_admin", needsTotp: b.needsTotp === true };
    if (b?.role === "user") return { role: "user" };
  } catch { /* fall through */ }
  return { role: null, error: "error" };
}

/** "on" if a verified TOTP factor exists. One network call (supabase-js reads /user); call once per screen. */
export async function getTwoStepStatus() {
  try {
    const { data, error } = await getClient().auth.mfa.listFactors();
    if (error || !data) return "unknown";
    return (data.totp ?? []).some((f) => f?.status === "verified") ? "on" : "off";
  } catch { return "unknown"; }
}

async function twoStepRoute() {
  return (await getTwoStepStatus()) === "off" ? AUTH_PATHS.twoStep : AUTH_PATHS.twoStepCode;
}

/**
 * Where to go after any successful sign-in step (password, Google callback, code entered). Fails closed.
 * Email-link sessions (no password/oauth amr) are not app sessions (owner default 2026-12-13): sign out locally, log in.
 */
export async function routeAfterSignIn({ takeReturn }) {
  const { data } = await getClient().auth.getSession();
  const token = data?.session?.access_token;
  if (!token) { console.warn("[auth] no session after sign-in"); return nav(AUTH_PATHS.login); }
  if (!hasPrimarySignIn(token)) {
    console.warn("[auth] sign-in method not accepted (no password/oauth amr)");
    try { await getClient().auth.signOut({ scope: "local" }); } catch { /* ignore */ }
    setFlash("info", "Email confirmed. Log in to continue.");
    return nav(AUTH_PATHS.login);
  }
  const r = await getRole();
  if (r.role === "user") return nav(AUTH_PATHS.noAccess);
  if (r.role === "super_admin" && r.needsTotp) return nav(await twoStepRoute());
  if (r.role === "super_admin") return nav(takeReturn());
  if (r.error === "signed_out") {
    console.warn(`[auth] signed out after sign-in: ${r.cause ?? "unknown"}`); // fixed words only, never a token or email
    // On-screen reason word (fixed words only, never a token or email) so the owner can read it without developer tools.
    const why = typeof r.cause === "string" && /^(no_local_session|server_401(: [a-z0-9_]{1,40}(: [A-Za-z]{1,40})?)?)$/.test(r.cause) ? ` (reason: ${r.cause})` : "";
    setFlash("info", `You were signed out. Log in to continue.${why}`);
    return nav(AUTH_PATHS.login);
  }
  return nav(AUTH_PATHS.accessError);
}

/**
 * Sign out. Always ends every session for this account (R2: global scope). {everywhere:true} also signs everyone
 * out of our Functions at once (server sets auth/not-before; needs super_admin with the code). Never throws.
 */
export async function signOut({ everywhere = false } = {}) {
  const token = await accessToken();
  if (token) {
    try {
      await fetch("/api/auth/logout", {
        method: "POST", credentials: "omit", mode: "same-origin", redirect: "error", cache: "no-store",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ everywhere: everywhere === true }),
      });
    } catch { /* offline: local sign-out below still happens */ }
  }
  try {
    const { error } = await getClient().auth.signOut({ scope: "global" });
    if (error) await getClient().auth.signOut({ scope: "local" });
  } catch { try { await getClient().auth.signOut({ scope: "local" }); } catch { /* ignore */ } }
  clearAppMemory();
  if (typeof navigator !== "undefined" && navigator.onLine === false) setFlash("info", "Signed out on this device.");
  nav(AUTH_PATHS.login);
}

// ---- idle warning (auth-screens §9): 2 minutes before the 30-minute server limit; never steals focus ----
let banner = null;
function startIdleWatch() {
  if (idleTimer || typeof window === "undefined") return;
  idleTimer = setInterval(async () => {
    if (isAuthPath(location.pathname)) return;
    if (Date.now() - lastRequestAt >= IDLE_WARN_MS) showIdleWarning();
  }, 15000);
  const activity = () => { if (banner && !banner.hidden) stayActive(); };
  addEventListener("pointerdown", activity, { passive: true });
  addEventListener("keydown", activity);
}
async function stayActive() { hideIdleWarning(); await getRole(); } // a request is what resets the server's idle clock
function showIdleWarning() {
  if (typeof document === "undefined") return;
  const main = document.querySelector("dialog[open], [role='dialog'], main");
  if (!main) return;
  if (!banner || !main.contains(banner)) {
    banner?.remove();
    banner = document.createElement("div");
    banner.className = "banner banner-warning";
    banner.setAttribute("role", "status");
    const p = document.createElement("p");
    p.textContent = "Signing out in 2 minutes for inactivity.";
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-secondary"; b.textContent = "Stay Signed In";
    b.addEventListener("click", stayActive);
    banner.append(p, b);
    main.prepend(banner);
  }
  banner.hidden = false;
}
function hideIdleWarning() { if (banner) banner.hidden = true; }

/** Tests only. */
export function _resetForTests() { expiring = false; flash = null; lastRequestAt = Date.now(); }
