// Agent Console request handlers (doc 06 §2-§5, doc 07, test plan console-approve-security). The three function
// files (console-agents.mts, console-chat.mts, console-proposals.mts) only wire production dependencies into these
// factories and export `config`; everything here takes injected deps so it is unit-tested without Netlify.
//
// Every handler: Garnet's requireAuth FIRST (Fetch-Metadata/Origin, bearer, ES256, session, role, aal2 and, for
// high-risk calls, getUser), then the console checks. lastSeen (auth.markSeen) is written only when the request
// passed every check (responses < 400; for chat: once the stream is about to start).
// Responses follow Ruby B11 through Garnet's http.mts (Wave 4, T3-2/T3-3): JSON or SSE with no-store + nosniff, no
// CORS headers; every error is {error, code, requestId} with an underscore `code` (the contract the UI maps), and
// `error` is our own fixed copy, never an upstream body. Audit goes through Garnet's audit.mts (T3-4).
import { getStore } from "@netlify/blobs";
import { allowedPathOrNull } from "./allowlist.mts";
import { openStore } from "./stores.mts";
import { requireAuth, authFailureResponse, type BlobStore, type RequireAuthOpts } from "./supabase-auth.mts";
import { consumeStepUp } from "./stepup.mts";
import { json, errorResponse, methodNotAllowed, sse, requestIdOf, readJsonBody } from "./http.mts";
import { writeAudit, recentAudit, hashIp, authAuditSink } from "./audit.mts";
import { githubConfig, putProposal, readFileForProposal, reconcileProposal } from "./github.mts";
import { callClaude } from "./claude.mts";
import { chatModelFor, isAllowedModelId, publicAgentView } from "./models.mts";
import { encodeEvent, type Block, type ConsoleEvent } from "./sse.mts";
import { trimHistory, AiPausedError, ClaudeError, type CallOptions, type CallResult, type Message } from "./claude.mts";
import type { CasStore } from "./approve-cap.mts";
import type { CommitOutcome, FileRead, GithubConfig, ReconcileAction } from "./github.mts";
import {
  PROPOSE_CHANGE_TOOL, PROPOSAL_ID_RE, consoleEnabled, createProposal, listProposals, loadProposal, publicProposal,
  reconcileOne, reconcileStuck, runApprove, runReject, type Auth, type Proposal, type Result, type Stores,
} from "./proposals.mts";

type Env = Record<string, string | undefined>;

// ---- dependency contract (production wiring lives in each function file) ----
export type AuthResultLike = { userId: string; sessionId: string; role: string | null; aal: string; markSeen(): Promise<void> };
/** The subset of Garnet's RequireAuthOpts the console chooses; store, audit sink and deps are added by the wiring. */
export type AuthOpts = Pick<RequireAuthOpts, "highRisk" | "userCheckEveryMs"> & { need: "super_admin" };
/** Route label for the auth audit sink (Garnet's authAuditSink `slot`, <= 40 chars). */
export type AuthRoute = "console-agents" | "console-chat" | "console-proposals" | "console-history" | "console-approve" | "console-reject";
export type ConsoleStores = { proposals: CasStore; audit: CasStore; sessions: CasStore; runs: CasStore };
export type AgentEntry = { name: string; displayName: string; model: string; modelId: string; personality: string; knowledgeFolder: string; systemPrompt: string; cacheSystemPrompt?: boolean };
export type ConsoleDeps = {
  env: Env;
  stores: () => ConsoleStores;
  /** Garnet's requireAuth bound to the sessions store and the audit sink for `route`. Throws on refusal. */
  auth: (req: Request, context: any, opts: AuthOpts, route: AuthRoute) => Promise<AuthResultLike>;
  authFailure: (err: unknown, requestId?: string) => Response;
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
export const CHAT_USER_CHECK_MS = 5 * 60_000;
export const CHAT_AUTH: AuthOpts = { need: "super_admin", highRisk: true, userCheckEveryMs: CHAT_USER_CHECK_MS }; // B17 / Onyx O1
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

// ---- HTTP helpers (B11, Garnet's http.mts) ----
/** Error with our own fixed copy. `code` is the UI contract (underscores). */
const fail = (status: number, code: string, requestId: string, message?: string) => errorResponse(status, code, { requestId, message });

/** A JSON body under `max` bytes. Content-Type must be application/json (stricter than readJsonBody, which allows none). */
async function readBody(req: Request, max: number): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415 }> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return { ok: false, status: 415 };
  return readJsonBody(req, max);
}

/** runApprove / runReject result -> Response: success keeps {ok, code, message, ...}; errors become {error, code, requestId, ...details}. */
export function resultResponse(r: Result, requestId: string): Response {
  if (r.status < 400) return json(r.status, r.body);
  const { ok: _ok, code, message, ...details } = r.body;
  return errorResponse(r.status, code, { requestId, message, details: Object.keys(details).length ? details : undefined });
}

async function authenticate(deps: ConsoleDeps, req: Request, context: any, opts: AuthOpts, route: AuthRoute, requestId: string): Promise<AuthResultLike | Response> {
  try { return await deps.auth(req, context, opts, route); } catch (e) { return deps.authFailure(e, requestId); } // T3-5: requestId on auth errors
}
const toAuth = (a: AuthResultLike): Auth => ({ userId: a.userId, sessionId: a.sessionId, role: a.role ?? null });
const toStores = (s: ConsoleStores): Stores => ({ proposals: s.proposals, audit: s.audit, counters: s.sessions });

// ============================================================================================================
// GET /api/console/agents
export function makeAgentsHandler(deps: ConsoleDeps) {
  return async (req: Request, context: any): Promise<Response> => {
    const rid = requestIdOf(context);
    if (req.method !== "GET") return methodNotAllowed(["GET"], rid);
    const a = await authenticate(deps, req, context, READ_AUTH, "console-agents", rid);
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
  send({ type: "error", code: "too_many_steps", message: "The agent needed too many steps. Ask again more simply." });
}

export function makeChatHandler(deps: ConsoleDeps) {
  return async (req: Request, context: any): Promise<Response> => {
    const rid = requestIdOf(context);
    if (req.method !== "POST") return methodNotAllowed(["POST"], rid);
    const startedAt = deps.now();
    const a = await authenticate(deps, req, context, CHAT_AUTH, "console-chat", rid);
    if (a instanceof Response) return a;
    const stores = deps.stores();
    if (!(await consoleEnabled(deps.env, stores.sessions))) return fail(503, "console_off", rid, "Agent Console is turned off.");
    const body = await readBody(req, CHAT_BODY_MAX_BYTES);
    if (!body.ok) return fail(body.status, "bad_request", rid, "That message couldn't be sent. Nothing was changed.");
    const b = body.value as Record<string, unknown>;
    const agent = deps.agents.find((x) => typeof b?.agent === "string" && x.name === b.agent);
    if (!agent) return fail(400, "unknown_agent", rid, "That agent isn't available.");
    const messages = sanitizeHistory(b?.messages);
    if (!messages) return fail(400, "bad_request", rid, "That conversation is too long or not valid. Start a new chat.");
    let model: string;
    try { model = chatModelFor(agent); } catch { return fail(500, "error", rid, "Something went wrong. Nothing was changed."); }
    const lock = await acquireInflight(stores.sessions, a.sessionId, startedAt);
    if (lock === null) return fail(409, "chat_in_progress", rid, "A reply is still being written. Wait for it, or press Stop.");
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
          await runChatTurn({ agent, model, messages, send, signal: abort.signal, deps, stores, auth, ipHash, startedAt, requestId: rid });
        } catch (e) {
          if (e instanceof AiPausedError) send({ type: "error", code: e.reason === "monthly-cap" ? "ai_paused" : "daily_budget", message: e.ownerMessage });
          else if (e instanceof ClaudeError && e.code === "aborted") send({ type: "done", stopReason: "stopped" });
          else if (e instanceof ClaudeError) send({ type: "error", code: "busy", message: e.ownerMessage });
          else send({ type: "error", code: "error", message: `Something went wrong. Nothing was changed. (ref ${rid})` });
        } finally {
          await releaseInflight(stores.sessions, a.sessionId, lock);
          open = false;
          try { controller.close(); } catch { /* already closed */ }
        }
      },
      cancel() { abort.abort(); },
    });
    return sse(stream);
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

const ROUTE_LABEL: Record<string, AuthRoute> = { list: "console-proposals", one: "console-proposals", history: "console-history", approve: "console-approve", reject: "console-reject" };

export function makeProposalsHandler(deps: ConsoleDeps) {
  return async (req: Request, context: any): Promise<Response> => {
    const rid = requestIdOf(context);
    const route = parseRoute(new URL(req.url).pathname);
    if (!route) return fail(404, "not_found", rid);
    const isPost = route.kind === "approve" || route.kind === "reject";
    if (req.method !== (isPost ? "POST" : "GET")) return methodNotAllowed([isPost ? "POST" : "GET"], rid);
    const label = ROUTE_LABEL[route.kind];
    if (route.id !== undefined && !PROPOSAL_ID_RE.test(route.id)) {
      // Still authenticate first, so a stranger learns nothing from the shape of the answer.
      const a0 = await authenticate(deps, req, context, isPost ? HIGH_RISK_AUTH : READ_AUTH, label, rid);
      if (a0 instanceof Response) return a0;
      return fail(404, "not_found", rid, "That proposal no longer exists.");
    }
    const a = await authenticate(deps, req, context, isPost ? HIGH_RISK_AUTH : READ_AUTH, label, rid);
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
      if (!cur) return fail(404, "not_found", rid, "That proposal no longer exists.");
      return done(json(200, publicProposal(cur.p, now())));
    }
    if (route.kind === "history") {
      return done(json(200, historyView(await recentAudit(stores.audit, 100), a.userId, cfg?.repo ?? null)));
    }

    const ipHash = deps.ipHash(context) ?? undefined;
    if (route.kind === "reject") {
      return done(resultResponse(await runReject(route.id!, toAuth(a), { stores: st, env: deps.env, now, ipHash }), rid));
    }
    // approve
    if (!cfg) {
      // Checked BEFORE the step-up token is consumed: a missing setup never burns the owner's code.
      await writeAudit(stores.audit, { event: "approve", outcome: "refused", actor: { userId: a.userId, role: a.role }, sessionId: a.sessionId, ipHash, proposalId: route.id, reason: "github-not-configured" }, now());
      return fail(503, "github_not_configured", rid, "Approve isn't set up yet (GitHub settings). Nothing was changed.");
    }
    const body = await readBody(req, ACTION_BODY_MAX_BYTES);
    if (!body.ok) return fail(body.status === 413 ? 413 : 400, "bad_request", rid, "That request wasn't valid. Nothing was changed.");
    const githubCfg = cfg;
    const r = await runApprove(route.id!, body.value, toAuth(a), {
      stores: st, env: deps.env, consumeStepUp: deps.consumeStepUp, putFile: (p) => deps.putFile(githubCfg, p), schemas: deps.schemas, now, ipHash,
    });
    return done(resultResponse(r, rid));
  };
}

// ============================================================================================================
// Production wiring (used by the three function files). Stores per the accepted layout: proposals, audit,
// sessions (approve cap, kill-switch flag, chat in-flight lock, Garnet's session records), runs (AI budget).
export function productionConsoleDeps(agents: AgentEntry[], schemas: Record<string, unknown>): ConsoleDeps {
  const store = (name: "proposals" | "audit" | "sessions" | "runs") => openStore(getStore as any, name) as CasStore & BlobStore;
  const stores = () => ({ proposals: store("proposals"), audit: store("audit"), sessions: store("sessions"), runs: store("runs") });
  return {
    env: process.env,
    stores,
    auth: (req, context, opts, route) => {
      // GG-3: typed with Garnet's RequireAuthOpts. 403s and ended sessions on console routes are audited by his sink
      // (doc 07 §9; T3-4): same event names as auth-stepup.mts, the route in `slot`, no token or email.
      const o: RequireAuthOpts = { ...opts, store: store("sessions"), audit: authAuditSink(store("audit"), { route, consoleRoute: true }) };
      return requireAuth(req, context, o);
    },
    authFailure: authFailureResponse,
    // T3-6: Garnet's hashIp reads SESSION_SECRET from Netlify.env first, then process.env.
    ipHash: (context) => hashIp(typeof context?.ip === "string" ? context.ip : null),
    consumeStepUp: (a) => consumeStepUp({ ...a, store: store("sessions") }),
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
