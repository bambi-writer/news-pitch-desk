# 05 · Architecture: static site + Netlify Functions

Evidence legend: **[V]** verified in Netlify/Claude docs (2026-12-10), **[R]** recommendation, **[U]** unverified.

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
  F1 & F2 --> CAL[Calendly API]
  F1 & F2 --> CLD[Claude API]
  F1 --> GH[GitHub Contents API]
  CALW[Calendly webhooks] --> F1
  GH -->|push → build| Netlify
```

Principles **[R]**:
1. **The browser holds no secrets.** Every third-party call (Calendly, Claude, GitHub) is made from a function; keys come from env vars.
2. **Static first.** The PWA is plain static output (vanilla/Preact/Vite, framework left to the build team) served from the CDN; functions exist only for things that need a secret, a webhook endpoint, or server-side validation.
3. **State lives in Blobs** (booking requests, job records, agent proposals, audit log). No separate database for v1.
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
│  ├─ booking/             # intake, slot picker, status
│  ├─ script/              # script preview
│  └─ console/             # Agent Console UI (doc 06)
├─ netlify/functions/
│  ├─ slots.mts            # GET availability (Calendly)
│  ├─ requests.mts         # create/list/get booking requests
│  ├─ confirm-booking.mts  # producer action → POST /invitees
│  ├─ calendly-webhook.mts
│  ├─ script-generate.mts  # background: Claude → Blobs
│  ├─ jobs.mts             # job status polling
│  ├─ console-login.mts / console-agents.mts / console-chat.mts
│  ├─ console-proposals.mts  # list / approve / reject
│  └─ _lib/                # auth, allowlist, rate limit, calendly, github, claude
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

Background mode: `export const config = { background: true, path: "/api/jobs/script" }`: the client gets an immediate **empty `202`**, the handler's return value is discarded, there is **no streaming**, failures retry after 1 min then 2 min. Available on credit-based plans (Free, Personal, Pro) and Enterprise; **not on Legacy plans except Enterprise.** **[V]** → check which plan the college team is on.

Built-in rate limiting in function `config` **[V]**: `rateLimit: { windowLimit, windowSize, aggregateBy: ["ip","domain"] }`. Rules for functions **cannot** go in `netlify.toml`; enforcement can lag up to 10 s; rule counts per project: 2 (Free/Personal), 5 (Pro/Enterprise), 100 (Enterprise HP Edge). `windowSize` max 180 s.

## 4. Netlify Blobs **[V]**

Key/value store, "optimized for frequent reads and infrequent writes", available in functions, edge functions, build plugins, and CLI.

- `getStore("name")` → **site-wide** store; persists across deploys and deploy contexts. `getDeployStore()` → per-deploy (wiped with deploy; don't use for bookings).
- **Last write wins** on the same key. Use `set(key, value, { onlyIfNew: true })` to claim a key and `{ onlyIfMatch: etag }` for compare-and-swap. This is our concurrency primitive for job locks and counters.
- **Consistency:** by default a new blob is globally available immediately, but **updates and deletes can take up to 60 s** to propagate; opt in to **`consistency: "strong"`** per store or per read. Use strong for job status, sessions, and rate-limit counters.
- Limits: store name ≈ 64 bytes, key ≤ 600 bytes, no leading `/`, object ≤ 5 GB, metadata ≤ 2 KB. Not a query engine: design keys for direct lookup (`requests/<id>`, `jobs/<id>`, `proposals/<id>`, `audit/<yyyy-mm-dd>/<ts>`), keep small index blobs for lists.

Proposed stores **[R]**:

| Store | Contents | Strong reads? |
|---|---|---|
| `requests` | booking request records | on write paths |
| `scripts` | script drafts/versions | no |
| `jobs` | background job records | **yes** |
| `proposals` | agent change proposals + diffs | **yes** |
| `sessions` / `ratelimit` | console sessions, counters | **yes** |
| `audit` | append-only events | no |

⚠ Blobs is **not** transactional and holds personal data (guest names/emails). Retention and public-records rules apply (doc 01 §7).

Netlify also lists a **Netlify Database** option (`@netlify/database`) in the Functions overview **[V]**; we did not research it. If relational queries become necessary (reporting across bookings), evaluate it before adding an external DB. **[U]**

## 5. Environment variables **[V]**

- Set in the **Netlify UI/CLI/API**, not in `netlify.toml`. Variables in `netlify.toml` live in the repo, and they *override* UI values with the same key.
- Keys: alphanumeric + underscore, start with a letter, ≤255 chars; **values ≤ 5,000 chars**.
- **Scopes** (Builds / Functions / Runtime / Post processing) limit exposure: set secrets to **Functions** scope only. *Scopes are a Pro/Enterprise feature*, so on lower plans variables apply to all scopes including builds **[V]**.
- Mark secrets with **"Contains secret values"** (Secrets Controller). Plan availability **[U]**.
- Values can differ per deploy context (Production vs Deploy Preview). Use test credentials for previews.
- Local dev: `netlify dev` or the `@netlify/vite-plugin`; "Local development" values can't be marked secret. **[V]**

| Variable | Used by | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | chat, script jobs | Functions scope; set a monthly spend cap in the Anthropic console **[U]** |
| `CALENDLY_PAT`, `CALENDLY_WEBHOOK_KEY`, `CALENDLY_*` URIs | Calendly functions | doc 02 |
| `GITHUB_TOKEN` | proposal approval commit | fine-grained PAT, one repo (doc 07) |
| `GITHUB_REPO` (`owner/name`), `GITHUB_BRANCH` | same | non-secret |
| `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` | console auth | doc 07 |
| `CONSOLE_ENABLED` | kill switch | `false` disables all console endpoints |

## 6. Claude API usage from functions **[V]**

- **Messages API is stateless**: send the whole conversation each request. Assistant turns containing `thinking` or `tool_use` blocks must be sent back unchanged.
- **Streaming:** `stream: true` returns SSE with `message_start`, per-block `content_block_start/delta/stop`, `message_delta`, `message_stop`. SDK helper: `client.messages.stream(...)`. A function can return a `ReadableStream` body to pass tokens straight to the browser (Netlify's streaming example does exactly that with another provider).
- **Tool use:** the model responds with `stop_reason: "tool_use"` and one or more `tool_use` blocks; our code runs them and replies with `tool_result` blocks. Always handle `max_tokens` (truncated tool call) and refusals via `stop_reason`.
- **Models (IDs verified):** `claude-fable-5-2` ($8/$40 per MTok), `claude-opus-5-5` ($4/$20), `claude-sonnet-5-5` ($2/$10), `claude-haiku-5-5` ($0.10/$0.50). All have 1M-token context and up to 128K output. Batch API is 50% off; cache reads are a small fraction of input price.
- Package: `@anthropic-ai/sdk`. Pin model IDs in one config file; map agent `model:` values to IDs there (doc 06).

## 7. Deploy flow

Netlify is connected to the GitHub repo (continuous deployment): push to the production branch → build → deploy. Static output and functions deploy atomically and are immutable per deploy; rollbacks are instant. **[V]** An approved agent commit therefore *is* the redeploy trigger. No Netlify API token is needed. **[R]**

## 8. Local dev and CI **[R]**

`netlify dev` (or Vite plugin) emulates functions, Blobs and env vars. CI runs unit + integration tests and the a11y suite on every PR and Deploy Preview (doc 09).
