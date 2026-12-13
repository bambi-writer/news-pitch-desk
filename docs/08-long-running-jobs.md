# 08 · Long agent jobs within Netlify's time limits

Evidence legend: **[V]** verified in Netlify docs (2026-12-10), **[R]** recommendation, **[U]** unverified.

## 1. The limits **[V]**

| Mode | Limit | Response | Notes |
|---|---|---|---|
| Synchronous function | **60 s** | buffered, ≤ 6 MB | not configurable |
| Streaming function | **60 s**, 20 MB | `ReadableStream` body | Lambda-compat page says 10 s for legacy format; measure |
| Scheduled function | **30 s** | none | cron; no web requests |
| **Background function** | **15 min** | immediate empty **202**; return value discarded; **no streaming** | request payload ≤ **256 KB**; retried after 1 min then 2 min on error |

Also: Free, Personal and Pro (credit-based) and Enterprise plans have background functions; **Legacy plans don't** (except Enterprise). Check the plan first (doc 10).

Claude calls are I/O-bound; a long wait for tokens counts against the function clock. Rough planning figures, to be **benchmarked** in this deployment **[U]**: a short chat reply fits easily; a 400-token pitch on Sonnet is seconds; scoring ~100 headlines with Haiku is a few batched calls; multi-step agent loops (tool call → result → tool call) multiply that.

## 2. Pick the pattern by job type **[R]**

| Job | Pattern | Why |
|---|---|---|
| Chat reply (≤ ~2K tokens) | **Stream** from a sync function, cap `max_tokens` | Feels instant; fits in 60 s |
| News ingest (GDELT calls spaced ≥ 6 s + Haiku scoring + spike math) | **Scheduled fn (≤ 30 s) → background job** | GDELT pacing alone can exceed 30 s |
| Byline lookups (several article fetches) | **Background job**, per high-score story | Slow third-party sites; 8 s timeout each |
| Pitch draft (≈ 400-800 tokens) | Background job + poll (or stream if < 20 s measured) | Result is saved with the story anyway |
| Email digest (7:30 am & 2:30 pm ET, daily) | **Scheduled fn** → background job if building the digest exceeds ~20 s | One send per slot (`onlyIfNew` key) |
| Sunday Wrap-up (FRED call + Sonnet push-aheads + email) | **Scheduled fn → background job** | Model call + email can exceed 30 s |
| Faculty upload (CSV/Excel) | Sync function for small files; background job for large ones | Validate, preview, then save |
| Optional OpenAlex enrichment | On demand → background job | Pagination |
| Multi-step agent task (several tool calls, reading files, drafting a proposal) | **Background job** that checkpoints after each step | 15 min budget, resumable |
| > 15 min or very large batch | **Split into jobs** or use Anthropic **Message Batches** (50% cheaper, async) | Beyond one function's life |
| Periodic maintenance (expire proposals and sessions, prune old articles) | **Scheduled function** (≤ 30 s) that enqueues background jobs | Cron cap is short |

## 3. Background job pattern

```mermaid
sequenceDiagram
  participant UI
  participant S as start fn (sync)
  participant J as job fn (background)
  participant B as Blobs
  UI->>S: POST /api/jobs {type, inputRef}
  S->>B: create jobs/<id> {status:"queued"} (onlyIfNew)
  S->>J: POST (job id only; payload ≤256 KB)
  J-->>S: 202
  S-->>UI: {jobId}
  loop until done
    UI->>S: GET /api/jobs/<id>  (backoff 1s→2s→5s)
    S->>B: read jobs/<id> (strong consistency)
    S-->>UI: {status, progress, result?}
  end
  J->>B: running → progress… → succeeded|failed
```

Rules **[R]**:
1. **Pass only an ID** into the background function; load inputs from Blobs (256 KB payload cap). Write results to Blobs, never expect to return them.
2. **Idempotent and re-entrant.** Netlify retries failed background invocations (after 1 min, then 2 min **[V]**), so on start: read the job; if `succeeded`, exit; claim with compare-and-swap (`onlyIfMatch` on the job blob's etag); record `attempt` count; cap attempts at 3.
3. **Use strong consistency** when reading job state; the default can lag up to 60 s on updates **[V]**, which would make the UI poll a stale `queued` forever.
4. **Checkpoint**: store the message history and completed tool results after each step so a retry resumes instead of restarting (and doesn't re-bill the same Claude work).
5. **Progress without streaming:** background functions can't stream to a client, but they can *stream from Claude* internally and write partial text/progress to the job blob every few seconds (e.g. every ~2 s or N tokens); the UI shows it as it polls.
6. **Timeouts inside the job:** set an internal deadline (e.g. 13 min), pass a `timeout` to the Anthropic client, and on deadline write `status:"failed", reason:"timeout"` rather than letting the platform kill it silently.
7. **Cancellation:** the job checks a `cancelRequested` flag between steps.
8. **Expiry:** scheduled function deletes jobs older than N days.
9. **User-visible states:** queued → running (progress) → succeeded / failed (with a retry button). Announce state changes accessibly (doc 09).

Job record **[R]**:

```jsonc
{ "id": "", "type": "ingest|bylines|pitch|experts|agent_task", "status": "queued|running|succeeded|failed|cancelled",
  "attempt": 1, "createdAt": "", "updatedAt": "", "progress": { "step": 2, "of": 5, "text": "…" },
  "inputRef": "stories/<id>", "result": { "blobKey": "pitches/<id>/v1" }, "error": null,
  "cancelRequested": false, "usage": { "inputTokens": 0, "outputTokens": 0 } }
```

## 4. Streaming chat details **[R]**

- Cap `max_tokens` so the **worst case** finishes in ~40 s; abort the upstream request if the client disconnects.
- On a `tool_use` stop, the extra round-trip (our tool result back to Claude) is another call; budget two calls inside 60 s, or hand the whole turn to a background job if tools are chatty.
- If a stream is cut at the limit, the client shows the partial text with a "Continue" button that resends history (the Messages API is stateless **[V]**).
- Don't use `context.waitUntil` for long work: it extends the function but is still bound by its execution limit and still bills. **[V]**

## 5. Scheduled ingest needs the same discipline

Scheduled functions are capped at **30 s** **[V]** and GDELT wants ≥ 5 s between requests **[V2]**. The scheduled function should only: check the backoff state in `runs`, claim a run lock (`onlyIfNew` on `runs/<slot>`), and trigger the background `ingest-job` with the run ID. All GDELT calls, scoring, spike math and alert sending happen in the background job. Overlapping runs are prevented by the lock; a run that finds the previous one still `running` exits.

## 6. Cost and abuse guards for jobs **[R]**

One active job per user per type, where **user = the `super_admin`'s Supabase user id (`sub`)** (2026-12-13, doc 11); a plain `user` cannot start jobs at all. Scheduled jobs (ingest, digests, Wrap-up) have no user and keep their per-slot run locks. Daily token budget (doc 07); show estimated cost internally only; log `usage` from each response for reporting **[R]**.

**Job auth is unchanged [R]:** the sync start function checks the caller (now the Supabase bearer token + `super_admin` role, doc 11 §3e) before creating the job; the background function itself is never called with a user token. It runs only if a `queued` job record exists, it wins the claim, and `X-Job-Auth = HMAC(SESSION_SECRET, "job:"+id)` matches (M1). So a paused or down Supabase project does not stop scheduled ingest, digests or the Wrap-up (doc 11 §10).

## 7. To benchmark before committing the design

1. Median and p95 latency of a Sonnet 5.5 pitch draft and a batched Haiku scoring call from a deployed function (`cmh` region); GDELT 429 rate from Netlify.
2. Whether 60 s streaming holds in practice, and behavior at cutoff.
3. Background function start latency and polling cadence feel.
4. Blobs strong-read latency for job polling.
