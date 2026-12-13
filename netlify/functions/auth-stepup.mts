// Garnet. Three routes (POST; console-switch also GET), one function, Netlify rate-limit rule 1 (~10/min/IP; doc 11 §8, A13):
//   POST /api/auth/step-up         {proposalId}       → {stepUpToken, expiresAt}   (doc 11 §3f, doc 07 §3.4)
//   POST /api/auth/logout          {everywhere?:bool}  → {ok:true}                   (doc 07 §3.6)
//   POST /api/auth/console-switch  {enabled:bool}      → {enabled, effective}        (Ruby L2: off is one click; on needs a fresh TOTP)
//   GET  /api/auth/console-switch                      → {enabled, effective, envEnabled}   (toggle state; super_admin, aal2)
// [U] whether one rateLimit on a multi-path function covers every path; fallback per doc 11 §8 is one path
// with an action enum. Flint confirms on a deploy.
//
// step-up order: origin → bearer → verify → session → role super_admin → aal2 → getUser (requireAuth, highRisk)
//   → kill switch → body → fresh TOTP (≤ 5 min; refusals count, 5 end the session; 403 stale_totp, Ruby L2)
//   → proposal pending + < 24 h (Topaz proposalForStepUp; contentHash from the STORED proposal)
//   → mint single-use token → audit → markSeen.
// logout: steps 1-4 + getUser only (need "session", Ruby L4); not blocked by the kill switch; writes the ended
//   tombstone. {everywhere:true} additionally needs super_admin + aal2 (full checks, no step-up token; main-session
//   ruling Q4) and sets auth/not-before = now. A getUser refusal (already signed out) still tombstones and answers 200.
// Never logs tokens, codes, bodies or emails.
import { getStore } from "@netlify/blobs";
import { requireAuth, authFailureResponse, endSession, setNotBefore, AuthFailure, ipHash } from "./_lib/supabase-auth.mts";
import type { AuthResult, AuthDeps } from "./_lib/supabase-auth.mts";
import { requireFreshTotp, issueStepUp } from "./_lib/stepup.mts";
import { writeAudit, authAuditSink } from "./_lib/audit.mts";
import { json, errorResponse, methodNotAllowed, requestIdOf, readJsonBody } from "./_lib/http.mts";
import { proposalForStepUp, consoleEnabled, KILL_SWITCH_KEY, PROPOSAL_ID_RE } from "./_lib/proposals.mts";

export const config = {
  path: ["/api/auth/step-up", "/api/auth/logout", "/api/auth/console-switch"],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

type Store = any;
export type Deps = {
  sessions?: Store; proposals?: Store; audit?: Store;
  env?: Record<string, string | undefined>;
  authDeps?: AuthDeps; now?: () => number;
};

function envOf(): Record<string, string | undefined> {
  const g = (n: string) => { const v = (globalThis as any).Netlify?.env?.get?.(n); return typeof v === "string" ? v : process.env[n]; };
  return { CONSOLE_ENABLED: g("CONSOLE_ENABLED") ?? process.env.CONSOLE_ENABLED, SESSION_SECRET: g("SESSION_SECRET") ?? process.env.SESSION_SECRET };
}

/**
 * proposalForStepUp refusal reason → [HTTP status, public code] (explicit table, Wave 4 G3-4; Topaz G3-2 adds
 * cap-full and refused). Browser mapping in src/auth/stepup.js: 404/409 → not_pending, 410 → expired,
 * 429 monthly_limit → monthly_limit. Any reason not listed answers as not-pending (409).
 */
export const STEP_UP_REFUSALS: Readonly<Record<string, readonly [number, string]>> = Object.freeze({
  "not-found": [404, "not_found"],
  "not-pending": [409, "not_pending"],
  "expired": [410, "expired"],
  "cap-full": [429, "monthly_limit"],
  "refused": [409, "refused"],
});

export function makeHandler(deps: Deps = {}) {
  return async (req: Request, context: any): Promise<Response> => {
    const requestId = requestIdOf(context);
    const now = deps.now ?? Date.now;
    const env = deps.env ?? envOf();
    let sessions: Store, proposals: Store, audit: Store;
    try {
      sessions = deps.sessions ?? getStore({ name: "sessions", consistency: "strong" });
      proposals = deps.proposals ?? getStore({ name: "proposals", consistency: "strong" });
      audit = deps.audit ?? getStore({ name: "audit" });
    } catch { return errorResponse(503, "unavailable", { requestId }); }
    const route = new URL(req.url).pathname.replace(/\/+$/, "");
    const ipH = ipHash(typeof context?.ip === "string" ? context.ip : null, env.SESSION_SECRET);
    const fail = (e: unknown) => authFailureResponse(e, requestId);

    if (route === "/api/auth/logout") {
      let auth: AuthResult;
      try {
        auth = await requireAuth(req, context, { need: "session", highRisk: true, store: sessions, deps: deps.authDeps,
          audit: authAuditSink(audit, { route: "logout" }) });
      } catch (e) {
        // A session Supabase already revoked still gets our tombstone (REV-9), if the token itself was valid.
        if (e instanceof AuthFailure && e.reason === "session_revoked") return logoutRevoked(req, sessions, audit, ipH, now, requestId, deps.authDeps);
        return fail(e);
      }
      if (req.method !== "POST") return methodNotAllowed(["POST"], requestId);
      const body = await readJsonBody(req, 1024);
      const everywhere = body.ok && typeof body.value === "object" && body.value !== null && (body.value as any).everywhere === true;
      if (everywhere) {
        // Full checks: super_admin at aal2 with getUser (Q4). Re-run the gate with the stricter need.
        try {
          // getUser already ran in the first pass; this pass adds the role read + aal2.
          await requireAuth(req, context, { need: "super_admin", store: sessions, deps: deps.authDeps });
          await setNotBefore(sessions, now());
        } catch (e) { return fail(e); }
      }
      const ended = await endSession(sessions, auth.sessionId, auth.userId, everywhere ? "sign-out-everyone" : "logout", now());
      await writeAudit(audit, { event: "logout", outcome: ended ? "ok" : "store-failed", reason: everywhere ? "everywhere" : undefined,
        actor: { userId: auth.userId, role: auth.role }, sessionId: auth.sessionId, ipHash: ipH ?? undefined }, now());
      if (!ended) return errorResponse(503, "unavailable", { requestId });
      return json(200, { ok: true, everywhere });
    }

    if (route === "/api/auth/step-up") {
      let auth: AuthResult;
      try {
        auth = await requireAuth(req, context, { need: "super_admin", highRisk: true, store: sessions, deps: deps.authDeps,
          audit: authAuditSink(audit, { route: "step-up", consoleRoute: true }) });
      } catch (e) { return fail(e); }
      if (req.method !== "POST") return methodNotAllowed(["POST"], requestId);
      const actor = { userId: auth.userId, role: auth.role };
      const log = (outcome: string, extra: Record<string, unknown> = {}) => writeAudit(audit, {
        event: "step-up", outcome, actor, sessionId: auth.sessionId, ipHash: ipH ?? undefined, mfaVerifiedFactors: auth.verifiedFactorCount, ...extra,
      }, now());
      if (!(await consoleEnabled(env, sessions))) { await log("refused", { reason: "console-off" }); return errorResponse(503, "console_off", { requestId, message: "The Agent Console is turned off." }); }
      const body = await readJsonBody(req, 1024);
      const proposalId = body.ok && typeof body.value === "object" && body.value !== null ? (body.value as any).proposalId : undefined;
      if (typeof proposalId !== "string" || !PROPOSAL_ID_RE.test(proposalId)) { await log("refused", { reason: "bad-request" }); return errorResponse(400, "bad_request", { requestId }); }
      try { await requireFreshTotp({ auth, store: sessions, nowMs: now() }); }
      catch (e) { await log("refused", { proposalId, reason: e instanceof AuthFailure ? e.reason : "error" }); return fail(e); }
      let p;
      try { p = await proposalForStepUp(proposals, proposalId, now(), { counters: sessions }); } // cap-full / refused reach STEP_UP_REFUSALS
      catch { return errorResponse(503, "unavailable", { requestId }); }
      if (!p.ok) {
        const reason = String(p.reason);
        await log("refused", { proposalId, reason });
        const [status, code] = STEP_UP_REFUSALS[reason] ?? STEP_UP_REFUSALS["not-pending"]; // unknown reason: fail closed
        return errorResponse(status, code, { requestId });
      }
      let minted;
      try { minted = await issueStepUp({ userId: auth.userId, sessionId: auth.sessionId, proposalId, contentHash: p.contentHash, store: sessions, nowMs: now() }); }
      catch (e) { return fail(e); }
      await log("ok", { proposalId, contentHash: p.contentHash });
      await auth.markSeen();
      return json(200, { stepUpToken: minted.token, expiresAt: minted.expiresAt });
    }

    if (route === "/api/auth/console-switch") {
      let auth: AuthResult;
      try {
        // R5-1: the read-only GET needs super_admin + aal2 but no getUser(); every other method stays high-risk.
        auth = await requireAuth(req, context, { need: "super_admin", highRisk: req.method !== "GET", store: sessions, deps: deps.authDeps,
          audit: authAuditSink(audit, { route: "console-switch", consoleRoute: true }) });
      } catch (e) { return fail(e); }
      if (req.method === "GET") {
        // Toggle state for the More/Settings row. Read-only; no fresh code needed.
        let flag: boolean;
        try {
          const cur = await sessions.getWithMetadata(KILL_SWITCH_KEY, { type: "json", consistency: "strong" });
          flag = cur ? cur.data?.enabled === true : true; // same rule as consoleEnabled (T3-7): no flag = on, malformed = off
        } catch { return errorResponse(503, "unavailable", { requestId }); }
        await auth.markSeen();
        return json(200, { enabled: flag, effective: await consoleEnabled(env, sessions), envEnabled: env.CONSOLE_ENABLED === "true" });
      }
      if (req.method !== "POST") return methodNotAllowed(["GET", "POST"], requestId);
      const body = await readJsonBody(req, 1024);
      const enabled = body.ok && typeof body.value === "object" && body.value !== null ? (body.value as any).enabled : undefined;
      if (typeof enabled !== "boolean") return errorResponse(400, "bad_request", { requestId });
      const actor = { userId: auth.userId, role: auth.role };
      if (enabled) {
        // L2: turning the console back ON needs a fresh authenticator code (counts as a step-up attempt).
        try { await requireFreshTotp({ auth, store: sessions, nowMs: now() }); }
        catch (e) {
          await writeAudit(audit, { event: "console-switch", outcome: "refused", reason: "stale-totp", actor, sessionId: auth.sessionId, ipHash: ipH ?? undefined }, now());
          return fail(e);
        }
      }
      let written = false;
      try {
        for (let i = 0; i < 4 && !written; i++) {
          const cur = await sessions.getWithMetadata(KILL_SWITCH_KEY, { type: "json", consistency: "strong" });
          const r = cur ? await sessions.setJSON(KILL_SWITCH_KEY, { enabled, at: now() }, { onlyIfMatch: cur.etag })
                        : await sessions.setJSON(KILL_SWITCH_KEY, { enabled, at: now() }, { onlyIfNew: true });
          written = !r || r.modified;
        }
      } catch { written = false; }
      await writeAudit(audit, { event: "console-switch", outcome: written ? "ok" : "store-failed", reason: enabled ? "on" : "off", actor, sessionId: auth.sessionId, ipHash: ipH ?? undefined }, now());
      if (!written) return errorResponse(503, "unavailable", { requestId });
      await auth.markSeen();
      return json(200, { enabled, effective: await consoleEnabled(env, sessions) });
    }

    return errorResponse(404, "not_found", { requestId });
  };
}

/** Logout when getUser says the Supabase session is already gone: our own checks 1-4 passed; tombstone it anyway. */
async function logoutRevoked(req: Request, sessions: Store, audit: Store, ipH: string | null, now: () => number, requestId: string, authDeps?: AuthDeps): Promise<Response> {
  try {
    const auth = await requireAuth(req, {}, { need: "session", highRisk: false, store: sessions, deps: authDeps });
    const ended = await endSession(sessions, auth.sessionId, auth.userId, "logout", now());
    await writeAudit(audit, { event: "logout", outcome: ended ? "ok" : "store-failed", reason: "already-revoked", actor: { userId: auth.userId }, sessionId: auth.sessionId, ipHash: ipH ?? undefined }, now());
    return ended ? json(200, { ok: true, everywhere: false }) : errorResponse(503, "unavailable", { requestId });
  } catch (e) { return authFailureResponse(e, requestId); }
}

export default makeHandler();
