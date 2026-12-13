# Claude API facts the architecture depends on

Sources (retrieved 2026-12-10):
- https://platform.claude.com/docs/en/about-claude/models/overview
- https://platform.claude.com/docs/en/build-with-claude/streaming
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs

- Models:
  - `claude-haiku-5-5`: from $0.10 / $0.50 per million tokens (input/output)
  - `claude-sonnet-5-5`: $2 / $10
  - `claude-opus-5-5`: $4 / $20
  - All have a 1M-token context and 128K max output.
- The API is stateless. Every call sends the full context, so **keep console history in Blobs and send a trimmed window**.
- Streaming is SSE (`message_start` → content blocks → `message_delta` → `message_stop`, with `ping` and `error` events possible). It fits Netlify's streaming functions.
- Structured outputs (`output_config.format` with a JSON Schema) give machine-readable scores. Range constraints aren't enforced on the wire, so **validate in code**.
- Budget sketch (per day):
  - about 150 stories × Haiku scoring (~600 in, ~200 out) ≈ $0.02
  - 3 Sonnet pitch drafts (~2k in, ~800 out) ≈ $0.04
  - console chat varies
  - **Monthly spend cap $10** (owner, 2026-12-13), in Claude Console → Spending → Spend limits. At the cap the API returns HTTP 400 `invalid_request_error` ("You have reached your specified API usage limits"), not 429: never retry; show "AI paused: monthly limit reached".
