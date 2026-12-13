// Mock Claude Messages API for tests/mocks/server.mjs. Never a real service.
// POST /anthropic/v1/messages (the server strips "/anthropic"). Needs x-api-key and anthropic-version.
// Behaviour by request:
//  - stream:true (console chat): SSE. First turn: a text delta, then a propose_change tool_use if the last user
//    message mentions "propose" (path = the first path-like token in the message, else docs/console-demo-note.md).
//    A turn whose last user message is a tool_result: short text, end_turn.
//  - non-stream with "score" in the system prompt: a scoring JSON object (score-schema.json shape) as text.
//  - non-stream with "pitch" in the system prompt: a pitch draft JSON {subject, body, followUp} as text.
//  - otherwise: plain text.
// Control route (tests only): POST /anthropic/__mode {mode, text?}
//   mode: "normal" | "usage-limit" (400, our $10 cap) | "bad-request" (400 other) | "rate-429" (429 + retry-after 1)
//         | "rate-429-no-retry-after" | "overloaded" (529) | "stream-error" (overloaded_error mid-stream)
//         | "max-tokens" (stop_reason max_tokens); text: exact reply text for the next calls.
// Counts calls in state.anthropicCalls (no bodies stored).

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_mock", ...headers } });
const sse = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream", "request-id": "req_mock" } });

function lastUser(messages) {
  const m = [...(messages ?? [])].reverse().find((x) => x.role === "user");
  if (!m) return { text: "", toolResult: false };
  if (typeof m.content === "string") return { text: m.content, toolResult: false };
  return { text: m.content.filter((b) => b.type === "text").map((b) => b.text).join(" "), toolResult: m.content.some((b) => b.type === "tool_result") };
}

function usage(input = 120, output = 40) { return { input_tokens: input, output_tokens: output, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }; }

function streamEvents({ text, tool, stopReason, midError }) {
  const ev = [{ type: "message_start", message: { id: "msg_mock", type: "message", role: "assistant", content: [], model: "mock", stop_reason: null, usage: usage(120, 1) } }];
  ev.push({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }, { type: "ping" });
  const half = Math.ceil(text.length / 2);
  ev.push({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(0, half) } });
  if (midError) { ev.push({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }); return ev; }
  ev.push({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: text.slice(half) } }, { type: "content_block_stop", index: 0 });
  if (tool) {
    const raw = JSON.stringify(tool.input);
    ev.push({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_mock_1", name: tool.name, input: {} } });
    for (let i = 0; i < raw.length; i += 25) ev.push({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: raw.slice(i, i + 25) } });
    ev.push({ type: "content_block_stop", index: 1 });
  }
  ev.push({ type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 40 } }, { type: "message_stop" });
  return ev;
}

export function proposalFor(text) {
  const path = /([A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(md|json|txt|toml|yml|yaml|js|mjs|mts|sql)\b/.exec(text)?.[0] ?? "docs/console-demo-note.md";
  return { path, content: "# Console demo note\n\nA fictional note proposed by the mock agent.\n", summary: "Add a console demo note", rationale: "Demonstrates the proposal flow." };
}

export async function handle(req, url, state) {
  if (url.pathname === "/__mode") {
    if (req.method === "POST") { state.anthropicMode = await req.json().catch(() => ({})); return json(200, { ok: true }); }
    return json(200, state.anthropicMode ?? {});
  }
  if (url.pathname !== "/v1/messages") return null;
  if (req.method !== "POST") return json(405, { type: "error", error: { type: "not_found_error", message: "Not found" } });
  if (!req.headers.get("x-api-key")) return json(401, { type: "error", error: { type: "authentication_error", message: "missing key" } });
  if (!req.headers.get("anthropic-version")) return json(400, { type: "error", error: { type: "invalid_request_error", message: "anthropic-version header is required" } });
  const body = await req.json().catch(() => null);
  if (!body?.model || !Number.isInteger(body.max_tokens) || !Array.isArray(body.messages)) return json(400, { type: "error", error: { type: "invalid_request_error", message: "bad request" } });
  state.anthropicCalls = (state.anthropicCalls ?? 0) + 1;

  const mode = state.anthropicMode?.mode ?? "normal";
  if (mode === "usage-limit") return json(400, { type: "error", error: { type: "invalid_request_error", message: "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC." } });
  if (mode === "bad-request") return json(400, { type: "error", error: { type: "invalid_request_error", message: "messages: bad" } });
  if (mode === "rate-429") return json(429, { type: "error", error: { type: "rate_limit_error", message: "rate limited" } }, { "retry-after": "1" });
  if (mode === "rate-429-no-retry-after") return json(429, { type: "error", error: { type: "rate_limit_error", message: "rate limited" } });
  if (mode === "overloaded") return json(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });

  const system = Array.isArray(body.system) ? body.system.map((b) => b.text ?? "").join("\n") : String(body.system ?? "");
  const user = lastUser(body.messages);
  const fixed = state.anthropicMode?.text;

  if (body.stream) {
    if (user.toolResult) return sse(streamEvents({ text: fixed ?? "I've queued that as a proposal. Please review the diff before approving.", stopReason: "end_turn" }));
    const wantsTool = /propose/i.test(user.text) && (body.tools ?? []).some((t) => t.name === "propose_change");
    return sse(streamEvents({
      text: fixed ?? (wantsTool ? "Here is a proposal for you to review. " : "Port volumes are a strong hook this week."),
      tool: wantsTool ? { name: "propose_change", input: proposalFor(user.text) } : null,
      stopReason: mode === "max-tokens" ? "max_tokens" : wantsTool ? "tool_use" : "end_turn",
      midError: mode === "stream-error",
    }));
  }

  let text = fixed;
  if (text === undefined && /score/i.test(system)) {
    text = JSON.stringify({ beat: "ports", newsjack_score: 72, angle: "A supply-chain professor explains what the port backlog means for Florida shoppers.", why_now: "spike", florida_hook: "Port Everglades volumes", sensitivity: "none", reason: "Fictional mock score." });
  } else if (text === undefined && /pitch/i.test(system)) {
    text = JSON.stringify({ subject: "Expert available: what the port backlog means for holiday prices", body: "Hi [Reporter],\n\nA fictional mock draft. The owner reviews and sends it from their own email.\n\nBest,\n[Owner]", followUp: "Following up in case the angle is useful." });
  }
  text ??= "Mock reply.";
  return json(200, { id: "msg_mock", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text }], stop_reason: mode === "max-tokens" ? "max_tokens" : "end_turn", stop_sequence: null, usage: usage() });
}
