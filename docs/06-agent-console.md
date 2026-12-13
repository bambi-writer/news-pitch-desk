# 06 · Agent Console: design

A page inside the deployed app that (1) lists every agent in `.claude/agents`, (2) lets an authorised user chat with any agent, and (3) lets an agent **propose** a code/doc change that is committed to GitHub only after a human clicks **Approve**, which triggers a Netlify redeploy.

Evidence legend: **[V]** verified (Anthropic / GitHub / Netlify docs), **[R]** recommendation, **[U]** unverified. Security controls are in doc 07; long jobs in doc 08.

## 1. Components

```mermaid
sequenceDiagram
  participant U as User (console UI)
  participant A as console-agents fn
  participant C as console-chat fn
  participant M as Claude API
  participant P as proposals store (Blobs)
  participant L as auth-login fn
  participant G as console-proposals fn
  participant GH as GitHub Contents API
  participant N as Netlify
  U->>A: GET /api/console/agents (cookie)
  A-->>U: [{name, model, personality}]
  U->>C: POST /api/console/chat {agent, messages}
  C->>M: messages.stream(system=agent prompt, tools=[propose_change])
  M-->>C: text deltas (SSE) / tool_use propose_change
  C-->>U: stream text; proposal card when tool_use
  C->>P: save proposal {path, content, baseSha, contentHash, status: pending}
  U->>L: POST /api/auth/step-up {password, proposalId} (cookie + CSRF; rate-limit rule 1)
  L-->>U: single-use stepUpToken (≤5 min, bound to session + proposal + contentHash)
  U->>G: POST /api/console/proposals/{id}/approve {proposalId, contentHash, stepUpToken} (cookie + CSRF)
  G->>P: consume stepUpToken (onlyIfMatch); load stored proposal (strong)
  G->>P: status pending → committing (onlyIfMatch; a second click gets 409)
  G->>G: re-hash content; re-run allow-list, size, secret scan, JSON schema; age < 24 h; monthly cap
  G->>GH: PUT /repos/{owner}/{repo}/contents/{path} {message, content(base64), sha = proposal.baseSha, branch}
  GH-->>N: push webhook → build → deploy
  G->>P: status committed + commit SHA; audit entry
  G-->>U: commit URL
```

## 2. Listing agents

`.claude/agents/*.md` files are Markdown with YAML frontmatter (`name`, `description`, `model`, optionally `tools`), with the body acting as the agent's system prompt. This is the Claude Code subagent format, confirmed against code.claude.com/docs/en/sub-agents **[V]**: only `name` and `description` are required; unknown fields are ignored, so the console's `personality:` key is safe. The 12 agents now exist in `.claude/agents/` (see `expert-roster.md`).

Functions run from a bundle and cannot assume `.claude/` is present at runtime. **Generate `agents.json` at build time** **[R]**:

```ts
// scripts/build-agents.mjs → writes netlify/functions/_lib/agents.json  (server-only)
// and public-safe subset for the UI
{
  "name": "producer",
  "model": "sonnet",                 // alias from frontmatter
  "modelId": "claude-sonnet-5-5",    // resolved
  "description": "…",
  "personality": "…first paragraph or a `personality:` frontmatter key…",
  "systemPrompt": "…full body…"      // never sent to the browser
}
```

(Alternative: configure Netlify to bundle the `.claude/agents` files with the function; the function-configuration docs have a bundling section we did not read **[U]**.)

- **Name / model / personality** shown in the UI come from the *public-safe* subset only. Decide whether `personality` is a dedicated frontmatter key (`personality:`) or the description; recommend adding the key so agent authors control what the UI shows. **[R]**
- **Model alias → ID map** (single source of truth in `_lib/models.ts`) **[V IDs]**:

| Alias in frontmatter | API ID |
|---|---|
| `fable` | `claude-fable-5-2` |
| `opus` | `claude-opus-5-5` |
| `sonnet` | `claude-sonnet-5-5` |
| `haiku` | `claude-haiku-5-5` |
| anything else / missing | default `claude-sonnet-5-5` |

Enforce an **allow-list of model IDs** server-side so a typo or edited agent file can't silently select the most expensive model; Fable costs 4× Sonnet.

## 3. Chat endpoint

`POST /api/console/chat` body `{ agent: string, messages: [{role, content}] }`.

Server steps **[R]**:
1. Authenticate (session cookie) and check CSRF/Origin; apply rate limits (doc 07).
2. Look up agent by name in `agents.json`; reject unknown names.
3. Cap history (e.g. last 20 messages / ≤ 30K input tokens) and `max_tokens` (e.g. 2,000 for chat) so a reply finishes inside the **60 s streaming limit** (doc 08).
4. Call `client.messages.stream({ model, system, max_tokens, tools: [proposeChange], messages })`.
5. Return `new Response(readableStream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } })`, forwarding text deltas. Use a minimal event format of your own (`{type:"text",delta}`, `{type:"proposal",id}`, `{type:"done"}`) rather than forwarding raw Anthropic events, so internals and request IDs don't leak.
6. Never put the API key, system prompt, or raw upstream errors in any response.

Messages API is stateless **[V]**, so the browser keeps history and re-sends it; the server must not trust history to contain tool results (see §4).

## 4. Proposing changes: the `propose_change` tool

Define a **client tool** **[V]** (our code runs it) whose execution has *no side effect except saving a pending record*:

```jsonc
{
  "name": "propose_change",
  "description": "Propose creating or replacing ONE file in the repository. Does not apply the change; a human must approve it.",
  "input_schema": {
    "type": "object",
    "properties": {
      "path":      { "type": "string", "description": "Repo-relative path, e.g. config/beats.json or docs/pitch-style.md" },
      "content":   { "type": "string", "description": "Complete new file content" },
      "summary":   { "type": "string", "description": "One-line commit subject" },
      "rationale": { "type": "string" }
    },
    "required": ["path", "content", "summary"]
  }
}
```

Flow when `stop_reason === "tool_use"` **[V loop shape]**:
1. Validate input against the **path allow-list and size limits** (doc 07). If invalid, return a `tool_result` with `is_error: true` and the reason so the model can correct itself.
2. Fetch the file's current blob `sha` and content from GitHub (`GET /repos/{o}/{r}/contents/{path}?ref={branch}`; 404 → new file, `baseSha: null`; an existing entry whose `type` isn't `file` → reject).
3. Compute a unified diff and a SHA-256 of the proposed content; save `proposals/<id>` `{agent, path, content, baseSha, contentHash, diff, summary, rationale, status:"pending", createdAt, createdBy}`.
4. Reply to Claude with `tool_result: "Queued as proposal <id>. Awaiting human approval; it has NOT been applied."` and let the model finish its message.
5. Stream a **proposal card** event to the UI.

**Approve** (`POST /api/console/proposals/:id/approve`) **[V GitHub API]**, per security-expert conditions C1, C4-C7 (2026-12-13):
- **Step-up first.** The Approve screen asks for the password and calls `POST /api/auth/step-up {password, proposalId}` (in `auth-login.mts`, doc 07 §3). Step-up **loads the stored proposal itself and refuses unless it is `pending`**; the `contentHash` it binds into the token comes from that **stored** proposal, never from the client. The approve request body is **only** `{proposalId, contentHash, stepUpToken}`, and `body.proposalId` must equal the URL's `:id` (else 400). It never carries the password, the content or the diff. **Ignore anything else the browser sends.**
- **One order for checks and the lock (security review item 3, 2026-12-13).** Cheap checks first, then the lock, then the content checks:
  1. *Before the lock (refusal leaves the proposal `pending`):* session valid (30 min idle / 12 h absolute) and CSRF (doc 07 §3) → kill switch off (doc 07 §7) → `body.proposalId === :id` → consume the step-up token with `onlyIfMatch` (must match this session, `proposalId` and `contentHash`; unused; ≤ 5 min old) → load the *stored* proposal with strong consistency → `status === "pending"` and **age < 24 h** → path allow-list → monthly-cap pre-check (read only).
  2. *Lock (C6):* move the proposal `pending → committing` (with `committingAt`) using `onlyIfMatch` on its ETag **before** calling GitHub. A second click (or a second tab) loses the compare-and-swap and gets `409 "already in progress"`. In the same step, **reserve one slot of the monthly cap (≤ 10 approved commits per calendar month, America/New_York; owner 2026-12-13, doc 10 §4: each production deploy costs 15 of the Free plan's 300 monthly credits) by compare-and-swap** on the counter in Blobs (`approvals/<YYYY-MM>` in ET, rolling at ET midnight on the 1st; retry on ETag conflict; the proposal records that key as `capKey`). The limit is a constant in `netlify/functions/_lib`, never in `config/*.json`. **If the cap is full**, move the proposal back `committing → pending` (`onlyIfMatch`) and show **"Monthly limit reached (10 changes). Nothing was changed. The limit resets on the 1st."**, with an audit entry: nothing went live, so it is not `refused` (a new step-up is needed next time). If the counter stays contended after a few retries, do the same with "Busy. Nothing was changed. Try again in a minute."
  3. *After the lock:* **re-hash the stored content** and compare with `contentHash` → re-run size, secret scan and JSON schema (for `config/*.json`). **Any refusal after the lock sets the terminal status `refused`** with an audit entry; a proposal is never left in `committing` by a refusal.
- **Only changes that go live count (owner decision 2026-12-13, doc 10 §4).** The reserved slot is **released by compare-and-swap** whenever nothing went live: a refusal after the lock (`refused`), a stale result (409, or 422 for a new file), or reconcile finding no commit (back to `pending` or `stale`). A successful commit, or reconcile finding the commit, keeps it. While the outcome is unknown (5xx/timeout, still `committing`) the slot stays reserved until reconcile decides. The counter holds the ids of the proposals holding a slot, so reserve and release are idempotent per proposal (a retried release never frees another proposal's slot). Write the new status first, then release; if the release cannot be written, the slot stays counted (the cap can only be too strict, never too loose) and the audit log says so. Example: `knowledge/agent-console-engineer/examples/approve-cap.mjs` (`reserveSlot`, `releaseSlot`, `slotAction`).
- The UI disables the Approve button while the request is in flight.
- **Commit (C4).** `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, `content` (Base64), `branch`, a fixed `committer`, and **`sha` = the stored `proposal.baseSha`**, never the file's current SHA. (Reading the current SHA and sending it would silently overwrite a change made after the proposal.) GitHub returns **`409`** when `baseSha` is no longer the file's blob SHA: mark the proposal **`stale`** ("file changed; ask the agent for a new proposal"). **New file** (`baseSha: null`): send **no** `sha`; if GitHub says the file already exists, mark it `stale` **[U: status code, likely 422]**. Never retry a 409/422 automatically. Requires a fine-grained PAT with **Contents: write**.
- **Commit message:** `agent(<name>): <summary>\n\nProposal: <id>\nApproved-by: owner` (doc 07 §9). **`<name>` comes from the server-side roster** (the build-time agent index; the proposal records which console agent the owner was chatting with), never from model output; an unknown name refuses the commit. **`<summary>` is sanitised**: CR, LF and other control characters (including U+2028/2029) become spaces, whitespace is collapsed, and it is capped at 72 characters, so the model cannot write its own trailer lines (security review item 2).
- On success: `status: "committed"`, commit SHA/URL, actor `owner`, timestamp in `proposals` and `audit`. On a GitHub error other than 409/422 (5xx, timeout): leave the proposal in `committing` and run the reconcile step.
- **Reconcile after a crash (C6; security review items 2 and 5).** Reconcile only touches proposals that have been `committing` for **more than 90 s** (longer than the 60 s maximum function run, so no approve is still in flight). A stuck proposal is never re-sent blindly. First look on `main` for the commit: list recent commits for the path and accept one only if **its final paragraph is exactly the trailer block** `Proposal: <id>` / `Approved-by: owner` **and** the file's blob SHA at that commit equals the **git blob SHA of the stored content**. Found → mark `committed`. Not found and the file still has `baseSha` → back to `pending` (the owner may approve again, with a new step-up); for a **new file** (`baseSha: null`), "still has `baseSha`" means **the file is still absent**. Otherwise → `stale`. A GitHub error during reconcile leaves it `committing` for a later try. This guarantees a proposal is **never committed twice** (example: `knowledge/agent-console-engineer/examples/github-approve.mjs`, `reconcileProposal`).
- The commit goes **straight to `main`** (owner decision 2026-12-10, from the assignment). Netlify builds and deploys production from that push, which is the redeploy the Approve click triggers. **[V/R]**
- The owner's review happens **before** Approve (see §5 for the screen). Undo after deploy is Netlify's one-click rollback **[V]**, **but the bad commit stays on `main`**: follow every rollback with a revert (a new proposal restoring the file, or a revert in GitHub), or the next deploy brings the change back.

**Reject** (`POST /api/console/proposals/:id/reject`) sets `status:"rejected"` with the same session, CSRF, kill-switch and one-in-flight checks (no step-up needed). Proposals older than 24 h expire and can't be approved.

One tool call = one file = one commit. The Contents API writes a single file per call, so a multi-file change would be several commits (and several redeploys). For atomic multi-file commits, the Git Data API (blobs/trees/commits) is the usual route **[U]**, not researched. Start with single-file proposals. **[R]**

## 5. UI requirements

- **Agents list**: cards with **name**, **model** (alias + resolved ID), **personality**; keyboard-accessible; "Chat" button.
- **Chat**: message list as a log region; streaming text announced politely, not token-by-token (doc 09); "Stop" button aborts the fetch.
- **Proposal card**: the **full diff first** (built server-side, rendered as plain text, not colour-only), with file size and lines added/removed; then path; then the agent's summary and rationale, **labelled as the agent's own description (not checked)**; **Approve** and **Reject** buttons. Approve opens a confirmation that shows the path, states that the change **goes live immediately** on the production site, and asks for the password (step-up). The Approve button is disabled while a request is in flight.
- **History** page: audit entries (what was approved or rejected, when, commit link; actor is always `owner`).
- Must work in the installed PWA but **not be cached by the service worker**. Also set `noindex`. **[R]**

## 6. What agents can and can't do

| Can | Cannot |
|---|---|
| Chat, draft docs, pitch templates, tune beat search terms (`config/beats.json`) and outlet tiers | Commit anything without a human click |
| Propose changes to allow-listed paths | Touch auth, functions, workflows, build config, other agents' prompts (doc 07) |
| See the conversation the user typed | See env vars, tokens, or other users' data |

Whether agents see app data (stories, reporter notes) is a design choice. Default **no**; add narrow, read-only tools later. **[R]**

## 7. Runtime newsroom prompts **[R]**

The **team of agents** (the 12 listed in the console) is defined in [expert-roster.md](expert-roster.md). The four entries below are **app features run inside Functions**, owned by `media-relations-strategist`; `qa-accessibility` is superseded by `qa-engineer`.

| Agent | Model | Personality / job |
|---|---|---|
| `angle-finder` | sonnet | Sharp news editor: turns a headline into 3 pitchable business-school angles, flags tone-deaf risk |
| `pitch-writer` | sonnet | Concise, AP-style media relations pro: 120-word pitches, subject lines, follow-ups |
| `beat-tuner` | haiku | Methodical analyst: proposes changes to `config/beats.json` search terms when results are noisy or thin |
| `reporter-researcher` | sonnet | Careful researcher: summarizes a reporter's recent coverage and suggests a relationship-building approach (no contact scraping) |
| `qa-accessibility` | sonnet | Strict reviewer: checks proposed UI copy/docs for clarity and accessibility |
