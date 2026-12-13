// API response helper (Ruby B11). Owner: Garnet. Used by every /api/* Function (Topaz, Jade, Garnet).
// Every response: Cache-Control no-store, X-Content-Type-Options nosniff, Content-Type application/json
// (text/event-stream for chat), NO CORS headers (no Access-Control-*), generic errors with a requestId,
// never an upstream body, stack, token or env value.
import { randomBytes } from "node:crypto";

export const API_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});
export const SSE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-accel-buffering": "no",
});

const RID = /^[A-Za-z0-9_-]{1,64}$/;
/** Netlify's context.requestId when it looks safe, else a fresh random id. Never taken from request headers. */
export function requestIdOf(context: any): string {
  const r = context?.requestId;
  return typeof r === "string" && RID.test(r) ? r : randomBytes(8).toString("hex");
}

/** Copy only safe extra headers; drop CORS, cookies, and anything that would override the fixed set. */
function mergeHeaders(base: Readonly<Record<string, string>>, extra?: Record<string, string>): Headers {
  const h = new Headers(base);
  for (const [k, v] of Object.entries(extra ?? {})) {
    const n = k.toLowerCase();
    if (n.startsWith("access-control-") || n === "set-cookie" || n in base) continue;
    if (/[\r\n]/.test(String(v))) continue;
    h.set(n, String(v));
  }
  return h;
}

/** JSON success (or any JSON body you built yourself). */
export function json(status: number, body: unknown, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body ?? null), { status, headers: mergeHeaders(API_HEADERS, extraHeaders) });
}

const GENERIC: Record<number, string> = {
  400: "That request wasn't valid.", 401: "Please sign in again.", 403: "You don't have access to this.",
  404: "Not found.", 405: "That method isn't allowed here.", 409: "That changed while you were working. Reload and try again.",
  410: "That has expired.", 413: "That's too large.", 415: "That file type isn't supported.", 429: "Too many tries. Wait a minute, then try again.",
  500: "Something went wrong. Try again.", 502: "A service we rely on didn't answer. Try again shortly.",
  503: "This is unavailable right now. Try again shortly.",
};
const CODE = /^[a-z0-9_-]{1,40}$/;

/**
 * Generic error: {error, code, requestId}. `code` is a short machine word the UI maps to copy (must match
 * /^[a-z0-9_-]{1,40}$/, else "error"). `message` may override the text ONLY with your own fixed copy,
 * never an upstream body or exception text.
 */
export function errorResponse(status: number, code: string, { requestId, message, extraHeaders, details }:
  { requestId?: string; message?: string; extraHeaders?: Record<string, string>; details?: Record<string, unknown> } = {}): Response {
  const body: Record<string, unknown> = {
    error: message ?? GENERIC[status] ?? GENERIC[500],
    code: CODE.test(code) ? code : "error",
    requestId: requestId && RID.test(requestId) ? requestId : randomBytes(8).toString("hex"),
  };
  if (details) for (const [k, v] of Object.entries(details)) if (!(k in body)) body[k] = v;
  return json(status, body, extraHeaders);
}

export function methodNotAllowed(allow: string[], requestId?: string): Response {
  return errorResponse(405, "method_not_allowed", { requestId, extraHeaders: { allow: allow.join(", ") } });
}

/** SSE response with the fixed headers. */
export function sse(stream: ReadableStream, status = 200): Response {
  return new Response(stream, { status, headers: mergeHeaders(SSE_HEADERS) });
}

/** Enforce the B11 headers on a Response someone else built (strips CORS / cookies, forces no-store + nosniff). */
export function withApiHeaders(res: Response): Response {
  const isSse = (res.headers.get("content-type") ?? "").startsWith("text/event-stream");
  const h = new Headers();
  for (const [k, v] of res.headers) {
    if (k.startsWith("access-control-") || k === "set-cookie") continue;
    h.set(k, v);
  }
  for (const [k, v] of Object.entries(isSse ? SSE_HEADERS : API_HEADERS)) {
    if (k === "content-type" && h.has("content-type") && !isSse && h.get("content-type")!.startsWith("application/json")) continue;
    h.set(k, v);
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

/** Read a JSON body with a byte cap; null on any problem (caller answers 400/413). */
export async function readJsonBody(req: Request, maxBytes = 16 * 1024): Promise<{ ok: true; value: unknown } | { ok: false; status: 400 | 413 | 415 }> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  if (ct && !ct.startsWith("application/json")) return { ok: false, status: 415 };
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 };
  let text: string;
  try {
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.byteLength > maxBytes) return { ok: false, status: 413 };
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch { return { ok: false, status: 400 }; }
  if (!text.trim()) return { ok: true, value: {} };
  try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, status: 400 }; }
}
