// Claude Messages API over fetch, for every Function that calls Claude (console chat, scoring, pitch drafts,
// Wrap-up). No SDK (plan §1b). Called ONLY from Functions; ANTHROPIC_API_KEY never leaves this module.
//
// Order of a call: model allow-list -> max_tokens cap -> "AI paused" gate -> reserve worst-case cost in the shared
// daily budget -> POST /v1/messages (with the retry rule below) -> settle the budget with the real usage.
// Retry rule (knowledge/agent-console-engineer/examples/claude-retry.mjs, docs/claude-errors-...):
//  - 400 "...specified API usage limits" = our $10/month spend cap: NEVER retried; AiPausedError
//    ("AI paused: monthly limit reached"); the paused flag stops further calls except one probe per hour.
//  - 429 with retry-after: wait if it fits the time left; 429 without retry-after: not retried.
//  - 5xx / 529 / overloaded: short exponential backoff; x-should-retry:false obeyed; at most 2 attempts.
//  - A mid-stream error is never retried (text may already be on screen) and never shown as a final answer.
// Logs: status, request-id and purpose only. Never the prompt, the key or the raw upstream message.
import { isLocalDev, upstreamBase } from "./site.mts";
import { isAllowedModelId, MODEL_IDS } from "./models.mts";
import type { CasStore } from "./approve-cap.mts";
import {
  AI_PAUSED_MESSAGE, BUDGET_MESSAGE, aiPausedGate, budgetLimitFor, clearAiPaused, costMicros, estimateTokens, markAiPaused,
  maxCostMicros, reserveBudget, settleBudget,
} from "./budget.mts";
import { createStreamAccumulator, readClaudeStream, type Block, type StreamResult } from "./sse.mts";

export const ANTHROPIC_VERSION = "2023-06-01";
export const MAX_ATTEMPTS = 2;
export const REQUEST_TIMEOUT_MS = 45_000;
export const DEFAULT_DEADLINE_MS = 50_000; // keep ~10 s of the 60 s sync/streaming limit to answer the browser

export type Purpose = "chat" | "score" | "angles" | "pitch" | "wrapup";
/** max_tokens ceilings per purpose: a caller asking for more is clamped down. */
export const MAX_TOKENS_CAP: Readonly<Record<Purpose, number>> = { chat: 2000, score: 1500, angles: 800, pitch: 1200, wrapup: 2000 };
export const HISTORY_MAX_MESSAGES = 20;
export const HISTORY_MAX_TOKENS = 30_000;

export class ClaudeError extends Error {
  code: string; ownerMessage: string; status: number;
  constructor(code: string, ownerMessage: string, status = 0) { super(code); this.name = "ClaudeError"; this.code = code; this.ownerMessage = ownerMessage; this.status = status; }
}
/**
 * The AI must not be called right now. err.name === "AiPausedError" for BOTH reasons (Jade's ingest matches on
 * e.name and stops scoring); err.reason tells them apart:
 *  - "monthly-cap": Anthropic's $10/month spend cap (HTTP 400). Owner text "AI paused: monthly limit reached".
 *  - "daily-budget": our shared ~$0.35/ET-day budget is used up. Owner text BUDGET_MESSAGE.
 */
export class AiPausedError extends ClaudeError {
  reason: "monthly-cap" | "daily-budget";
  constructor(reason: "monthly-cap" | "daily-budget" = "monthly-cap") {
    super(reason === "monthly-cap" ? "ai-paused" : "daily-budget", reason === "monthly-cap" ? AI_PAUSED_MESSAGE : BUDGET_MESSAGE, reason === "monthly-cap" ? 400 : 429);
    this.name = "AiPausedError";
    this.reason = reason;
  }
}
/** The budget counter stayed contended (CAS retries exhausted). Not a pause: try again shortly. */
export class BudgetBusyError extends ClaudeError {
  constructor() { super("budget-busy", "Busy. Try again in a minute.", 503); this.name = "BudgetBusyError"; }
}

const BUSY = "Claude is busy. Try again in a minute.";
const GENERIC = "Something went wrong. Nothing was changed.";

/** Pure retry decision (port of the knowledge example). */
export function retryDecision(
  { status, headers = {}, errorType, message = "" }: { status: number; headers?: Record<string, string>; errorType?: string; message?: string },
  { attempt = 1, maxAttempts = MAX_ATTEMPTS, msLeft = 60_000 } = {},
): { retry: boolean; waitMs: number; ownerMessage: string | null; aiPaused?: boolean } {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  if (status === 400 && /specified (workspace )?API usage limits/i.test(message)) return { retry: false, waitMs: 0, ownerMessage: AI_PAUSED_MESSAGE, aiPaused: true };
  if (status === 429 && h["retry-after"] === undefined) return { retry: false, waitMs: 0, ownerMessage: BUSY };
  if (h["x-should-retry"] === "false") return { retry: false, waitMs: 0, ownerMessage: BUSY };
  const retryable = status === 0 || status === 429 || status === 529 || status >= 500 || errorType === "overloaded_error";
  if (!retryable || attempt >= maxAttempts) return { retry: false, waitMs: 0, ownerMessage: retryable ? BUSY : GENERIC };
  const ra = Number(h["retry-after"]);
  const waitMs = Number.isFinite(ra) && ra >= 0 ? ra * 1000 : Math.min(8000, 500 * 2 ** (attempt - 1));
  if (waitMs + 5000 > msLeft) return { retry: false, waitMs: 0, ownerMessage: BUSY };
  return { retry: true, waitMs, ownerMessage: null };
}

export type Message = { role: "user" | "assistant"; content: string | Block[] };

/** Trim a conversation to the last N messages / ~T tokens, starting on a plain user turn (never an orphan tool_result). */
export function trimHistory(messages: Message[], { maxMessages = HISTORY_MAX_MESSAGES, maxTokens = HISTORY_MAX_TOKENS } = {}): Message[] {
  let out = messages.slice(-maxMessages);
  const isPlainUser = (m: Message) => m.role === "user" && (typeof m.content === "string" || !m.content.some((b) => b?.type === "tool_result"));
  const fits = (ms: Message[]) => estimateTokens(JSON.stringify(ms)) <= maxTokens;
  while (out.length && (!isPlainUser(out[0]) || !fits(out))) out = out.slice(1);
  return out;
}

export type CallOptions = {
  model: string;                // alias ("sonnet") or allowed ID
  system?: string;
  messages: Message[];
  maxTokens: number;
  purpose: Purpose;
  store: CasStore;              // budget store ("runs"); required: no budget, no call
  tools?: unknown[];
  toolChoice?: Record<string, unknown>;
  stream?: boolean;
  cacheSystem?: boolean;        // mark the system prompt for prompt caching [U: pricing multipliers]
  onText?: (t: string) => void; // stream only
  onBlockStart?: (b: Block, index: number) => void;
  signal?: AbortSignal;
  deadlineMs?: number;          // ms from now this call may use (default 50 s)
};
export type Deps = { fetchImpl?: typeof fetch; env?: Record<string, string | undefined>; now?: () => number; sleep?: (ms: number) => Promise<void>; log?: (o: Record<string, unknown>) => void };
export type CallResult = { content: Block[]; stopReason: string | null; usage: Record<string, number>; model: string };

function resolve(model: string): string {
  const id = (MODEL_IDS as Record<string, string>)[model] ?? model;
  if (!isAllowedModelId(id)) throw new ClaudeError("model-not-allowed", GENERIC);
  return id;
}

function endpoint(env: Record<string, string | undefined>): string {
  // Never spend real money from `netlify dev`: in dev, only the local mock is allowed.
  if (env.NETLIFY_DEV === "true" && !isLocalDev(env)) throw new ClaudeError("dev-without-mocks", "AI is not available in local dev without mocks.");
  return `${upstreamBase("anthropic", env)}/v1/messages`;
}

async function readError(res: Response): Promise<{ type?: string; message?: string }> {
  try {
    const text = (await res.text()).slice(0, 4000);
    const j = JSON.parse(text);
    return { type: j?.error?.type, message: typeof j?.error?.message === "string" ? j.error.message : "" };
  } catch { return {}; }
}

export async function callClaude(o: CallOptions, deps: Deps = {}): Promise<CallResult> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = deps.log ?? ((x) => console.warn(JSON.stringify(x)));
  const started = now();
  const deadline = started + (o.deadlineMs ?? DEFAULT_DEADLINE_MS);

  const model = resolve(o.model);
  if (!o.store) throw new ClaudeError("no-budget-store", GENERIC);
  if (!Object.hasOwn(MAX_TOKENS_CAP, o.purpose)) throw new ClaudeError("bad-purpose", GENERIC);
  if (!Number.isInteger(o.maxTokens) || o.maxTokens < 1) throw new ClaudeError("bad-max-tokens", GENERIC);
  const maxTokens = Math.min(o.maxTokens, MAX_TOKENS_CAP[o.purpose]);
  const url = endpoint(env);
  const key = env.ANTHROPIC_API_KEY;
  if (!key) throw new ClaudeError("not-configured", "AI is not set up yet.");

  const gate = await aiPausedGate(o.store, now());
  if (!gate.allowed) throw new AiPausedError();

  const body: Record<string, unknown> = { model, max_tokens: maxTokens, messages: o.messages };
  if (o.system) body.system = o.cacheSystem ? [{ type: "text", text: o.system, cache_control: { type: "ephemeral" } }] : o.system;
  if (o.tools?.length) body.tools = o.tools;
  if (o.toolChoice) body.tool_choice = o.toolChoice;
  if (o.stream) body.stream = true;
  const payload = JSON.stringify(body);

  const reserved = await reserveBudget(o.store, maxCostMicros(model, estimateTokens(payload), maxTokens), { now: now(), limit: budgetLimitFor(o.purpose) });
  if (!reserved.ok) throw reserved.reason === "daily-budget" ? new AiPausedError("daily-budget") : new BudgetBusyError();
  const reservation = reserved.reservation;
  let settled = false;
  const settle = async (usage: Record<string, number> | null) => {
    if (settled) return; settled = true;
    await settleBudget(o.store, reservation, usage ? costMicros(model, usage) : 0);
  };

  try {
    for (let attempt = 1; ; attempt++) {
      const timeout = AbortSignal.timeout(Math.max(1000, Math.min(REQUEST_TIMEOUT_MS, deadline - now())));
      const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
      let res: Response;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          headers: { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION, "content-type": "application/json" },
          body: payload,
          signal,
        });
      } catch (e) {
        if (o.signal?.aborted) throw new ClaudeError("aborted", "Stopped.");
        const d = retryDecision({ status: 0 }, { attempt, msLeft: deadline - now() });
        log({ at: "claude", purpose: o.purpose, status: 0, attempt, error: (e as Error)?.name ?? "fetch-failed" });
        if (!d.retry) throw new ClaudeError("network", BUSY);
        await sleep(d.waitMs); continue;
      }
      const requestId = res.headers.get("request-id") ?? undefined;
      if (!res.ok) {
        const err = await readError(res);
        const headers = Object.fromEntries(res.headers);
        const d = retryDecision({ status: res.status, headers, errorType: err.type, message: err.message }, { attempt, msLeft: deadline - now() });
        log({ at: "claude", purpose: o.purpose, status: res.status, requestId, attempt, errorType: err.type });
        if (d.aiPaused) { await markAiPaused(o.store, now()); throw new AiPausedError(); }
        if (!d.retry) throw new ClaudeError(res.status === 429 || res.status >= 500 ? "busy" : "upstream", d.ownerMessage ?? GENERIC, res.status);
        await sleep(d.waitMs); continue;
      }

      if (gate.probe) await clearAiPaused(o.store);
      if (!o.stream) {
        const j = await res.json();
        const usage = j?.usage ?? {};
        await settle(usage);
        return { content: Array.isArray(j?.content) ? j.content : [], stopReason: j?.stop_reason ?? null, usage, model };
      }
      if (!res.body) throw new ClaudeError("busy", BUSY, 502);
      const acc = createStreamAccumulator({ onText: o.onText, onBlockStart: o.onBlockStart });
      let r: StreamResult;
      try { r = await readClaudeStream(res.body, acc, o.signal); }
      catch {
        r = acc.result();
        await settle(r.usage as unknown as Record<string, number>);
        if (o.signal?.aborted) throw new ClaudeError("aborted", "Stopped.");
        throw new ClaudeError("busy", BUSY, 502);
      }
      await settle(r.usage as unknown as Record<string, number>);
      if (r.error || !r.done) {
        log({ at: "claude", purpose: o.purpose, status: 200, requestId, streamError: r.error?.type ?? "incomplete" });
        throw new ClaudeError("busy", BUSY, 502);
      }
      return { content: r.content, stopReason: r.stopReason, usage: r.usage as unknown as Record<string, number>, model };
    }
  } finally {
    await settle(null).catch(() => {}); // a call that never got usage back releases its reservation
  }
}

/** Text of a finished reply (text blocks joined). */
export const replyText = (content: Block[]) => content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
