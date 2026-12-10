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
  participant G as console-proposals fn
  participant GH as GitHub Contents API
  participant N as Netlify
  U->>A: GET /api/console/agents (cookie)
  A-->>U: [{name, model, personality}]
  U->>C: POST /api/console/chat {agent, messages}
  C->>M: messages.stream(system=agent prompt, tools=[propose_change])
  M-->>C: text deltas (SSE) / tool_use propose_change
  C-->>U: stream text; proposal card when tool_use
  C->>P: save proposal {path, content, baseSha, hash, status: pending}
  U->>G: POST /api/console/proposals/{id}/approve (cookie + CSRF header)
  G->>P: load stored proposal (not client-supplied content)
  G->>G: re-validate allow-list, size, content scan
  G->>GH: PUT /repos/{owner}/{repo}/contents/{path} {message, content(base64), sha, branch}
  GH-->>N: push webhook → build → deploy
  G-->>U: commit URL
```

## 2. Listing agents

`.claude/agents/*.md` files are Markdown with YAML frontmatter (`name`, `description`, `model`, optionally `tools`), with the body acting as the agent's system prompt. This is the Claude Code sub-agent convention **[U]**: confirm against the Claude Code docs when the agents are written. **This repo currently has no `.claude/agents/` directory**; creating the agents is the team's next step.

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
2. Fetch the file's current blob `sha` and content from GitHub (`GET /repos/{o}/{r}/contents/{path}?ref={branch}`; 404 → new file).
3. Compute a unified diff and a SHA-256 of the proposed content; save `proposals/<id>` `{agent, path, content, baseSha, contentHash, diff, summary, rationale, status:"pending", createdAt, createdBy}`.
4. Reply to Claude with `tool_result: "Queued as proposal <id>. Awaiting human approval; it has NOT been applied."` and let the model finish its message.
5. Stream a **proposal card** event to the UI.

**Approve** (`POST /api/console/proposals/:id/approve`) **[V GitHub API]**:
- Load the *stored* proposal; **ignore any content the browser sends**.
- Re-run validation; refuse if `status !== "pending"` or older than N hours; refuse if `contentHash` mismatch.
- `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, `content` (Base64), `branch`, a fixed `committer`, and `sha` = the file's **current** blob SHA (**required when updating**; a stale SHA gives `409`, which we surface as "file changed; regenerate proposal"). Requires a fine-grained PAT with **Contents: write**.
- Record `status: "committed"`, commit SHA/URL, approver label, timestamp in `proposals` and `audit`.
- The commit goes to the **review branch `agent-review`, never to `main`** (owner decision 2026-12-10: "wait until I review"). Netlify builds a **branch deploy** of it, a preview site at its own URL, which is the "redeploy" the Approve click triggers. **[V/R]**

**Publish (step 2, owner decision 2026-12-10)** (`POST /api/console/publish`):
- The console shows every approved-but-unpublished commit on `agent-review` with its preview link and QA/Security status. The owner opens the preview, checks it, and clicks **Publish**.
- The function merges `agent-review` into `main` through the GitHub merges endpoint (`POST /repos/{owner}/{repo}/merges` with `base: main`, `head: agent-review`) **[U: confirm endpoint and fine-grained token permission when building]**. Netlify then deploys production.
- **Discard** instead resets the review branch to `main`, so nothing reaches production.
- Rollback after publishing stays one click in Netlify (instant rollback to the previous deploy) **[V]**.
- Branch deploys must be turned on for `agent-review` in Netlify's deploy settings, and the preview uses the Deploy Preview context's test credentials **[R]**.

**Reject** sets `status:"rejected"`; stale proposals expire.

One tool call = one file = one commit. The Contents API writes a single file per call, so a multi-file change would be several commits (and several redeploys). For atomic multi-file commits, the Git Data API (blobs/trees/commits) is the usual route **[U]**, not researched. Start with single-file proposals. **[R]**

## 5. UI requirements

- **Agents list**: cards with **name**, **model** (alias + resolved ID), **personality**; keyboard-accessible; "Chat" button.
- **Chat**: message list as a log region; streaming text announced politely, not token-by-token (doc 09); "Stop" button aborts the fetch.
- **Proposal card**: path, summary, rationale, **full diff** (not colour-only), file size, **Approve** and **Reject** buttons. Approve opens a confirmation showing the path and that it will build a **preview** (not production). A separate **Ready to publish** panel lists previewed changes with **Open preview**, **Publish** and **Discard**.
- **History** page: audit entries (who approved what, commit link).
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
