// Append-only audit log (doc 07 §9, C11; Ruby B12). Owner: Garnet. Used by Topaz (propose/approve/reject),
// Jade (digest status) and Garnet (step-up, logout, session ended, refused console access).
//
// Rules:
//  - Append-only: every entry is a NEW key `audit/<UTC YYYY-MM-DD>/<ms>-<12 hex>` written with onlyIfNew.
//    Nothing here updates or deletes an entry. A best-effort "recent" list (≤ 200) feeds the History page;
//    it is a convenience copy, the dated keys are the record. Same layout as Topaz's proposals.writeAudit.
//  - Actor = {userId (UUID), role}. NEVER an email, name, token, code, password, Authorization header,
//    request body or raw session id (session ids are stored as a 16-hex one-way `sessionRef`).
//  - IP = hashIp(ip) = HMAC-SHA256(SESSION_SECRET, "ip:" + ip) (finding L3). Never the raw IP.
//  - Field ALLOW-LIST with per-field length caps; CR/LF/control/bidi characters stripped from every string.
//    Keys named like token/authorization/code/email/body/secret/password/cookie are refused (dropped and
//    counted in `dropped`); unknown keys are dropped too. String values that look like a JWT, a bearer
//    token, an email address or a known key prefix are replaced with "[redacted]".
//  - writeAudit never throws: an audit failure must not change the outcome of the request (it logs one
//    line with the event name only).
import { createHash, randomBytes } from "node:crypto";
import { ipHash } from "./supabase-auth.mts";

export const AUDIT_RECENT_MAX = 200;
export const AUDIT_RECENT_KEY = "recent";

type Store = {
  getWithMetadata(key: string, opts?: { type?: "json"; consistency?: "strong" }): Promise<{ data: any; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<{ modified: boolean; etag?: string } | void>;
};

export type AuditInput = {
  event: string;                       // e.g. "step-up", "approve", "reject", "logout", "session-ended", "console-refused", "digest"
  outcome: string;                     // e.g. "ok", "refused", "committed", "sent", "skipped"
  actor?: { userId?: string; role?: string | null };
  sessionId?: string;                  // stored only as sessionRef
  ipHash?: string | null;              // already hashed (use hashIp)
  agent?: string; proposalId?: string; path?: string; contentHash?: string; commitSha?: string;
  reason?: string; status?: number; mfaVerifiedFactors?: number | null; slot?: string; count?: number;
  [k: string]: unknown;
};

const FIELDS: Record<string, number> = {
  event: 40, outcome: 40, reason: 80, agent: 64, proposalId: 64, path: 200, contentHash: 80, commitSha: 64, slot: 40,
};
const NUMBERS = new Set(["status", "mfaVerifiedFactors", "count"]);
const FORBIDDEN_KEY = /token|authori[sz]ation|code|email|body|secret|password|passwd|cookie|phone|bearer|jwt|otp|key/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line no-control-regex
const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]", "g");
const SECRETISH = [
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, /bearer\s+\S+/i, /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /sk-ant-/i, /\bghp_/i, /github_pat_/i, /sb_secret_/i, /service_role/i, /-----BEGIN/, /\bre_[A-Za-z0-9]{8,}/,
];

/** Strip control / line-break / bidi characters, collapse whitespace, cap length. */
export function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max);
  if (!s) return undefined;
  return SECRETISH.some((r) => r.test(s)) ? "[redacted]" : s;
}

export function hashIp(ip: string | null | undefined, secret: string | undefined = env("SESSION_SECRET") ?? process.env.SESSION_SECRET): string | null {
  return ipHash(ip, secret);
}
export function sessionRef(sessionId: string): string {
  return createHash("sha256").update(`session:${sessionId}`).digest("hex").slice(0, 16);
}
function env(name: string): string | undefined {
  const n = (globalThis as any).Netlify?.env?.get?.(name);
  return typeof n === "string" ? n : process.env[name];
}

/** Build the stored entry from an input (pure; exported for tests and for callers that want to preview). */
export function buildAuditEntry(e: AuditInput, now = Date.now()): Record<string, unknown> {
  const out: Record<string, unknown> = { ts: new Date(now).toISOString() };
  let dropped = 0;
  for (const [k, v] of Object.entries(e ?? {})) {
    if (v === undefined || v === null) continue;
    if (k === "actor" || k === "sessionId" || k === "ipHash") continue; // handled below
    if (FORBIDDEN_KEY.test(k) && k !== "contentHash") { dropped++; continue; }
    if (k in FIELDS) { const s = cleanText(v, FIELDS[k]); if (s) out[k] = s; continue; }
    if (NUMBERS.has(k)) { if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.trunc(v); continue; }
    dropped++;
  }
  out.event ??= "unknown";
  out.outcome ??= "unknown";
  if (e?.actor) {
    const userId = typeof e.actor.userId === "string" && UUID.test(e.actor.userId) ? e.actor.userId.toLowerCase() : undefined;
    const role = e.actor.role === "super_admin" || e.actor.role === "user" ? e.actor.role : undefined;
    if (userId || role) out.actor = { userId, role };
  }
  if (typeof e?.sessionId === "string" && e.sessionId) out.sessionRef = sessionRef(e.sessionId);
  if (typeof e?.ipHash === "string" && /^[0-9a-f]{16,64}$/.test(e.ipHash)) out.ipHash = e.ipHash;
  if (dropped) out.dropped = dropped;
  return out;
}

/** Append one entry. Returns true when the dated record was written. Never throws. */
export async function writeAudit(store: Store, e: AuditInput, now = Date.now(), { recent = true }: { recent?: boolean } = {}): Promise<boolean> {
  const entry = buildAuditEntry(e, now);
  const day = (entry.ts as string).slice(0, 10);
  try {
    let wrote = false;
    for (let i = 0; i < 3 && !wrote; i++) {
      const r = await store.setJSON(`audit/${day}/${now}-${randomBytes(6).toString("hex")}`, entry, { onlyIfNew: true });
      wrote = !r || r.modified;
    }
    if (!wrote) throw new Error("not written");
    if (recent) {
      for (let i = 0; i < 5; i++) {
        const cur = await store.getWithMetadata(AUDIT_RECENT_KEY, { type: "json", consistency: "strong" });
        const list = [entry, ...((Array.isArray(cur?.data?.entries) ? cur!.data.entries : []) as unknown[])].slice(0, AUDIT_RECENT_MAX);
        const r = cur ? await store.setJSON(AUDIT_RECENT_KEY, { entries: list }, { onlyIfMatch: cur.etag })
                      : await store.setJSON(AUDIT_RECENT_KEY, { entries: list }, { onlyIfNew: true });
        if (!r || r.modified) break;
      }
    }
    return true;
  } catch {
    console.warn(JSON.stringify({ at: "audit", error: "write-failed", event: entry.event }));
    return false;
  }
}

export async function recentAudit(store: Store, limit = 50): Promise<unknown[]> {
  try {
    const cur = await store.getWithMetadata(AUDIT_RECENT_KEY, { type: "json", consistency: "strong" });
    return (Array.isArray(cur?.data?.entries) ? cur!.data.entries : []).slice(0, Math.max(0, Math.min(limit, AUDIT_RECENT_MAX)));
  } catch { return []; }
}

/**
 * Sink for requireAuth({audit}) so auth refusals and ended sessions land in the same log.
 * Records session-ended always; 403 refusals only when `consoleRoute` (doc 07 §9: "a user probing the console").
 */
export function authAuditSink(store: Store, { route, consoleRoute = false }: { route: string; consoleRoute?: boolean }) {
  return async (a: { event: string; reason: string; status: number; userId?: string; role?: string | null; sessionId?: string; ipHash?: string | null; at: number }) => {
    if (a.event === "auth_refused" && !consoleRoute) return;
    await writeAudit(store, {
      event: a.event === "session_ended" ? "session-ended" : "console-refused",
      outcome: "refused", reason: a.reason, status: a.status, slot: route,
      actor: { userId: a.userId, role: a.role ?? undefined }, sessionId: a.sessionId, ipHash: a.ipHash ?? undefined,
    }, a.at);
  };
}
