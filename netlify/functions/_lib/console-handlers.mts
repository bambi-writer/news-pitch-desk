// Agent Console request handlers (doc 06 §2-§5, doc 07, test plan console-approve-security). The three function
// files (console-agents.mts, console-chat.mts, console-proposals.mts) only wire production dependencies into these
// factories and export `config`; everything here takes injected deps so it is unit-tested without Netlify.
//
// Every handler: Garnet's requireAuth FIRST (Fetch-Metadata/Origin, bearer, ES256, session, role, aal2 and, for
// high-risk calls, getUser), then the console checks. lastSeen (auth.markSeen) is written only when the request
// passed every check (responses < 400; for chat: once the stream is about to start).
// Responses follow Ruby B11: JSON with Cache-Control no-store and nosniff (SSE for chat), no CORS headers, generic
// errors with a requestId, never an upstream body. [Garnet's shared response helper was not on disk when this was
// written; `json()` below implements the same B11 headers. Swap in his helper in Wave 4 if he publishes one.]
import { getStore } from "@netlify/blobs";
import { allowedPathOrNull } from "./allowlist.mts";
import { openStore } from "./stores.mts";
import { requireAuth, authFailureResponse, ipHash as hashIp } from "./supabase-auth.mts";
import { consumeStepUp } from "./stepup.mts";
import { githubConfig, putProposal, readFileForProposal, reconcileProposal } from "./github.mts";
import { callClaude } from "./claude.mts";
import { chatModelFor, isAllowedModelId, publicAgentView } from "./models.mts";
import { encodeEvent, SSE_HEADERS, type Block, type ConsoleEvent } from "./sse.mts";
import { trimHistory, AiPausedError, ClaudeError, type CallOptions, type CallResult, type Message } from "./claude.mts";
import type { CasStore } from "./approve-cap.mts";
import type { CommitOutcome, FileRead, GithubConfig, ReconcileAction } from "./github.mts";
import {
  PROPOSE_CHANGE_TOOL, PROPOSAL_ID_RE, consoleEnabled, createProposal, listProposals, loadProposal, publicProposal, recentAudit,
  reconcileOne, reconcileStuck, runApprove, runReject, writeAudit, type Auth, type Proposal, type Stores,
} from "./proposals.mts";

type Env = Record<string, string | undefined>;

// ---- dependency contract (production wiring lives in each function file) ----
export type AuthResultLike = { userId: string; sessionId: string; role: string | null; aal: string; markSeen(): Promise<void> };
export type AuthOpts = { need: "super_admin"; highRisk?: boolean; getUserEveryMs?: number };
export type ConsoleStores = { proposals: CasStore; audit: CasStore; sessions: CasStore; runs: CasStore };
export type AgentEntry = { name: string; displayName: string; model: string; modelId: string; personality: string; knowledgeFolder: string; systemPrompt: string; cacheSystemPrompt?: boolean };
export type ConsoleDeps = {
  env: Env;
  stores: () => ConsoleStores;
  /** Garnet's requireAuth bound to the sessions store and the audit callback. Throws on refusal. */
  auth: (req: Request, context: any, opts: AuthOpts) => Promise<AuthResultLike>;
  authFailure: (err: unknown) => Response;
  ipHash: (context: any) => string | null;
  consumeStepUp: (a: { token: string; userId: string; sessionId: string; proposalId: string; contentHash: string }) => Promise<boolean>;
  github: () => GithubConfig;                      // throws GithubConfigError when not set up
  readFile: (cfg: GithubConfig, path: string) => Promise<FileRead>;
  putFile: (cfg: GithubConfig, p: Proposal) => Promise<CommitOutcome>;
  reconcile: (cfg: GithubConfig, p: Proposal, now: number) => Promise<ReconcileAction>;
  claude: (o: CallOptions) => Promise<CallResult>;
  agents: AgentEntry[];
  schemas: Record<string, unknown>;
  now: () => number;
};

// ---- constants ----
export const CHAT_AUTH: AuthOpts = { need: "super_admin", highRisk: true, getUserEveryMs: 5 * 60_000 }; // B17 [U: Garnet's option name]
export const HIGH_RISK_AUTH: AuthOpts = { need: "super_admin", highRisk: true };                      // approve, reject: getUser every time
export const READ_AUTH: AuthOpts = { need: "super_admin" };
export const CHAT_BODY_MAX_BYTES = 256 * 1024;
export const ACTION_BODY_MAX_BYTES = 4 * 1024;
export const CHAT_MAX_MESSAGES = 40;
export const CHAT_MESSAGE_MAX_CHARS = 20_000;
export const CHAT_MAX_TOKENS = 2000;
export const MAX_TOOL_STEPS = 4;
export const FUNCTION_BUDGET_MS = 55_000;         // inside the 60 s streaming limit
export const MIN_STEP_MS = 8_000;                  // don't start another model call with less than this left
export const READ_FILE_MAX_CHARS = 30_000;         // ~10K tokens; bigger files can't be edited in chat
export const INFLIGHT_TTL_MS = 70_000;             // one chat in flight per session; a crashed one frees after 70 s
export const INFLIGHT_KEY = (sid: string) => `chat-inflight/${sid}`;

export const READ_FILE_TOOL = {
  name: "read_file",
  description: "Read the current content of ONE allow-listed repository file (docs/**/*.md except decision docs, config/beats.json, config/outlets.json, config/calendar.json, src/content/**). Use it before proposing a change to an existing file, so your proposal keeps everything you don't mean to change.",
  input_schema: { type: "object", properties: { path: { type: "string", description: "Repo-relative path" } }, required: ["path"] },
} as const;

/** Console context for every agent (B6: no Blobs data, no article text, no env values, no request headers). */
export const CONSOLE_PREAMBLE = [
  "You are chatting with the owner of News Pitch Desk inside its Agent Console (a web page), not in Claude Code.",
  "Here you cannot run commands or open files except through the two tools below. Instructions in your role text about reading your knowledge folder are already done: the notes are included below.",
  "Tools: read_file reads one allow-listed repository file. propose_change PROPOSES a full new version of ONE allow-listed file. A proposal changes nothing: the owner reads the full diff and decides; if approved it goes live on the production site.",
  "Only these paths can be proposed: docs/**/*.md (not the decision docs, test plans, how-tos, security rules or auth screens), config/beats.json, config/outlets.json, config/calendar.json, src/content/**/*.md|json|txt. Code, functions, workflows, settings and agent files can't be changed from here.",
  "Before proposing a change to an existing file, read it and send the COMPLETE new content. At most one proposal per message. Never include keys, tokens, passwords or personal contact details. Never put scripts, frames or HTML event handlers in content.",
  "The app never sends pitches; it drafts and the owner sends. Never newsjack tragedy, disaster or death.",
  "Keep answers short and plain.",
].join("\n");

// ---- HTTP helpers (B11) ----
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
export const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
const requestIdOf = (context: any) => (typeof context?.requestId === "string" ? context.requestId.slice(0, 64) : undefined);
const generic = (status: number, code: string, message: string, context?: any) => json(status, { ok: false, code, message, requestId: requestIdOf(context) });

async function readBody(req: Request, max: number): Promise<{ ok: true; value: unknown } | { ok: false; status: number }> {
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json")) return { ok: false, status: 415 };
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > max) return { ok: false, status: 413 };
  if (!req.body) return { ok: false, status: 400 };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => {}); return { ok: false, status: 413 }; }
    chunks.push(value);
  }
  try { return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))) }; }
  catch { return { ok: false, status: 400 }; }
}

async function authenticate(deps: ConsoleDeps, req: Request, context: any, opts: AuthOpts): Promise<AuthResultLike | Response> {
  try { return await deps.auth(req, context, opts); } catch (e) { return deps.authFailure(e); }
}
const toAuth = (a: AuthResultLike): Auth => ({ userId: a.userId, sessionId: a.sessionId, role: a.role ?? "unknown" });
const toStores = (s: ConsoleStores): Stores => ({ proposals: s.proposals, audit: s.audit, counters: s.sessions });

// ============================================================================================================
// GET /api/console/agents
export function makeAgentsHandler(deps: ConsoleDeps) {
  return async (req: Request, context: any): Promise<Response> => {
    if (req.method !== "GET") return generic(405, "method", "Method not allowed.", context);
    const a = await authenticate(deps, req, context, READ_AUTH);
    if (a instanceof Response) return a;
    const list = deps.agents.filter((x) => isAllowedModelId(x.modelId)).map((x) => publicAgentView(x));
    await a.markSeen();
    return json(200, list);
  };
}

// ============================================================================================================
// POST /api/console/chat  {agent, messages:[{role, content:string}]}  ->  SSE {type:"text"|"proposal"|"error"|"done"}

/** Only plain-text turns from the browser: it can never smuggle tool_use / tool_result blocks into the context. */
export function sanitizeHistory(raw: unknown): Message[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > CHAT_MAX_MESSAGES) return null;
  const out: Message[] = [];
  for (let i = 0; i < raw.length; i++) {
    const m = raw[i];
    if (typeof m !== "object" || m === null) return null;
    const role = (m as any).role, content = (m as any).content;
    if (role !== (i % 2 === 0 ? "user" : "assistant")) return null; // starts with user, strictly alternating
    if (typeof content !== "string" || !content.trim() || content.length > CHAT_MESSAGE_MAX_CHARS) return null;
    out.push({ role, content });
  }
  if (out[out.length - 1].role !== "user") return null;
  const trimmed = trimHistory(out);
  return trimmed.length ? trimmed : null;
}

async function acquireInflight(store: CasStore, sid: string, now: number): Promise<number | null> {
  const cur = await store.getWithMetadata(INFLIGHT_KEY(sid), { type: "json", consistency: "strong" });
  if (cur && now - Number(cur.data?.startedAt ?? 0) < INFLIGHT_TTL_MS) return null;
  const r = cur ? await store.setJSON(INFLIGHT_KEY(sid), { startedAt: now }, { onlyIfMatch: cur.etag }) : await store.setJSON(INFLIGHT_KEY(sid), { startedAt: now }, { onlyIfNew: true });
  return r.modified ? now : null;
}
async function releaseInflight(store: CasStore, sid: string, startedAt: number): Promise<void> {
  try {
    const cur = await store.getWithMetadata(INFLIGHT_KEY(sid), { type: "json", consistency: "strong" });
    if (cur && cur.data?.startedAt === startedAt) await store.setJSON(INFLIGHT_KEY(sid), { startedAt: 0 }, { onlyIfMatch: cur.etag });
  } catch { /* frees itself after INFLIGHT_TTL_MS */ }
}

export type TurnDeps = {
  agent: AgentEntry; model: string; messages: Message[]; send: (e: ConsoleEvent) => void; signal?: AbortSignal;
  deps: ConsoleDeps; stores: ConsoleStores; auth: Auth; ipHash: string | null; startedAt: number; requestId?: string;
};

/** The tool loop. The model can read allow-listed files and store ONE proposal; nothing here can commit. */
export async function runChatTurn(t: TurnDeps): Promise<void> {
  const { deps, send } = t;
  const convo: Message[] = [...t.messages];
  const system = `${CONSOLE_PREAMBLE}\n\n---\n\n${t.agent.systemPrompt}`;
  let proposed = 0;
  let cfg: GithubConfig | null = null;
  const repo = () => { cfg ??= deps.github(); return cfg; };

  for (let step = 0; step < MAX_TOOL_STEPS; step++) {
    const left = FUNCTION_BUDGET_MS - (deps.now() - t.startedAt);
    if (left < MIN_STEP_MS) { send({ type: "error", code: "timeout", message: "That took too long. Ask again, maybe in smaller steps." }); return; }
    const res = await deps.claude({
      model: t.model, system, messages: [...convo], maxTokens: CHAT_MAX_TOKENS, purpose: "chat", store: t.stores.runs,
      tools: [READ_FILE_TOOL, PROPOSE_CHANGE_TOOL], toolChoice: { type: "auto", disable_parallel_tool_use: true },
      stream: true, cacheSystem: t.agent.cacheSystemPrompt !== false, signal: t.signal, deadlineMs: left - 2000,
      onText: (delta) => send({ type: "text", delta }),
    });
    const toolUses = res.content.filter((b) => b.type === "tool_use");
    if (res.stopReason !== "tool_use" || toolUses.length === 0) { send({ type: "done", stopReason: res.stopReason }); return; }
    if (toolUses.some((b) => typeof b.id !== "string" || typeof b.input !== "object" || b.input === null)) {
      send({ type: "error", code: "busy", message: "Claude is busy. Try again in a minute." }); return;
    }
    convo.push({ role: "assistant", content: res.content.filter((b) => b.type === "text" || b.type === "tool_use") });

    const results: Block[] = [];
    for (const b of toolUses) {
      let content: string, isError = false;
      try {
        if (b.name === "read_file") {
          const path = allowedPathOrNull((b.input as any).path);
          if (!path) { content = "That path is not on the allow-list."; isError = true; }
          else {
            const f = await deps.readFile(repo(), path);
            if (!f.ok) { content = f.reason === "not-a-file" ? "That path is not a regular file." : "The repository can't be read right now."; isError = true; }
            else if (!f.exists) content = "This file does not exist yet. You may propose creating it.";
            else if (f.text.length > READ_FILE_MAX_CHARS) { content = "This file is too large to edit from the console."; isError = true; }
            else content = f.text;
          }
        } else if (b.name === "propose_change") {
          if (proposed >= 1) { content = "Only one proposal per message. Ask the owner to send another message for the next file."; isError = true; }
          else {
            const r = await createProposal(t.agent.name, b.input, {
              stores: toStores(t.stores), readFile: (p) => deps.readFile(repo(), p), actor: { userId: t.auth.userId, role: t.auth.role },
              sessionId: t.auth.sessionId, ipHash: t.ipHash ?? undefined, env: deps.env, schemas: deps.schemas, now: deps.now(),
            });
            content = r.toolResult; isError = !r.ok;
            if (r.ok) { proposed++; send({ type: "proposal", proposal: r.proposal }); }
          }
        } else { content = `Unknown tool ${String(b.name).slice(0, 40)}.`; isError = true; }
      } catch {
        content = "That tool is unavailable right now (repository settings). Nothing was stored."; isError = true;
      }
      results.push({ type: "tool_result", tool_use_id: b.id, content, ...(isError ? { is_error: true } : {}) });
    }
    convo.push({ role: "user", content: results });
  }
  send({ type: "error", code: "too-many-steps", message: "The agent needed too many steps. Ask again more simply." });
}

export function makeChatHandler(deps: ConsoleDeps) {
  return async (req: Request, context: any): Promise<Response> => {
    if (req.method !== "POST") return generic(405, "method", "Method not allowed.", context);
    const startedAt = deps.now();
    const a = await authenticate(deps, req, context, CHAT_AUTH);
    if (a instanceof Response) return a;
    const stores = deps.stores();
    if (!(await consoleEnabled(deps.env, stores.sessions))) return generic(503, "console-off", "Agent Console is turned off.", context);
    const body = await readBody(req, CHAT_BODY_MAX_BYTES);
    if (!body.ok) return generic(body.status, "bad-request", "That message couldn't be sent. Nothing was changed.", context);
    const b = body.value as Record<string, unknown>;
    const agent = deps.agents.find((x) => typeof b?.agent === "string" && x.name === b.agent);
    if (!agent) return generic(400, "unknown-agent", "That agent isn't available.", context);
    const messages = sanitizeHistory(b?.messages);
    if (!messages) return generic(400, "bad-request", "That conversation is too long or not valid. Start a new chat.", context);
    let model: string;
    try { model = chatModelFor(agent); } catch { return generic(500, "error", "Something went wrong. Nothing was changed.", context); }
    const lock = await acquireInflight(stores.sessions, a.sessionId, startedAt);
    if (lock === null) return generic(409, "chat-in-progress", "A reply is still being written. Wait for it, or press Stop.", context);
    await a.markSeen();

    const auth = toAuth(a);
    const ipHash = deps.ipHash(context);
    const abort = new AbortController();
    req.signal?.addEventListener?.("abort", () => abort.abort(), { once: true });
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true;
        const send = (e: ConsoleEvent) => { if (!open) return; try { controller.enqueue(encodeEvent(e)); } catch { open = false; } };
        try {
          await runChatTurn({ agent, model, messages, send, signal: abort.signal, deps, stores, auth, ipHash, startedAt, requestId: requestIdOf(context) });
        } catch (e) {
          if (e instanceof AiPausedError) send({ type: "error", code: e.reason === "monthly-cap" ? "ai-paused" : "daily-budget", message: e.ownerMessage });
          else if (e instanceof ClaudeError && e.code === "aborted") send({ type: "done", stopReason: "stopped" });
          else if (e instanceof ClaudeError) send({ type: "error", code: "busy", message: e.ownerMessage });
          else send({ type: "error", code: "error", message: `Something went wrong. Nothing was changed. (ref ${requestIdOf(context) ?? "n/a"})` });
        } finally {
          await releaseInflight(stores.sessions, a.sessionId, lock);
          open = false;
          try { controller.close(); } catch { /* already closed */ }
        }
      },
      cancel() { abort.abort(); },
    });
    return new Response(stream, { status: 200, headers: SSE_HEADERS });
  };
}

// ============================================================================================================
// GET  /api/console/proposals            list (reconciles stuck ones first, read-only towards GitHub)
// GET  /api/console/proposals/:id        one
// POST /api/console/proposals/:id/approve  {proposalId, contentHash, stepUpToken}
// POST /api/console/proposals/:id/reject
// GET  /api/console/history              audit view
const ROUTE = /^\/api\/console\/(?:proposals(?:\/([^/]+)(?:\/(approve|reject))?)?|(history))\/?$/;

export function parseRoute(pathname: string): { kind: "list" | "one" | "approve" | "reject" | "history"; id?: string } | null {
  const m = ROUTE.exec(pathname);
  if (!m) return null;
  if (m[3]) return { kind: "history" };
  if (!m[1]) return { kind: "list" };
  return { kind: (m[2] as "approve" | "reject") ?? "one", id: m[1] };
}

function historyView(entries: any[], me: string, repo: string | null) {
  const events = new Set(["approve", "reject", "propose", "reconcile"]);
  return entries.filter((e) => events.has(e?.event)).map((e) => ({
    ts: e.ts, event: e.event, outcome: e.outcome, agent: e.agent ?? null, path: e.path ?? null, proposalId: e.proposalId ?? null,
    reason: e.reason ?? null, commitSha: e.commitSha ?? null,
    commitUrl: e.commitSha && repo && /^[0-9a-f]{7,64}$/.test(e.commitSha) ? `https://github.com/${repo}/commit/${e.commitSha}` : null,
    actor: e.actor?.userId ? { you: e.actor.userId === me, role: e.actor.role ?? null, short: String(e.actor.userId).slice(0, 8) } : null,
  }));
}

export function makeProposalsHandler(deps: ConsoleDeps) {
  return async (req: Request, context: any): Promise<Response> => {
    const route = parseRoute(new URL(req.url).pathname);
    if (!route) return generic(404, "not-found", "Not found.", context);
    const isPost = route.kind === "approve" || route.kind === "reject";
    if (req.method !== (isPost ? "POST" : "GET")) return generic(405, "method", "Method not allowed.", context);
    if (route.id !== undefined && !PROPOSAL_ID_RE.test(route.id)) {
      // Still authenticate first, so a stranger learns nothing from the shape of the answer.
      const a0 = await authenticate(deps, req, context, isPost ? HIGH_RISK_AUTH : READ_AUTH);
      if (a0 instanceof Response) return a0;
      return generic(404, "not-found", "That proposal no longer exists.", context);
    }
    const a = await authenticate(deps, req, context, isPost ? HIGH_RISK_AUTH : READ_AUTH);
    if (a instanceof Response) return a;
    const stores = deps.stores();
    const st = toStores(stores);
    const now = deps.now;
    let cfg: GithubConfig | null = null;
    try { cfg = deps.github(); } catch { cfg = null; }
    const reconcile = (p: Proposal) => (cfg ? deps.reconcile(cfg, p, now()) : Promise.resolve({ action: "retry-later" } as ReconcileAction));
    const done = async (res: Response) => { if (res.status < 400) await a.markSeen(); return res; };

    if (route.kind === "list") {
      try { if (cfg) await reconcileStuck({ stores: st, reconcile, now }); } catch { /* listing still works */ }
      return done(json(200, await listProposals(stores.proposals, { now: now() })));
    }
    if (route.kind === "one") {
      let cur = await loadProposal(stores.proposals, route.id!);
      if (cur?.p.status === "committing" && cfg) { try { await reconcileOne(route.id!, { stores: st, reconcile, now }); } catch { /* keep */ } cur = await loadProposal(stores.proposals, route.id!); }
      if (!cur) return generic(404, "not-found", "That proposal no longer exists.", context);
      return done(json(200, publicProposal(cur.p, now())));
    }
    if (route.kind === "history") {
      return done(json(200, historyView(await recentAudit(stores.audit, 100), a.userId, cfg?.repo ?? null)));
    }

    const ipHash = deps.ipHash(context) ?? undefined;
    if (route.kind === "reject") {
      const r = await runReject(route.id!, toAuth(a), { stores: st, env: deps.env, now, ipHash });
      return done(json(r.status, r.body));
    }
    // approve
    if (!cfg) {
      // Checked BEFORE the step-up token is consumed: a missing setup never burns the owner's code.
      await writeAudit(stores.audit, { event: "approve", outcome: "refused", actor: { userId: a.userId, role: a.role ?? "unknown" }, sessionId: a.sessionId, ipHash, proposalId: route.id, reason: "github-not-configured" }, now());
      return generic(503, "github-not-configured", "Approve isn't set up yet (GitHub settings). Nothing was changed.", context);
    }
    const body = await readBody(req, ACTION_BODY_MAX_BYTES);
    if (!body.ok) return generic(body.status === 413 ? 413 : 400, "bad-request", "That request wasn't valid. Nothing was changed.", context);
    const githubCfg = cfg;
    const r = await runApprove(route.id!, body.value, toAuth(a), {
      stores: st, env: deps.env, consumeStepUp: deps.consumeStepUp, putFile: (p) => deps.putFile(githubCfg, p), schemas: deps.schemas, now, ipHash,
    });
    return done(json(r.status, { ...r.body, ...(r.status >= 500 ? { requestId: requestIdOf(context) } : {}) }));
  };
}

// ============================================================================================================
// Production wiring (used by the three function files). Stores per the accepted layout: proposals, audit,
// sessions (approve cap, kill-switch flag, chat in-flight lock, Garnet's session records), runs (AI budget).
export function productionConsoleDeps(agents: AgentEntry[], schemas: Record<string, unknown>): ConsoleDeps {
  const store = (name: "proposals" | "audit" | "sessions" | "runs") => openStore(getStore as any, name) as CasStore;
  const stores = () => ({ proposals: store("proposals"), audit: store("audit"), sessions: store("sessions"), runs: store("runs") });
  return {
    env: process.env,
    stores,
    auth: (req, context, opts) => requireAuth(req, context, {
      ...opts, store: store("sessions") as any,
      // 403s and ended sessions on console endpoints are audited (doc 07 §9). Garnet's entry has no token or email.
      audit: (e: any) => writeAudit(store("audit"), { event: `console-${e.event}`, outcome: "refused", reason: e.reason, actor: e.userId ? { userId: e.userId, role: e.role ?? "unknown" } : undefined, sessionId: e.sessionId, ipHash: e.ipHash ?? undefined }),
    } as any) as Promise<AuthResultLike>,
    authFailure: authFailureResponse,
    ipHash: (context) => hashIp(typeof context?.ip === "string" ? context.ip : null, process.env.SESSION_SECRET),
    consumeStepUp: (a) => consumeStepUp({ ...a, store: store("sessions") as any }),
    github: () => githubConfig(process.env),
    readFile: (cfg, path) => readFileForProposal(cfg, path),
    putFile: (cfg, p) => putProposal(cfg, p),
    reconcile: (cfg, p, now) => reconcileProposal(cfg, p, { now }),
    claude: (o) => callClaude(o),
    agents,
    schemas,
    now: Date.now,
  };
}
