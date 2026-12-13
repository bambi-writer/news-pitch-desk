// Background-job helpers (doc 08, finding M1): HMAC job auth + queued-record claim with compare-and-swap.
// `store` is a Blobs store (or fakeStore). A job runs only if a queued record exists, the caller's
// X-Job-Auth matches HMAC(SESSION_SECRET, "job:" + id), and it wins the claim.
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

export const MAX_ATTEMPTS = 3;
const STRONG = { type: "json", consistency: "strong" };

export function jobAuth(secret: string, id: string): string {
  if (!secret) throw new Error("SESSION_SECRET is not set");
  return createHmac("sha256", secret).update("job:" + id).digest("hex");
}
export function verifyJobAuth(secret: string, id: string, header: string | null | undefined): boolean {
  if (!secret || !header || typeof header !== "string") return false;
  const want = Buffer.from(jobAuth(secret, id));
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const newJobId = () => randomUUID();
/** `store` is the "jobs" Blobs store: the key is the id (Onyx A12). */
export const jobKey = (id: string) => id;
export const STALE_RUNNING_MS = 90_000; // a retry may re-claim a running job idle for > 90 s (Onyx A6)
const validId = (id: string) => /^[A-Za-z0-9:_-]{1,80}$/.test(id);

export async function createJob(store: any, { id = newJobId(), type, inputRef, owner }: { id?: string; type: string; inputRef?: string; owner?: string }) {
  if (!validId(id)) throw new Error("bad job id");
  const now = new Date().toISOString();
  const rec = { id, type, status: "queued", attempt: 0, createdAt: now, updatedAt: now, progress: null, inputRef: inputRef ?? null, result: null, error: null, owner: owner ?? null };
  const { modified } = await store.setJSON(jobKey(id), rec, { onlyIfNew: true });
  return modified ? rec : null; // null = already exists
}

export async function getJob(store: any, id: string) {
  if (!validId(id)) return null;
  const cur = await store.getWithMetadata(jobKey(id), STRONG);
  return cur ? cur.data : null;
}

// Returns {ok:true, job, etag} when this invocation owns the run; {ok:false, reason} otherwise.
export async function claimJob(store: any, id: string, { secret, header }: { secret: string; header: string | null | undefined }) {
  if (!validId(id) || !verifyJobAuth(secret, id, header)) return { ok: false, reason: "unauthorized" };
  const cur = await store.getWithMetadata(jobKey(id), STRONG);
  if (!cur) return { ok: false, reason: "no queued record" };
  const job = cur.data;
  if (job.status === "succeeded" || job.status === "cancelled") return { ok: false, reason: "already finished" };
  if (job.status === "running" && Date.now() - Date.parse(job.updatedAt) < STALE_RUNNING_MS) return { ok: false, reason: "already running" };
  if (job.attempt >= MAX_ATTEMPTS) {
    await store.setJSON(jobKey(id), { ...job, status: "failed", error: "too many attempts", updatedAt: new Date().toISOString() }, { onlyIfMatch: cur.etag });
    return { ok: false, reason: "too many attempts" };
  }
  const next = { ...job, status: "running", attempt: job.attempt + 1, updatedAt: new Date().toISOString() };
  const w = await store.setJSON(jobKey(id), next, { onlyIfMatch: cur.etag });
  if (!w.modified) return { ok: false, reason: "lost the claim" };
  return { ok: true, job: next, etag: w.etag };
}

async function update(store: any, id: string, patch: Record<string, unknown>) {
  for (let i = 0; i < 5; i++) {
    const cur = await store.getWithMetadata(jobKey(id), STRONG);
    if (!cur) return false;
    if (cur.data.status === "cancelled") return false;
    const w = await store.setJSON(jobKey(id), { ...cur.data, ...patch, updatedAt: new Date().toISOString() }, { onlyIfMatch: cur.etag });
    if (w.modified) return true;
  }
  return false;
}
export const setProgress = (store: any, id: string, progress: unknown) => update(store, id, { progress });
export const finishJob = (store: any, id: string, result: unknown) => update(store, id, { status: "succeeded", result, error: null });
// error text is stored for the owner: pass a short sanitised message, never a stack, key or header.
export const failJob = (store: any, id: string, error: string) => update(store, id, { status: "failed", error: String(error).slice(0, 200) });
export async function requestCancel(store: any, id: string) { return update(store, id, { cancelRequested: true }); }

// Public view for GET /api/jobs/:id (no inputRef internals beyond what the UI needs).
export function publicJob(job: any) {
  if (!job) return null;
  const { id, type, status, progress, result, error, attempt, createdAt, updatedAt } = job;
  return { id, type, status, progress, result, error, attempt, createdAt, updatedAt };
}

// Run lock in the "runs" store (e.g. "digest/2026-12-13-am"): true only for the first caller.
export async function claimRun(store: any, runId: string, extra: Record<string, unknown> = {}) {
  const { modified } = await store.setJSON(runId, { status: "started", at: new Date().toISOString(), ...extra }, { onlyIfNew: true });
  return modified;
}

// ---- API response helper (Ruby B11): no-store, nosniff, JSON, no CORS, generic errors with a request id ----
export function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extraHeaders } });
}
export function errorResponse(status: number, message: string, requestId?: string, extra: Record<string, unknown> = {}): Response {
  return jsonResponse({ error: message, ...(requestId ? { requestId } : {}), ...extra }, status);
}
