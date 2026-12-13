# 05 · Architecture: static site + Netlify Functions

Evidence legend: **[V]** verified in Netlify/Claude docs (2026-12-10), **[R]** recommendation, **[U]** unverified.


> **Plan decision (owner, 2026-12-10): Netlify Free plan for now.** Implications: background and scheduled functions are available on credit-based plans including Free **[V]**; **2 rate-limit rules** per project (rule 1: `auth-login.mts` for login, step-up and logout; rule 2: console chat); **no env-var scopes**, so secrets are visible to builds too; watch usage credits. Revisit if the app outgrows Free.

## 1. Shape

```mermaid
flowchart LR
  subgraph Browser["Phone / browser (PWA)"]
    UI[Static app shell + service worker]
  end
  subgraph Netlify
    CDN[Static files on CDN]
    F1[/api/* sync functions/]
    F2[/api/jobs/* background functions/]
    BL[(Netlify Blobs)]
    ENV{{Env vars: secrets}}
  end
  UI -->|HTML/JS/CSS| CDN
  UI -->|fetch JSON / SSE| F1
  F1 --> BL
  F1 -->|202 + job id| F2
  F2 --> BL
  UI -->|poll job status| F1
  F2 --> GD[GDELT news API]
  F2 --> OA[OpenAlex API<br/>optional enrichment]
  F2 --> FRED[FRED release calendar]
  F2 --> NEWS[News article pages<br/>byline lookup]
  F2 --> PUSH[Web Push services<br/>optional]
  F2 --> MAIL[Resend email API]
  F1 & F2 --> CLD[Claude API]
  F1 --> GH[GitHub Contents API]
  SCH[Scheduled fns: ingest every 30 min,<br/>digests 2×/day, Sunday wrap-up] --> F2
  GH -->|push → build| Netlify
```

Principles **[R]**:
1. **The browser holds no secrets.** Every third-party call (GDELT, FRED, Resend, Claude, GitHub, optional OpenAlex and push) is made from a function; keys come from env vars.
2. **Static first.** The PWA is plain static output (vanilla/Preact/Vite, framework left to the build team) served from the CDN; functions exist only for things that need a secret, a webhook endpoint, or server-side validation.
3. **State lives in Blobs** (articles, stories, experts, reporters, pitches, alerts, job records, agent proposals, audit log). No separate database for v1.
4. **Anything that can exceed ~25 s runs as a background job** (doc 08).

## 2. Proposed repo layout **[R]**

```
/
├─ netlify.toml
├─ package.json            # build script also emits agents.json (doc 06)
├─ .claude/agents/*.md     # agent definitions (read at build time)
├─ docs/                   # this folder
├─ public/                 # manifest.webmanifest, icons, sw.js, offline.html
├─ src/                    # PWA UI
│  ├─ today/               # ranked opportunities
│  ├─ story/               # story detail, expert + reporter suggestions, pitch draft
│  ├─ reporters/ experts/ beats/ alerts/
│  └─ console/             # Agent Console UI (doc 06)
├─ netlify/functions/
│  ├─ ingest-schedule.mts  # schedule: "*/30 * * * *" (≤30 s) → triggers ingest job
│  ├─ ingest-job.mts       # background: GDELT → dedupe/cluster → Haiku score → spikes → alerts
│  ├─ bylines-job.mts      # background: fetch article pages for high-score stories
│  ├─ experts-enrich.mts   # on demand → background OpenAlex enrichment (optional)
│  ├─ pitch-draft.mts      # background: Claude Sonnet pitch for a story/expert/reporter
│  ├─ api.mts              # read endpoints: stories, reporters, experts, alerts (owner session)
│  ├─ push-subscribe.mts   # save/delete push subscription
│  ├─ alert-digest.mts     # schedule → 7:30 am & 2:30 pm ET email digests, every day (DST-safe, once per slot)
│  ├─ weekly-wrap.mts      # Sunday ~5 pm ET → background job: weekend recap → push-aheads for missed angles (+ FRED/calendar hooks)
│  ├─ experts-import.mts   # owner uploads faculty CSV/Excel → validate → Blobs
│  ├─ auth-login.mts       # one login for app + console (owner, 2026-12-13): /api/auth/login, /api/auth/step-up, /api/auth/logout; rate-limit rule 1 (~10/min/IP); doc 07 §3
│  │                       #   (if one rule can't cover several paths [U], use a single /api/auth path with the action in the body)
│  ├─ jobs.mts             # job status polling
│  ├─ console-agents.mts / console-chat.mts   # console-chat carries rate-limit rule 2 (~20/min/IP)
│  ├─ console-proposals.mts  # list / approve / reject; approve needs a step-up token; no Netlify rule, in-app limits (doc 07 §7)
│  └─ _lib/                # auth, allowlist, rate limit, gdelt, fred, email, openalex, bylines, push, github, claude
└─ tests/
```

## 3. Function facts that drive the design **[V]**

Default function settings (Netlify "Configuration for functions"):

| Setting | Value |
|---|---|
| **Synchronous** execution limit | **60 s** (not configurable) |
| **Scheduled** execution limit | **30 s** |
| **Background** execution limit | **15 min** |
| Buffered request/response payload | **6 MB** (binary base64 adds ~30%, so ~4.5 MB effective) |
| **Streamed** response | **20 MB**, **60 s** execution limit (Functions API reference) |
| Background request/response payload | **256 KB** |
| Memory default | 1024 MB (configurable; up to 4 GB on Pro/Enterprise) |
| Default region | `cmh` (US East, Ohio) for sites created after Oct 4, 2023 |

⚠ **Discrepancy:** the *Lambda compatibility* page still says streaming has a "10 second execution limit". The current Functions API reference says 60 s. Use the modern `Request → Response` handler (`export default async (req, context)`) and **measure** in a deployed function before relying on 60 s.

Handler shape **[V]**:

```ts
import type { Config, Context } from "@netlify/functions";
export default async (req: Request, context: Context) => new Response("ok");
export const config: Config = { path: "/api/hello", method: "GET" };
```

Useful `Context` members: `cookies.get/set/delete` (sessions), `ip` (rate limiting), `waitUntil()` (work after the response; still bound by the execution limit), `requestId`, `deploy.context`. **[V]**
Cookie caveat: `netlify.app` is on the Public Suffix List, so cross-subdomain cookies need a **custom domain**. Single-host cookies are fine. **[V]**

Background mode: `export const config = { background: true, path: "/api/jobs/pitch" }`: the client gets an immediate **empty `202`**, the handler's return value is discarded, there is **no streaming**, failures retry after 1 min then 2 min. Available on credit-based plans (Free, Personal, Pro) and Enterprise; **not on Legacy plans except Enterprise.** **[V]** → check which plan the college team is on.

Built-in rate limiting in function `config` **[V]**: `rateLimit: { windowLimit, windowSize, aggregateBy: ["ip","domain"] }`. Rules for functions **cannot** go in `netlify.toml`; enforcement can lag up to 10 s; rule counts per project: 2 (Free/Personal), 5 (Pro/Enterprise), 100 (Enterprise HP Edge). `windowSize` max 180 s. Whether one `rateLimit` on a function with several `path` entries counts as one rule and covers all of them is **[U]** (see knowledge/netlify-engineer/docs/netlify-rate-limiting.md).

## 4. Netlify Blobs **[V]**

Key/value store, "optimized for frequent reads and infrequent writes", available in functions, edge functions, build plugins, and CLI.

- `getStore("name")` → **site-wide** store; persists across deploys and deploy contexts. `getDeployStore()` → per-deploy (wiped with deploy; don't use for app data).
- **Last write wins** on the same key. Use `set(key, value, { onlyIfNew: true })` to claim a key and `{ onlyIfMatch: etag }` for compare-and-swap. This is our concurrency primitive for job locks and counters.
- **Consistency:** by default a new blob is globally available immediately, but **updates and deletes can take up to 60 s** to propagate; opt in to **`consistency: "strong"`** per store or per read. Use strong for job status, sessions, and rate-limit counters.
- Limits: store name ≈ 64 bytes, key ≤ 600 bytes, no leading `/`, object ≤ 5 GB, metadata ≤ 2 KB. Not a query engine: design keys for direct lookup (`requests/<id>`, `jobs/<id>`, `proposals/<id>`, `audit/<yyyy-mm-dd>/<ts>`), keep small index blobs for lists.

Proposed stores **[R]**:

| Store | Contents | Strong reads? |
|---|---|---|
| `articles`, `stories` | ingested news, clustered stories, scores | on dedupe writes |
| `experts`, `reporters` | auto-built directories + owner curation | on owner edits |
| `pitches`, `alerts`, `push` | drafts, alert log, push subscriptions | `push`: yes |
| `baselines`, `runs` | spike baselines per beat; ingest run log, 429 backoff state | **yes** |
| `jobs` | background job records | **yes** |
| `proposals` | agent change proposals + diffs | **yes** |
| `sessions` / `ratelimit` | owner sessions (app + console, one login), single-use step-up tokens; shared failed-login/step-up counter, daily approve counter, console kill-switch flag | **yes** |
| `audit` | append-only events | no |

⚠ Blobs is **not** transactional and holds reporter names and the owner's notes. Public-records rules may apply (doc 01 §9, doc 03 Part C).

Netlify also lists a **Netlify Database** option (`@netlify/database`) in the Functions overview **[V]**; we did not research it. If relational queries become necessary (e.g. reporting across stories and pitches), evaluate it before adding an external DB. **[U]**

## 5. Environment variables **[V]**

- Set in the **Netlify UI/CLI/API**, not in `netlify.toml`. Variables in `netlify.toml` live in the repo, and they *override* UI values with the same key.
- Keys: alphanumeric + underscore, start with a letter, ≤255 chars; **values ≤ 5,000 chars**.
- **Scopes** (Builds / Functions / Runtime / Post processing) limit exposure: set secrets to **Functions** scope only. *Scopes are a Pro/Enterprise feature*, so on lower plans variables apply to all scopes including builds **[V]**.
- Mark secrets with **"Contains secret values"** (Secrets Controller). Plan availability **[U]**.
- Values can differ per deploy context (Production vs Deploy Preview). Use test credentials for previews.
- Local dev: `netlify dev` or the `@netlify/vite-plugin`; "Local development" values can't be marked secret. **[V]**

| Variable | Used by | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | scoring, pitch drafts, console chat | Functions scope; monthly spend cap **$10** in the Claude Console, Spending → Spend limits (owner, 2026-12-13 **[V]**; steps in how-to-set-anthropic-spend-cap.md) |
| `OPENALEX_API_KEY` | optional expert enrichment | doc 03 (free key, $1/day) |
| `RESEND_API_KEY` | alert emails | Functions scope; free plan 3,000/month **[V]** |
| `ALERT_EMAIL_TO`, `ALERT_EMAIL_FROM` | digest and alert emails | recipient (owner's university inbox) stays out of the repo; the only email recipient |
| `FRED_API_KEY` | Sunday push-ahead calendar | free key, doc 02 §5b **[V]** |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | web push | doc 04 §2a |
| `APP_PASSWORD_HASH` | the one owner login (app and Agent Console) and the step-up re-entry before Approve | scrypt hash, doc 07 §3; there is no `CONSOLE_PASSWORD_HASH` (dropped 2026-12-13) |
| *(none for GDELT)* | news | no key required |
| `GITHUB_TOKEN` | proposal approval commit | fine-grained PAT, one repo (doc 07) |
| `GITHUB_REPO` (`bambi-writer/news-pitch-desk`), `GITHUB_BRANCH` (`main`) | same | non-secret |
| `SESSION_SECRET` | HMAC key for the CSRF token (`HMAC(SESSION_SECRET, sessionId)`) and any signed values; sessions themselves are random IDs stored server-side | doc 07 §3 |
| `CONSOLE_ENABLED` | console kill switch | `false` disables console chat, step-up for approve, approve and reject; **not** app login (doc 07 §7). Needs a redeploy **[U]**; a Blobs flag is the instant switch |

## 6. Claude API usage from functions **[V]**

- **Messages API is stateless**: send the whole conversation each request. Assistant turns containing `thinking` or `tool_use` blocks must be sent back unchanged.
- **Streaming:** `stream: true` returns SSE with `message_start`, per-block `content_block_start/delta/stop`, `message_delta`, `message_stop`. SDK helper: `client.messages.stream(...)`. A function can return a `ReadableStream` body to pass tokens straight to the browser (Netlify's streaming example does exactly that with another provider).
- **Tool use:** the model responds with `stop_reason: "tool_use"` and one or more `tool_use` blocks; our code runs them and replies with `tool_result` blocks. Always handle `max_tokens` (truncated tool call) and refusals via `stop_reason`.
- **Models (IDs verified):** `claude-fable-5-2` ($8/$40 per MTok), `claude-opus-5-5` ($4/$20), `claude-sonnet-5-5` ($2/$10), `claude-haiku-5-5` ($0.10/$0.50). All have 1M-token context and up to 128K output. Batch API is 50% off; cache reads are a small fraction of input price.
- Package: `@anthropic-ai/sdk`. Pin model IDs in one config file; map agent `model:` values to IDs there (doc 06).

## 7. Deploy flow

Netlify is connected to the GitHub repo (continuous deployment): push to the production branch → build → deploy. Static output and functions deploy atomically and are immutable per deploy; rollbacks are instant. **[V]** An owner-approved agent commit goes straight to `main` and *is* the production deploy trigger (doc 06). No Netlify API token is needed. **[R]**

## 8. Local dev and CI **[R]**

`netlify dev` (or Vite plugin) emulates functions, Blobs and env vars. CI runs unit + integration tests and the a11y suite on every PR and Deploy Preview (doc 09).
