// Return-path rules (Ruby B5) and where we keep the return path (sessionStorage, never a query string).
import { AUTH_PATHS } from "./config.js";

const KEY = "npd.returnTo";
const AUTH_PREFIXES = ["/login", "/signup", "/forgot", "/reset", "/auth/", "/no-access", "/session-expired", "/access-check", "/two-step"];

/**
 * A same-origin relative path or null. Must start with exactly one "/" (not "//" or "/\"), resolve to our
 * own origin, contain no control characters or backslashes, be ≤ 512 chars, and not be an auth screen.
 */
export function safeReturnPath(p, origin = globalThis.location?.origin) {
  if (typeof p !== "string" || typeof origin !== "string" || p.length === 0 || p.length > 512) return null;
  if (!p.startsWith("/") || p.startsWith("//") || p.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(p)) return null;
  let u;
  try { u = new URL(p, origin); } catch { return null; }
  if (u.origin !== origin) return null;
  const path = u.pathname + u.search + u.hash;
  if (AUTH_PREFIXES.some((a) => u.pathname === a || u.pathname.startsWith(a.endsWith("/") ? a : `${a}/`) || u.pathname === a.replace(/\/$/, ""))) return null;
  return path;
}

export function rememberReturnPath(p) {
  const safe = safeReturnPath(p);
  try { if (safe) sessionStorage.setItem(KEY, safe); } catch { /* private mode: in-memory only */ }
  memory = safe ?? memory;
}
let memory = null;

/** Read and clear. Falls back to "/" (Today). */
export function takeReturnPath() {
  let v = null;
  try { v = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  const safe = safeReturnPath(v ?? memory ?? "");
  memory = null;
  return safe ?? "/";
}

export function isAuthPath(pathname) {
  return Object.values(AUTH_PATHS).some((a) => pathname === a) || pathname.startsWith("/auth/") || pathname.startsWith("/two-step");
}
