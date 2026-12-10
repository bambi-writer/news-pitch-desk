# Streaming Messages (SSE)

Source (retrieved 2026-12-10): https://platform.claude.com/docs/en/build-with-claude/streaming

Set `"stream": true`. The response is server-sent events. Event order:
1. `message_start`: a Message with empty `content`.
2. For each content block:
   - `content_block_start` (with `index`)
   - one or more `content_block_delta` events
   - `content_block_stop`
3. One or more `message_delta`, carrying top-level changes such as `delta.stop_reason` and cumulative `usage.output_tokens`.
4. `message_stop`.

Notes:
- `ping` events can appear anywhere. Ignore them.
- `error` events can arrive mid-stream, e.g. `{"type":"error","error":{"type":"overloaded_error"}}`, which equals HTTP 529 when not streaming. Show "busy, try again", and don't render a half answer as final.
- Delta types:
  - `text_delta` has `delta.text`.
  - `input_json_delta` has `delta.partial_json`, a *string fragment* of a tool's input. Concatenate the fragments and parse at `content_block_stop`.
  - `thinking_delta` and `signature_delta` appear only if extended thinking is on.
- Each SSE event is `event: <name>\ndata: <json>\n\n`. Network chunks can split events anywhere, so buffer until the blank line.

## For our console
The Netlify streaming Function (60 s, 20 MB) proxies the stream to the browser. The browser renders `text_delta` as it arrives and announces completion to screen readers once, not per token.
