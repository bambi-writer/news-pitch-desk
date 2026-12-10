# Tool use (client tools)

Source (retrieved 2026-12-10): https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview

- Define each tool as `{name, description, input_schema}`, where `input_schema` is JSON Schema.
- Claude replies with `stop_reason: "tool_use"` and one or more `tool_use` blocks (`id`, `name`, `input`).
- Your code runs the tool, then sends a new `user` message with `{"type":"tool_result","tool_use_id": <id>, "content": ...}`. Add `"is_error": true` if it failed.
- `tool_choice`: `{"type":"auto"}` (default), `any`, `tool` (force one), or `none`. Add `disable_parallel_tool_use: true` to get at most one call per turn.
- **Client tools** run in our code. **Server tools** (web_search, web_fetch, code_execution) run at Anthropic. We use client tools only.

## Our console tools (doc 06)
- `read_file(path)`: allow-listed paths only.
- `propose_change(path, new_content, summary)`: **writes a proposal to Blobs and never commits**.
- `list_stories(beat)`: reads from Blobs.

Commits happen only when the owner clicks **Approve** on the diff screen. That is a separate, non-LLM code path.

**Prompt injection:** news text and files are untrusted. A tool call is a *request*. The server re-checks the path against the allow-list and the owner approves every change.
