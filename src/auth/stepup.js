// Approve step-up in the browser (Garnet). Pearl's Approve sheet calls:
//   const token = await stepUp(proposalId, code)   // then POST approve with {proposalId, contentHash, stepUpToken: token}
// TOTP only (R1): mfa.challengeAndVerify with the owner's verified factor → fresh aal2 token with a new totp amr
// → POST /api/auth/step-up {proposalId}. The code never goes to our server; the token is never stored.
// Errors are StepUpError with .code and .message (exact copy from docs/auth-screens.md §10a):
//   no_factor | invalid_code_format | wrong_code | rate_limited | needs_fresh_login | signed_out | console_off |
//   not_pending | expired | monthly_limit | offline | unavailable
// consoleSwitch(enabled, code?) (Ruby L2, Wave 4 G3-1): turning the console OFF is one call; turning it ON needs
// the same fresh TOTP as Approve. getConsoleSwitch() reads the current state for the More/Settings toggle.
import { getClient } from "./client.js";
import { expireSession } from "./session.js";

export const STEP_UP_MESSAGES = Object.freeze({
  no_factor: "Approve needs two-step login. Set up an authenticator app first.",
  invalid_code_format: "Enter the 6-digit code from your authenticator app.",
  wrong_code: "That code didn't work. Enter the current code from your app.",
  rate_limited: "Too many tries. Wait a minute, then try again.",
  needs_fresh_login: "For your security, log out and log in again, then approve.",
  signed_out: "You were signed out. Log in to continue.",
  console_off: "The Agent Console is turned off.",
  not_pending: "This change is no longer waiting for approval. Reload to see its status.",
  expired: "This request expired. Ask the agent again.",
  monthly_limit: "Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st.",
  bad_request: "That request wasn't valid. Nothing was changed.",
  offline: "You're offline. Connect to approve.",
  unavailable: "Can't reach sign-in right now. Try again in a few minutes.",
});

export class StepUpError extends Error {
  constructor(code) { super(STEP_UP_MESSAGES[code] ?? STEP_UP_MESSAGES.unavailable); this.name = "StepUpError"; this.code = code in STEP_UP_MESSAGES ? code : "unavailable"; }
}

const PROPOSAL_ID = /^p_[A-Za-z0-9_-]{20}$/;

/** Verified TOTP factor id, or null. */
export async function verifiedTotpFactorId(client = getClient()) {
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) throw new StepUpError(error.status === 429 ? "rate_limited" : "unavailable");
  return (data?.totp ?? []).find((f) => f?.status === "verified")?.id ?? null;
}

/** Fresh TOTP: challengeAndVerify with the verified factor, then the new aal2 access token. Throws StepUpError. */
async function freshTotpToken(code, client) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new StepUpError("offline");
  const digits = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(digits)) throw new StepUpError("invalid_code_format");
  const factorId = await verifiedTotpFactorId(client);
  if (!factorId) throw new StepUpError("no_factor");
  let verify;
  try { verify = await client.auth.mfa.challengeAndVerify({ factorId, code: digits }); }
  catch { throw new StepUpError("unavailable"); }
  if (verify?.error) throw new StepUpError(verify.error.status === 429 ? "rate_limited" : (verify.error.status ?? 400) >= 500 ? "unavailable" : "wrong_code");
  return currentToken(client);
}

async function currentToken(client) {
  const { data } = await client.auth.getSession(); // supabase-js saved the (new aal2) session
  const token = data?.session?.access_token;
  if (!token) { await expireSession(); throw new StepUpError("signed_out"); }
  return token;
}

/** POST/GET one of our /api/auth routes with the given bearer token. Never sends the code, never follows redirects. */
async function callAuthRoute(fetchImpl, path, token, method, body) {
  const headers = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  try {
    return await fetchImpl(path, { method, credentials: "omit", mode: "same-origin", redirect: "error", cache: "no-store", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new StepUpError("unavailable"); }
}

/** Map a refused /api/auth/* answer to a StepUpError (explicit table; unknown answers fail closed as "unavailable"). */
async function refusal(res) {
  let bodyCode = null;
  try { bodyCode = (await res.json())?.code ?? null; } catch { /* ignore */ }
  if (res.status === 401) { await expireSession(); return new StepUpError("signed_out"); }
  if (res.status === 403 && bodyCode === "stale_totp") return new StepUpError("needs_fresh_login"); // R1 [U]: re-verify kept the old amr time
  if (res.status === 403 && bodyCode === "need_totp") return new StepUpError("wrong_code");
  if (res.status === 429 && bodyCode === "monthly_limit") return new StepUpError("monthly_limit");
  if (res.status === 429) return new StepUpError("rate_limited");
  if (res.status === 503 && bodyCode === "console_off") return new StepUpError("console_off");
  if (res.status === 410) return new StepUpError("expired");
  if (res.status === 404 || res.status === 409) return new StepUpError("not_pending");
  if (res.status === 400) return new StepUpError("bad_request");
  return new StepUpError("unavailable");
}

/** @returns {Promise<string>} the single-use step-up token (≤ 5 min, bound to this session, proposal and content). */
export async function stepUp(proposalId, code, { client = getClient(), fetchImpl = globalThis.fetch } = {}) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new StepUpError("offline");
  if (typeof proposalId !== "string" || !PROPOSAL_ID.test(proposalId)) throw new StepUpError("not_pending");
  const token = await freshTotpToken(code, client);
  const res = await callAuthRoute(fetchImpl, "/api/auth/step-up", token, "POST", { proposalId });
  if (res.ok) {
    const b = await res.json().catch(() => null);
    if (typeof b?.stepUpToken === "string") return b.stepUpToken;
    throw new StepUpError("unavailable");
  }
  throw await refusal(res);
}

/**
 * Agent Console on/off switch (super_admin at aal2). `consoleSwitch(false)` turns it off at once (no code).
 * `consoleSwitch(true, code)` needs the current 6-digit code (fresh TOTP, same rules and errors as stepUp).
 * @returns {Promise<{enabled: boolean, effective: boolean}>} effective is false while CONSOLE_ENABLED isn't "true" in Netlify.
 */
export async function consoleSwitch(enabled, code, { client = getClient(), fetchImpl = globalThis.fetch } = {}) {
  if (typeof enabled !== "boolean") throw new StepUpError("bad_request");
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new StepUpError("offline");
  const token = enabled ? await freshTotpToken(code, client) : await currentToken(client);
  const res = await callAuthRoute(fetchImpl, "/api/auth/console-switch", token, "POST", { enabled });
  if (res.ok) {
    const b = await res.json().catch(() => null);
    if (typeof b?.enabled === "boolean") return { enabled: b.enabled, effective: b.effective === true };
    throw new StepUpError("unavailable");
  }
  throw await refusal(res);
}

/** Current switch state for the toggle: {enabled (Blobs flag), effective (flag AND CONSOLE_ENABLED), envEnabled}. */
export async function getConsoleSwitch({ client = getClient(), fetchImpl = globalThis.fetch } = {}) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new StepUpError("offline");
  const token = await currentToken(client);
  const res = await callAuthRoute(fetchImpl, "/api/auth/console-switch", token, "GET");
  if (res.ok) {
    const b = await res.json().catch(() => null);
    if (typeof b?.enabled === "boolean") return { enabled: b.enabled, effective: b.effective === true, envEnabled: b.envEnabled === true };
    throw new StepUpError("unavailable");
  }
  throw await refusal(res);
}
