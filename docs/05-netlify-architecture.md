# 05 · Architecture: static site + Netlify Functions

Evidence legend: **[V]** verified in Netlify/Claude docs (2026-12-10; Supabase docs 2026-12-13), **[R]** recommendation, **[U]** unverified.

> **Accounts (owner, 2026-12-13): Supabase Auth** handles sign-up, log-in (email + password, Google), password reset and the `profiles` role table. It holds **accounts and roles only**; all app data stays in Netlify Blobs. Design: [doc 11](11-supabase-auth.md). The single-password login (`auth-login.mts`, `APP_PASSWORD_HASH`) was **replaced 2026-12-13**.


> **Plan decision (owner, 2026-12-10): Netlify Free plan for now.** Implications: background and scheduled functions are available on credit-based plans including Free **[V]**; **2 rate-limit rules** per project (rule 1: `auth-stepup.mts` for step-up and logout; rule 2: console chat; sign-in itself is rate-limited by Supabase, doc 11 §8); **no env-var scopes**, so secrets are visible to builds too; watch usage credits. Revisit if the app outgrows Free.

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
  SB[(Supabase Auth<br/>accounts + profiles.role only)]
  UI -->|HTML/JS/CSS| CDN
  UI -->|sign up / log in / Google / reset<br/>publishable key, PKCE| SB
  UI -->|fetch JSON / SSE<br/>Authorization: Bearer| F1
  F1 -->|verify ES256 JWT via JWKS,<br/>read own role (RLS)| SB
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
1. **The browser holds no secrets.** Every third-party call (GDELT, FRED, Resend, Claude, GitHub, optional OpenAlex and push) is made from a function; keys come from env vars. The one exception is sign-in: the browser talks to Supabase Auth with the **publishable** key, which is not a secret (RLS limits it) (doc 11).
2. **Static first.** The PWA is plain static output (vanilla/Preact/Vite, framework left to the build team) served from the CDN; functions exist only for things that need a secret, a webhook endpoint, or server-side validation.
3. **State lives in Blobs** (articles, stories, experts, reporters, pitches, alerts, job records, agent proposals, audit log). Supabase holds only accounts and `profiles.role` (doc 11); no app data goes there **[R]**.
4. **Anything that can exceed ~25 s runs as a background job** (doc 08).
5. **Strict CSP on every page** (Ruby R2, 2026-12-13; set in `netlify.toml` / `_headers` for static files, and by Functions on their own responses): `default-src 'self'; script-src 'self'; connect-src 'self' https://<ref>.supabase.co; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`. No inline, third-party or CDN scripts; dependencies pinned by the lockfile; model and news text rendered with `textContent` only. This is what makes supabase-js's default `localStorage` session acceptable (doc 11 §6). Google sign-in is a top-level redirect, so it needs no CSP entry **[R]**.

## 2. Proposed repo layout **[R]**

```
/
├─ netlify.toml
├─ package.json            # build script also emits agents.json (doc 06)
├─ .claude/agents/*.md     # agent definitions (read at build time)
├─ docs/                   # this folder
├─ supabase/migrations/    # 20261213000000_profiles.sql: profiles table, grants, RLS, new-user trigger, one-super_admin unique index (doc 11 §4); run once by the owner, never by the app; console deny list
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
│  ├─ api.mts              # read endpoints: stories, reporters, experts, alerts (super_admin); GET /api/me answers any signed-in user with their role
│  ├─ push-subscribe.mts   # save/delete push subscription
│  ├─ alert-digest.mts     # schedule → 7:30 am & 2:30 pm ET email digests, every day (DST-safe, once per slot)
│  ├─ weekly-wrap.mts      # Sunday ~5 pm ET → background job: weekend recap → push-aheads for missed angles (+ FRED/calendar hooks)
│  ├─ experts-import.mts   # owner uploads faculty CSV/Excel → validate → Blobs
│  ├─ auth-stepup.mts      # two paths: POST /api/auth/step-up (fresh TOTP, aal2 → single-use token; TOTP only, R1) and
│  │                       #   POST /api/auth/logout (ended tombstone + getUser; {everywhere:true} from super_admin also sets auth/not-before);
│  │                       #   rate-limit rule 1 (~10/min/IP); doc 11 §3f, §6
│  │                       #   (if one rule can't cover several paths [U], use a single /api/auth path with the action in the body)
│  │                       #   replaces auth-login.mts (replaced 2026-12-13); log-in itself happens in the browser against Supabase
│  ├─ jobs.mts             # job status polling
│  ├─ console-agents.mts / console-chat.mts   # console-chat carries rate-limit rule 2 (~20/min/IP)
│  ├─ console-proposals.mts  # list / approve / reject; approve needs a step-up token; no Netlify rule, in-app limits (doc 07 §7)
│  └─ _lib/                # supabase-auth.mts (every request, doc 11 §3e order: Fetch-Metadata/Origin → bearer → ES256 verify
│                          #   with node:crypto + JWKS (iss/aud pinned, no exp grace) → session ended/not-before/idle/absolute →
│                          #   role under RLS → aal2 for super_admin → getUser on high-risk → lastSeen last),
│                          #   allowlist, rate limit, gdelt, fred, email, openalex, bylines, push, github, claude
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

Useful `Context` members: `cookies` (not used for auth since 2026-12-13: the Supabase access token comes as a bearer header), `ip` (rate limiting), `waitUntil()` (work after the response; still bound by the execution limit), `requestId`, `deploy.context`. **[V]**
Cookie caveat: `netlify.app` is on the Public Suffix List, so cross-subdomain cookies need a **custom domain**. Single-host cookies are fine. **[V]**

Background mode: `export const config = { background: true, path: "/api/jobs/pitch" }`: the client gets an immediate **empty `202`**, the handler's return value is discarded, there is **no streaming**, failures retry after 1 min then 2 min. Available on credit-based plans (Free, Personal, Pro) and Enterprise; **not on Legacy plans except Enterprise.** **[V]** → check which plan the college team is on.

Built-in rate limiting in function `config` **[V]**: `rateLimit: { windowLimit, windowSize, aggregateBy: ["ip","domain"] }`. Rules for functions **cannot** go in `netlify.toml`; enforcement can lag up to 10 s; rule counts per project: 2 (Free/Personal), 5 (Pro/Enterprise), 100 (Enterprise HP Edge). `windowSize` max 180 s. Whether one `rateLimit` on a function with several `path` entries counts as one rule and covers all of them is **[U]** (see knowledge/netlify-engineer/docs/netlify-rate-limiting.md).

**Our two rules (updated 2026-12-13, doc 11 §8) [R]:** rule 1 on `auth-stepup.mts` (~10/min/IP; step-up and logout), rule 2 on `console-chat.mts` (~20/min/IP). Sign-up, log-in, password reset, token refresh and MFA go from the browser straight to Supabase and use **Supabase's own rate limits** **[V]**: `/token` (password sign-in, refresh, PKCE exchange) 150 per 5 min per IP; `/signup` and `/recover` 30 per 5 min per IP; MFA verify 15 per min per IP (not configurable). `getUser()` (`/user`) shares the 30-per-5-min bucket, so it runs only on chat, step-up, approve, reject and logout. Approve, reject, pitch-draft and experts-import keep in-app limits (doc 07 §7).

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
| `sessions` / `ratelimit` | `sessions/<session_id>` = `{sub, firstSeen, lastSeen?, ended?, failedStepUps}` for the ended / not-before / 30 min idle / 12 h absolute checks (Supabase `session_id` claim; no passwords or tokens; `lastSeen` written only after all checks pass), `auth/not-before` (sign out everyone, set only by a `super_admin`), `sessions/stepup/<sha256(token)>` single-use step-up tokens; failed step-up counter per session, monthly approve counter, console kill-switch flag (doc 11 §6) | **yes** |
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
| `SUPABASE_URL` | browser (build-time constant) and every Function (`_lib/supabase-auth`: JWKS, issuer pin, role read, `getUser`) | not secret; doc 11 §7. The project must use **ES256 signing keys** with the legacy HS256 secret revoked and legacy anon/service_role keys disabled (doc 11 §1a), or the JWKS is empty and nobody can sign in |
| `SUPABASE_PUBLISHABLE_KEY` | same | not secret (RLS limits it); shipped to the browser. The Supabase **secret / service-role key is never set** |
| ~~`APP_PASSWORD_HASH`~~ | — | **replaced 2026-12-13** by Supabase Auth (doc 11) |
| *(none for Google sign-in)* | Continue with Google | the Google OAuth client ID and secret are entered in the **Supabase dashboard**, not in Netlify **[U: confirm in Supabase Google provider guide]** |
| *(none for GDELT)* | news | no key required |
| `GITHUB_TOKEN` | proposal approval commit | fine-grained PAT, one repo (doc 07) |
| `GITHUB_REPO` (`bambi-writer/news-pitch-desk`), `GITHUB_BRANCH` (`main`) | same | non-secret |
| `SESSION_SECRET` | HMAC key for background-job auth (`X-Job-Auth = HMAC(SESSION_SECRET, "job:"+id)`, M1) and IP hashing (L3); **no longer used for CSRF** (bearer tokens replaced the cookie, 2026-12-13) | doc 11 §7 |
| `CONSOLE_ENABLED` | console kill switch | `false` disables console chat, step-up for approve, approve and reject; **not** app login or logout (doc 07 §7). Needs a redeploy **[U]**; a Blobs flag is the instant switch |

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
