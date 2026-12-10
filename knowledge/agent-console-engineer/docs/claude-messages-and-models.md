# Claude Messages API and models

Sources (retrieved 2026-12-10):
- Working with messages: https://platform.claude.com/docs/en/build-with-claude/working-with-messages
- Models overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Handling stop reasons: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons

## Request
`POST https://api.anthropic.com/v1/messages`

Headers:
- `x-api-key: $ANTHROPIC_API_KEY`. Read only inside a Netlify Function.
- `anthropic-version: 2023-06-01`
- `content-type: application/json`

Body:
- `model`, `max_tokens` (required).
- `system` is a string or blocks.
- `messages` is an array of `{role: "user"|"assistant", content}`, alternating and starting with `user`.
- Optional: `tools`, `tool_choice`, `stream: true`, `stop_sequences`, `temperature`.

The API is stateless: send the whole conversation every turn. We keep the console thread in Blobs and send a trimmed window.

## Current models (from the models table)

| Model ID | Input / Output per MTok | Context | Max output |
|---|---|---|---|
| `claude-opus-5-5` | $4 / $20 | 1M | 128K |
| `claude-sonnet-5-5` | $2 / $10 | 1M | 128K |
| `claude-haiku-5-5` | from $0.10 / from $0.50 | 1M | 128K |

Our defaults (cost-control skill):
- **Haiku 5.5** for scoring and triage.
- **Sonnet 5.5** for pitch drafts, digest copy and console chat.
- Opus only when the owner asks.
- Always set `max_tokens` low, e.g. 1,200 for a pitch draft.

## stop_reason values and what we do

| stop_reason | Meaning | Our handling |
|---|---|---|
| `end_turn` | Finished | Use the response |
| `max_tokens` | Hit our cap | Show "continue?" or raise the cap |
| `stop_sequence` | A stop sequence fired | Read `stop_sequence` |
| `tool_use` | Claude wants a tool | Run it, send back a `tool_result` |
| `pause_turn` | Server-tool loop paused | Send the content back to continue |
| `refusal` | Declined | Show a plain message. Don't retry on a loop |
| `model_context_window_exceeded` | Context full | Treat as truncated and trim the history |
