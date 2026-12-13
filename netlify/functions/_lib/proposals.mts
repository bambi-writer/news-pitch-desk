// Agent Console proposals: create, approve, reject, reconcile, list, audit (doc 06 §4, doc 07 §5/§7/§9,
// docs/test-plans/console-approve-security.md). The Wave 2 functions (console-chat.mts, console-proposals.mts)
// are thin wrappers: they run requireAuth (Fetch-Metadata/Origin, bearer, ES256, session, role, aal2, getUser)
// FIRST, then call these with injected stores and GitHub functions.
//
// THE APPROVE ORDER (runApprove), after auth:
//   kill switch -> id shape -> body.proposalId === :id -> consume step-up token (onlyIfMatch, bound to user,
//   session, proposal, contentHash) -> strong load -> status pending -> age < 24 h -> stored hash === body hash
//   -> path allow-list (stored path) -> monthly-cap pre-check (read only)
//   -> LOCK pending -> committing (CAS on the etag; a second click loses: 409) -> reserve a monthly slot (CAS)
//   -> re-hash stored content, allow-list, size, UTF-8, secret scan, active-content scan, JSON + schema
//   -> ONE PUT with sha = stored baseSha -> committed | stale | refused | busy(back to pending) | unknown(hold).
// Any refusal after the lock ends in terminal `refused` (never left `committing`) and releases the slot.
// Only the STORED proposal is committed: the browser body is read for exactly three strings and nothing else.
import { createHash, randomBytes } from "node:crypto";
import { allowedPathOrNull } from "./allowlist.mts";
import { BUSY_MESSAGE, LIMIT_MESSAGE, capFull, capKey, releaseSlot, reserveSlot, type CasStore } from "./approve-cap.mts";
import { unifiedDiff } from "./diff.mts";
import { validate as validateSchema } from "./json-schema-lite.mts";
import { ROSTER, MAX_FILE_BYTES, gitBlobSha, type CommitOutcome, type FileRead, type ReconcileAction } from "./github.mts";

export const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_CONTENT_BYTES = MAX_FILE_BYTES; // 200 KB
export const SUMMARY_INPUT_MAX = 300;   // raw model summary we store (the commit subject is sanitised to 72 later)
export const RATIONALE_MAX = 2000;
export const INDEX_MAX = 200;
export const AUDIT_RECENT_MAX = 200;
export const KILL_SWITCH_KEY = "console-enabled";

export type Status = "pending" | "committing" | "committed" | "rejected" | "stale" | "refused";
export type Actor = { userId: string; role: string };
export type Auth = { userId: string; sessionId: string; role: string };
export type Proposal = {
  id: string; agent: string; path: string; content: string; baseSha: string | null; baseText: string | null; contentHash: string;
  diff: string; stats: Record<string, number>; size: number; summary: string; rationale: string;
  status: Status; createdAt: number; createdBy: Actor;
  committingAt?: number; capKey?: string; approvedBy?: Actor; commitSha?: string; commitUrl?: string | null;
  endedAt?: number; reason?: string;
};
export type Stores = { proposals: CasStore; audit: CasStore; counters: CasStore }; // counters: "sessions" store (cap + kill flag)
type Env = Record<string, string | undefined>;
export type Result = { status: number; body: { ok: boolean; code: string; message: string; [k: string]: unknown } };

// ---- The tool the model gets (doc 06 §4). It can only PROPOSE. ----
export const PROPOSE_CHANGE_TOOL = {
  name: "propose_change",
  description: "Propose creating or replacing ONE file in the repository. This does NOT apply the change: the owner reviews the full diff and decides. Allowed: docs/**/*.md (not decision docs), config/beats.json, config/outlets.json, config/calendar.json, src/content/**/*.md|json|txt.",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "Repo-relative path, e.g. config/beats.json or docs/pitch-notes.md" },
      content: { type: "string", description: "Complete new file content" },
      summary: { type: "string", description: "One-line commit subject (max 72 characters)" },
      rationale: { type: "string", description: "Why this change helps" },
    },
    required: ["path", "content", "summary"],
  },
} as const;

// ---- Plain messages (Diamond may refine wording in docs/screens-v1.md; codes are the contract). ----
export const MESSAGES: Readonly<Record<string, string>> = {
  "console-off": "Agent Console is turned off.",
  "bad-request": "That request wasn't valid. Nothing was changed.",
  "id-mismatch": "That request wasn't valid. Nothing was changed.",
  "step-up": "Your code expired or was already used. Enter a new code from your authenticator app.",
  "not-found": "That proposal no longer exists.",
  "already-in-progress": "This change is already being approved.",
  "not-pending": "This proposal was already handled.",
  "expired": "This proposal is more than 24 hours old. Ask the agent for a new one.",
  "changed": "This proposal changed after you reviewed it. Nothing was changed.",
  "path-not-allowed": "Agents can't change that file. Nothing was changed.",
  "monthly-limit": LIMIT_MESSAGE,
  "busy": BUSY_MESSAGE,
  "refused": "This change failed a safety check. Nothing was changed.",
  "stale": "This file changed since the proposal. Ask the agent for a new proposal.",
  "github-token": "GitHub token needs renewing. Nothing was changed.",
  "github-forbidden": "GitHub refused the change (permission or branch protection). Nothing was changed.",
  "github-busy": "GitHub is busy. Try Approve again in a minute. Nothing was changed.",
  "unknown": "GitHub didn't answer in time. We'll check whether it went through; it will never be sent twice.",
  "committed": "Committed. The site is deploying now.",
  "rejected": "Rejected. Nothing was changed.",
  "being-approved": "This change is being approved and can't be rejected now.",
};
const res = (status: number, code: string, extra: Record<string, unknown> = {}): Result =>
  ({ status, body: { ok: status < 300, code, message: MESSAGES[code] ?? MESSAGES.refused, ...extra } });

// ---- Helpers ----
export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
export const newProposalId = () => `p_${randomBytes(15).toString("base64url")}`; // 120 bits, [A-Za-z0-9_-]
export const PROPOSAL_ID_RE = /^p_[A-Za-z0-9_-]{20}$/;
const key = (id: string) => `proposals/${id}`;
const INDEX_KEY = "index";

/** Kill switch (C10): on only when env CONSOLE_ENABLED is exactly "true" AND the Blobs flag isn't off. Fails closed. */
export async function consoleEnabled(env: Env, counters: CasStore): Promise<boolean> {
  if (env.CONSOLE_ENABLED !== "true") return false;
  try {
    const cur = await counters.getWithMetadata(KILL_SWITCH_KEY, { type: "json", consistency: "strong" });
    return cur?.data?.enabled !== false;
  } catch { return false; }
}

// ---- Content checks (used at proposal time AND again after the approve lock) ----
const SECRET_PATTERNS: readonly RegExp[] = [
  /sk-ant-/i, /\bghp_[A-Za-z0-9]/, /github_pat_/i, /\bgh[osur]_[A-Za-z0-9]{20,}/, /-----BEGIN/, /service_role/i, /sb_secret_/i,
  /\bAKIA[0-9A-Z]{16}\b/, /\bxox[abprs]-[A-Za-z0-9-]{10,}/, /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{8,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, // a JWT (e.g. a pasted access token)
];
export const SECRET_ENV_NAMES = ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "RESEND_API_KEY", "FRED_API_KEY", "SESSION_SECRET", "OPENALEX_API_KEY"] as const;
const ACTIVE_PATTERNS: readonly RegExp[] = [
  /<\s*script\b/i, /<\s*iframe\b/i, /<\s*object\b/i, /<\s*embed\b/i, /<\s*link\b/i, /<\s*style\b/i, /<\s*meta\b/i, /<\s*base\b/i, /<\s*form\b/i,
  /<[^>]*\son[a-z]+\s*=/i, /javascript\s*:/i, /vbscript\s*:/i, /data\s*:\s*text\/html/i,
];

export function secretScan(text: string, env: Env = {}, { valuesOnly = false } = {}): boolean {
  if (!valuesOnly && SECRET_PATTERNS.some((r) => r.test(text))) return true;
  for (const n of SECRET_ENV_NAMES) { const v = env[n]; if (v && v.length >= 8 && text.includes(v)) return true; }
  return false;
}

export type ContentCheck = { ok: true } | { ok: false; reason: string; detail: string };

/**
 * Content checks. Pattern scans (secret, active content) look at the lines this proposal ADDS: a line already in
 * the base file passes (docs legitimately quote `<link rel="manifest">` or the `sk-ant-` prefix). Env-var VALUES
 * are searched in the whole content. JSON + schema checks run on the whole file.
 */
export function validateContent(path: string, content: unknown, { schemas = {}, env = {}, baseText = null }: { schemas?: Record<string, unknown>; env?: Env; baseText?: string | null } = {}): ContentCheck {
  if (typeof content !== "string") return { ok: false, reason: "bad-content", detail: "content must be text" };
  if (Buffer.byteLength(content, "utf8") > MAX_CONTENT_BYTES) return { ok: false, reason: "too-large", detail: "file is larger than 200 KB" };
  if (!content.isWellFormed()) return { ok: false, reason: "not-utf8", detail: "content is not valid UTF-8 text" };
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(content)) return { ok: false, reason: "control-chars", detail: "content contains control characters" };
  const old = new Set(baseText === null ? [] : baseText.replace(/\r\n/g, "\n").split("\n"));
  const added = content.replace(/\r\n/g, "\n").split("\n").filter((l) => !old.has(l)).join("\n");
  if (secretScan(added, env) || secretScan(content, env, { valuesOnly: true })) return { ok: false, reason: "secret", detail: "content looks like it contains a secret or key" };
  if (ACTIVE_PATTERNS.some((r) => r.test(added))) return { ok: false, reason: "active-content", detail: "scripts, frames, styles, event handlers and javascript: links are not allowed" };
  if (path.toLowerCase().endsWith(".json")) {
    let parsed: unknown;
    try { parsed = JSON.parse(content); } catch { return { ok: false, reason: "bad-json", detail: "content is not valid JSON" }; }
    if (path.startsWith("config/")) {
      const schema = schemas[path];
      if (!schema) return { ok: false, reason: "no-schema", detail: "no schema available for this config file" }; // fail closed
      let r: { ok: boolean; errors: string[] };
      try { r = validateSchema(schema, parsed); } catch { return { ok: false, reason: "no-schema", detail: "schema could not be used" }; }
      if (!r.ok) return { ok: false, reason: "schema", detail: `does not match the schema: ${r.errors.slice(0, 3).join("; ")}` };
    }
  }
  return { ok: true };
}

/** Validate the model's tool input. Returns the normalised fields or a reason the model can read. */
export function validateProposalInput(input: unknown):
  { ok: true; path: string; content: string; summary: string; rationale: string } | { ok: false; reason: string; detail: string } {
  if (typeof input !== "object" || input === null) return { ok: false, reason: "bad-request", detail: "input must be an object" };
  const i = input as Record<string, unknown>;
  const path = allowedPathOrNull(i.path);
  if (!path) return { ok: false, reason: "path-not-allowed", detail: "that path is not on the allow-list" };
  if (typeof i.content !== "string") return { ok: false, reason: "bad-content", detail: "content must be text" };
  if (typeof i.summary !== "string" || !i.summary.trim() || i.summary.length > SUMMARY_INPUT_MAX) return { ok: false, reason: "bad-summary", detail: `summary must be 1-${SUMMARY_INPUT_MAX} characters` };
  if (i.rationale !== undefined && (typeof i.rationale !== "string" || i.rationale.length > RATIONALE_MAX)) return { ok: false, reason: "bad-rationale", detail: `rationale must be at most ${RATIONALE_MAX} characters` };
  return { ok: true, path, content: i.content, summary: i.summary, rationale: (i.rationale as string | undefined) ?? "" };
}

// ---- Audit (C11): append-only; actor = user UUID + role; never email, tokens, bodies or raw session ids ----
export type AuditEntry = {
  event: string; outcome: string; actor?: Actor; sessionId?: string; ipHash?: string; agent?: string;
  proposalId?: string; path?: string; contentHash?: string; commitSha?: string; reason?: string;
};

export async function writeAudit(store: CasStore, e: AuditEntry, now = Date.now()): Promise<boolean> {
  // B12: allow-listed fields only (no token/authorization/code/email/body/secret keys exist here), control chars
  // (incl. CR/LF and U+2028/2029) replaced, every string capped.
  const str = (v: unknown, max = 200) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").slice(0, max) : undefined);
  const entry = {
    ts: new Date(now).toISOString(),
    event: str(e.event, 40), outcome: str(e.outcome, 40),
    actor: e.actor ? { userId: str(e.actor.userId, 64), role: str(e.actor.role, 20) } : undefined,
    // Raw session ids are not stored (test plan S-8); a short one-way reference still links entries of one session.
    sessionRef: e.sessionId ? sha256(`session:${e.sessionId}`).slice(0, 16) : undefined,
    ipHash: str(e.ipHash, 64), agent: str(e.agent, 64), proposalId: str(e.proposalId, 64), path: str(e.path, 200),
    contentHash: str(e.contentHash, 64), commitSha: str(e.commitSha, 64), reason: str(e.reason, 60),
  };
  const day = entry.ts.slice(0, 10);
  try {
    await store.setJSON(`audit/${day}/${now}-${randomBytes(6).toString("hex")}`, entry, { onlyIfNew: true });
    for (let i = 0; i < 5; i++) { // best-effort "recent" list for the History page
      const cur = await store.getWithMetadata("recent", { type: "json", consistency: "strong" });
      const list = [entry, ...((cur?.data?.entries as unknown[]) ?? [])].slice(0, AUDIT_RECENT_MAX);
      const r = cur ? await store.setJSON("recent", { entries: list }, { onlyIfMatch: cur.etag }) : await store.setJSON("recent", { entries: list }, { onlyIfNew: true });
      if (r.modified) break;
    }
    return true;
  } catch {
    console.warn(JSON.stringify({ at: "audit", error: "write-failed", event: entry.event }));
    return false;
  }
}

export async function recentAudit(store: CasStore, limit = 50) {
  const cur = await store.getWithMetadata("recent", { type: "json", consistency: "strong" });
  return ((cur?.data?.entries as unknown[]) ?? []).slice(0, limit);
}

// ---- Load / transitions ----
export async function loadProposal(store: CasStore, id: string): Promise<{ p: Proposal; etag: string } | null> {
  if (!PROPOSAL_ID_RE.test(id)) return null;
  const cur = await store.getWithMetadata(key(id), { type: "json", consistency: "strong" });
  return cur?.data && cur.etag ? { p: cur.data as Proposal, etag: cur.etag } : null;
}

/** CAS transition from one status to another; retries on etag races but never if the status moved. */
async function transition(store: CasStore, id: string, from: Status, patch: Partial<Proposal>, maxTries = 5): Promise<boolean> {
  for (let i = 0; i < maxTries; i++) {
    const cur = await loadProposal(store, id);
    if (!cur || cur.p.status !== from) return false;
    if ((await store.setJSON(key(id), { ...cur.p, ...patch }, { onlyIfMatch: cur.etag })).modified) return true;
  }
  return false;
}

export const isExpired = (p: Proposal, now: number) => !(now - p.createdAt < PROPOSAL_TTL_MS);

/** What the browser may see. Never `content` (the diff shows every changed line) and never internal fields. */
export function publicProposal(p: Proposal, now = Date.now()) {
  return {
    id: p.id, agent: p.agent, path: p.path, diff: p.diff, stats: p.stats, size: p.size,
    summary: p.summary, rationale: p.rationale, // the agent's own claims: the UI labels them as such
    status: p.status === "pending" && isExpired(p, now) ? "expired" : p.status,
    createdAt: p.createdAt, expiresAt: p.createdAt + PROPOSAL_TTL_MS, contentHash: p.contentHash,
    isNewFile: p.baseSha === null, commitSha: p.commitSha ?? null, commitUrl: p.commitUrl ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Create (called by console-chat when the model emits propose_change). Never commits anything.

export type CreateDeps = {
  stores: Stores; readFile: (path: string) => Promise<FileRead>; actor: Actor; sessionId?: string; ipHash?: string;
  env?: Env; schemas?: Record<string, unknown>; now?: number; roster?: ReadonlySet<string>;
};

/** Returns a tool_result-ready text for the model plus the public proposal for the UI card. */
export async function createProposal(agent: string, input: unknown, d: CreateDeps):
  Promise<{ ok: true; proposal: ReturnType<typeof publicProposal>; toolResult: string } | { ok: false; reason: string; toolResult: string }> {
  const now = d.now ?? Date.now();
  const roster = d.roster ?? ROSTER;
  const refuse = async (reason: string, detail: string, path?: string) => {
    await writeAudit(d.stores.audit, { event: "propose", outcome: "refused", actor: d.actor, sessionId: d.sessionId, ipHash: d.ipHash, agent, path, reason }, now);
    return { ok: false as const, reason, toolResult: `Proposal refused: ${detail}. Nothing was stored.` };
  };
  if (!roster.has(agent)) return refuse("unknown-agent", "unknown agent");
  const v = validateProposalInput(input);
  if (!v.ok) return refuse(v.reason, v.detail);
  const file = await d.readFile(v.path);
  if (!file.ok) return refuse(file.reason, file.reason === "not-a-file" ? "that path is not a regular file" : "the current file could not be read; try again later", v.path);
  if (file.exists && file.text === v.content) return refuse("no-change", "the proposed content is identical to the current file", v.path);
  const c = validateContent(v.path, v.content, { schemas: d.schemas, env: d.env, baseText: file.exists ? file.text : null });
  if (!c.ok) return refuse(c.reason, c.detail, v.path);

  const diff = unifiedDiff(v.path, file.exists ? file.text : null, v.content);
  const p: Proposal = {
    id: newProposalId(), agent, path: v.path, content: v.content, baseSha: file.exists ? file.sha : null, baseText: file.exists ? file.text : null,
    contentHash: sha256(v.content), diff: diff.text, stats: diff.stats, size: Buffer.byteLength(v.content, "utf8"),
    summary: v.summary, rationale: v.rationale, status: "pending", createdAt: now, createdBy: d.actor,
  };
  const w = await d.stores.proposals.setJSON(key(p.id), p, { onlyIfNew: true });
  if (!w.modified) return refuse("busy", "could not save the proposal; try again", v.path);
  for (let i = 0; i < 5; i++) {
    const cur = await d.stores.proposals.getWithMetadata(INDEX_KEY, { type: "json", consistency: "strong" });
    const ids = [p.id, ...((cur?.data?.ids as string[]) ?? [])].slice(0, INDEX_MAX);
    const r = cur ? await d.stores.proposals.setJSON(INDEX_KEY, { ids }, { onlyIfMatch: cur.etag }) : await d.stores.proposals.setJSON(INDEX_KEY, { ids }, { onlyIfNew: true });
    if (r.modified) break;
  }
  await writeAudit(d.stores.audit, { event: "propose", outcome: "pending", actor: d.actor, sessionId: d.sessionId, ipHash: d.ipHash, agent, proposalId: p.id, path: p.path, contentHash: p.contentHash }, now);
  return {
    ok: true, proposal: publicProposal(p, now),
    toolResult: `Queued as proposal ${p.id}. Awaiting the owner's review; it has NOT been applied.`,
  };
}

/** For auth-stepup.mts (Garnet): the stored contentHash to bind into the step-up token, only for a live pending proposal. */
export async function proposalForStepUp(store: CasStore, id: string, now = Date.now()):
  Promise<{ ok: true; contentHash: string } | { ok: false; reason: "not-found" | "not-pending" | "expired" }> {
  const cur = await loadProposal(store, id);
  if (!cur) return { ok: false, reason: "not-found" };
  if (cur.p.status !== "pending") return { ok: false, reason: "not-pending" };
  if (isExpired(cur.p, now)) return { ok: false, reason: "expired" };
  return { ok: true, contentHash: cur.p.contentHash };
}

// ---------------------------------------------------------------------------------------------------------
// Approve.

export type ConsumeStepUp = (a: { token: string; userId: string; sessionId: string; proposalId: string; contentHash: string }) => Promise<boolean>;
export type ApproveDeps = {
  stores: Stores; env: Env; consumeStepUp: ConsumeStepUp; putFile: (p: Proposal) => Promise<CommitOutcome>;
  schemas?: Record<string, unknown>; now?: () => number; ipHash?: string;
};

/** Pick exactly the three allowed strings from the body; anything else is ignored (C1-4, C4-5). */
export function pickApproveBody(body: unknown): { proposalId: string; contentHash: string; stepUpToken: string } | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const ok = (v: unknown, re: RegExp) => typeof v === "string" && re.test(v);
  if (!ok(b.proposalId, PROPOSAL_ID_RE) || !ok(b.contentHash, /^[0-9a-f]{64}$/) || !ok(b.stepUpToken, /^[A-Za-z0-9_-]{20,200}$/)) return null;
  return { proposalId: b.proposalId as string, contentHash: b.contentHash as string, stepUpToken: b.stepUpToken as string };
}

export async function runApprove(id: string, rawBody: unknown, auth: Auth, d: ApproveDeps): Promise<Result> {
  const now = d.now ?? Date.now;
  const actor: Actor = { userId: auth.userId, role: auth.role };
  const audit = (outcome: string, extra: Partial<AuditEntry> = {}) =>
    writeAudit(d.stores.audit, { event: "approve", outcome, actor, sessionId: auth.sessionId, ipHash: d.ipHash, proposalId: PROPOSAL_ID_RE.test(id) ? id : undefined, ...extra }, now());

  // 1. kill switch
  if (!(await consoleEnabled(d.env, d.stores.counters))) return res(503, "console-off");
  // 2. id + body (only three strings)
  if (!PROPOSAL_ID_RE.test(id)) return res(400, "bad-request");
  const body = pickApproveBody(rawBody);
  if (!body) return res(400, "bad-request");
  if (body.proposalId !== id) { await audit("refused", { reason: "id-mismatch" }); return res(400, "id-mismatch"); }
  // 3. consume the single-use step-up token (bound to user, session, proposal and the stored contentHash)
  let consumed = false;
  try { consumed = await d.consumeStepUp({ token: body.stepUpToken, userId: auth.userId, sessionId: auth.sessionId, proposalId: id, contentHash: body.contentHash }); } catch { consumed = false; }
  if (!consumed) { await audit("refused", { reason: "step-up" }); return res(403, "step-up"); }
  // 4. strong load, status, age, hash, path
  const cur = await loadProposal(d.stores.proposals, id);
  if (!cur) { await audit("refused", { reason: "not-found" }); return res(404, "not-found"); }
  const p = cur.p;
  const ctx = { agent: p.agent, path: p.path, contentHash: p.contentHash };
  if (p.status === "committing") { await audit("refused", { ...ctx, reason: "already-in-progress" }); return res(409, "already-in-progress"); }
  if (p.status !== "pending") { await audit("refused", { ...ctx, reason: `not-pending:${p.status}` }); return res(409, "not-pending", { status: p.status }); }
  if (isExpired(p, now())) { await audit("refused", { ...ctx, reason: "expired" }); return res(410, "expired"); }
  if (p.contentHash !== body.contentHash) { await audit("refused", { ...ctx, reason: "hash-mismatch" }); return res(409, "changed"); }
  if (allowedPathOrNull(p.path) === null) {
    // A stored path that is not allowed can never become valid: end it (terminal refused, C9-11/C9-20). No lock, no slot, no PUT.
    await transition(d.stores.proposals, id, "pending", { status: "refused", reason: "path-not-allowed", endedAt: now() });
    await audit("refused", { ...ctx, reason: "path-not-allowed" });
    return res(422, "path-not-allowed");
  }
  // 5. read-only cap pre-check
  const ck = capKey(now());
  if (await capFull(d.stores.counters, ck, id)) { await audit("refused", { ...ctx, reason: "monthly-limit" }); return res(429, "monthly-limit"); }

  // 6. LOCK pending -> committing on the etag we just read. A concurrent approve or reject loses here.
  const lockedAt = now();
  const lock = await d.stores.proposals.setJSON(key(id), { ...p, status: "committing", committingAt: lockedAt, capKey: ck, approvedBy: actor }, { onlyIfMatch: cur.etag });
  if (!lock.modified) { await audit("refused", { ...ctx, reason: "lock-lost" }); return res(409, "already-in-progress"); }
  const slot = await reserveSlot(d.stores.counters, ck, id);
  if (!slot.ok) {
    // Nothing went live: back to pending (not refused), the owner can try again (with a new step-up).
    await transition(d.stores.proposals, id, "committing", { status: "pending", committingAt: undefined, capKey: undefined, approvedBy: undefined });
    await audit("refused", { ...ctx, reason: slot.reason });
    return slot.reason === "monthly-limit" ? res(429, "monthly-limit") : res(503, "busy");
  }

  const endRefused = async (reason: string): Promise<Result> => {
    await transition(d.stores.proposals, id, "committing", { status: "refused", reason, endedAt: now() });
    const rel = await releaseSlot(d.stores.counters, ck, id);
    await audit("refused", { ...ctx, reason: rel.ok ? reason : `${reason};slot-not-released` });
    return res(422, reason === "path-not-allowed" ? "path-not-allowed" : "refused", { reason });
  };

  // 7. content checks on the STORED content
  if (sha256(p.content) !== p.contentHash) return endRefused("hash-mismatch");
  if (allowedPathOrNull(p.path) === null) return endRefused("path-not-allowed");
  // The stored base text must be exactly the blob the owner reviewed against (else the "added lines" are wrong).
  if ((p.baseSha === null) !== (p.baseText === null) || (p.baseSha !== null && gitBlobSha(p.baseText as string) !== p.baseSha)) return endRefused("base-mismatch");
  const c = validateContent(p.path, p.content, { schemas: d.schemas, env: d.env, baseText: p.baseText });
  if (!c.ok) return endRefused(c.reason);

  // 8. the single PUT with the stored baseSha
  let out: CommitOutcome;
  try { out = await d.putFile(p); } catch { out = { ok: false, outcome: "unknown", reason: "commit-failed-exception" }; }

  if (out.ok) {
    await transition(d.stores.proposals, id, "committing", { status: "committed", commitSha: out.commit, commitUrl: out.url, endedAt: now() });
    await audit("committed", { ...ctx, commitSha: out.commit });
    return res(200, "committed", { commitSha: out.commit, commitUrl: out.url });
  }
  if (out.outcome === "stale") {
    await transition(d.stores.proposals, id, "committing", { status: "stale", reason: "stale", endedAt: now() });
    await releaseSlot(d.stores.counters, ck, id);
    await audit("stale", { ...ctx, reason: "stale" });
    return res(409, "stale");
  }
  if (out.outcome === "busy") {
    await transition(d.stores.proposals, id, "committing", { status: "pending", committingAt: undefined, capKey: undefined, approvedBy: undefined });
    await releaseSlot(d.stores.counters, ck, id);
    await audit("not-committed", { ...ctx, reason: out.reason });
    return res(503, "github-busy");
  }
  if (out.outcome === "refused") {
    await transition(d.stores.proposals, id, "committing", { status: "refused", reason: out.reason, endedAt: now() });
    await releaseSlot(d.stores.counters, ck, id);
    await audit("refused", { ...ctx, reason: out.reason });
    const code = out.reason === "github-token" || out.reason === "github-forbidden" ? out.reason : out.reason === "path-not-allowed" ? "path-not-allowed" : "refused";
    return res(out.reason.startsWith("github-") ? 502 : 422, code, { reason: out.reason });
  }
  // unknown (5xx / timeout): stay committing, hold the slot, reconcile decides after 90 s. Never re-sent.
  await audit("unknown", { ...ctx, reason: out.reason });
  return res(502, "unknown");
}

// ---------------------------------------------------------------------------------------------------------
// Reject.

export async function runReject(id: string, auth: Auth, d: { stores: Stores; env: Env; now?: () => number; ipHash?: string }): Promise<Result> {
  const now = d.now ?? Date.now;
  const actor: Actor = { userId: auth.userId, role: auth.role };
  if (!(await consoleEnabled(d.env, d.stores.counters))) return res(503, "console-off");
  if (!PROPOSAL_ID_RE.test(id)) return res(400, "bad-request");
  const cur = await loadProposal(d.stores.proposals, id);
  if (!cur) return res(404, "not-found");
  const audit = (outcome: string, reason?: string) =>
    writeAudit(d.stores.audit, { event: "reject", outcome, actor, sessionId: auth.sessionId, ipHash: d.ipHash, agent: cur.p.agent, proposalId: id, path: cur.p.path, contentHash: cur.p.contentHash, reason }, now());
  if (cur.p.status === "committing") { await audit("refused", "being-approved"); return res(409, "being-approved"); }
  if (cur.p.status !== "pending") { await audit("refused", `not-pending:${cur.p.status}`); return res(409, "not-pending", { status: cur.p.status }); }
  const w = await d.stores.proposals.setJSON(key(id), { ...cur.p, status: "rejected", endedAt: now(), reason: "rejected-by-owner" }, { onlyIfMatch: cur.etag });
  if (!w.modified) { await audit("refused", "lock-lost"); return res(409, "already-in-progress"); }
  await audit("rejected");
  return res(200, "rejected");
}

// ---------------------------------------------------------------------------------------------------------
// Reconcile proposals stuck in `committing` (> 90 s). Read-only towards GitHub; never re-sends.

export async function reconcileOne(id: string, d: { stores: Stores; reconcile: (p: Proposal) => Promise<ReconcileAction>; now?: () => number }): Promise<string> {
  const now = d.now ?? Date.now;
  const cur = await loadProposal(d.stores.proposals, id);
  if (!cur || cur.p.status !== "committing") return "skip";
  let r: ReconcileAction;
  try { r = await d.reconcile(cur.p); } catch { r = { action: "retry-later" }; }
  const p = cur.p, ck = p.capKey ?? capKey(p.committingAt ?? now());
  const ctx = { event: "reconcile", actor: p.approvedBy, agent: p.agent, proposalId: id, path: p.path, contentHash: p.contentHash };
  if (r.action === "committed") {
    if (await transition(d.stores.proposals, id, "committing", { status: "committed", commitSha: r.commit, endedAt: now() }))
      await writeAudit(d.stores.audit, { ...ctx, outcome: "committed", commitSha: r.commit }, now());
    return "committed";
  }
  if (r.action === "pending" || r.action === "stale") {
    const patch: Partial<Proposal> = r.action === "pending"
      ? { status: "pending", committingAt: undefined, capKey: undefined, approvedBy: undefined }
      : { status: "stale", reason: "stale", endedAt: now() };
    if (await transition(d.stores.proposals, id, "committing", patch)) {
      await releaseSlot(d.stores.counters, ck, id);
      await writeAudit(d.stores.audit, { ...ctx, outcome: r.action }, now());
    }
    return r.action;
  }
  return r.action; // wait / retry-later: hold
}

export async function reconcileStuck(d: { stores: Stores; reconcile: (p: Proposal) => Promise<ReconcileAction>; now?: () => number; max?: number }) {
  const idx = await d.stores.proposals.getWithMetadata(INDEX_KEY, { type: "json", consistency: "strong" });
  const out: Record<string, string> = {};
  let n = 0;
  for (const id of ((idx?.data?.ids as string[]) ?? [])) {
    if (n >= (d.max ?? 3)) break; // each reconcile is several GETs: keep the request short
    const cur = await loadProposal(d.stores.proposals, id);
    if (cur?.p.status !== "committing") continue;
    n++;
    out[id] = await reconcileOne(id, d);
  }
  return out;
}

export async function listProposals(store: CasStore, { now = Date.now(), limit = 50 } = {}) {
  const idx = await store.getWithMetadata(INDEX_KEY, { type: "json", consistency: "strong" });
  const list = [];
  for (const id of ((idx?.data?.ids as string[]) ?? []).slice(0, limit)) {
    const cur = await loadProposal(store, id);
    if (cur) list.push(publicProposal(cur.p, now));
  }
  return list;
}
