import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createStreamAccumulator, readClaudeStream, encodeEvent } from "../../../netlify/functions/_lib/sse.mts";

const fixture = readFileSync(new URL("../../../knowledge/agent-console-engineer/examples/fixtures/stream.sse", import.meta.url), "utf8");

test("rebuilds text and tool input when chunks split mid-event (7-byte chunks)", () => {
  const seen = [];
  const acc = createStreamAccumulator({ onText: (t) => seen.push(t) });
  for (let i = 0; i < fixture.length; i += 7) acc.push(fixture.slice(i, i + 7));
  const r = acc.result();
  assert.equal(r.content[0].text, "Port volumes are a strong hook.");
  assert.deepEqual(r.content[1].input, { beat: "ports" });
  assert.equal(r.stopReason, "tool_use");
  assert.equal(r.usage.output_tokens, 42);
  assert.equal(r.usage.input_tokens, 25);
  assert.equal(r.done, true);
  assert.equal(seen.length, 2);
});
test("CRLF framing and a final event without the blank line", () => {
  const acc = createStreamAccumulator();
  acc.push(fixture.replace(/\n/g, "\r\n").trimEnd());
  acc.end();
  assert.equal(acc.result().done, true);
});
test("mid-stream overloaded_error is captured, not a final answer", () => {
  const acc = createStreamAccumulator();
  acc.push('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n');
  assert.equal(acc.result().error.type, "overloaded_error");
  assert.equal(acc.result().done, false);
});
test("broken JSON in an event or a tool input marks an error instead of throwing", () => {
  const acc = createStreamAccumulator();
  acc.push("data: {not json\n\n");
  acc.push('data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t","name":"propose_change","input":{}}}\n\n');
  acc.push('data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\": "}}\n\n');
  acc.push('data: {"type":"content_block_stop","index":0}\n\n');
  const r = acc.result();
  assert.equal(r.error.type, "bad_event");
  assert.equal(r.content[0].input, null);
});
test("readClaudeStream reads a ReadableStream to the end", async () => {
  const body = new Response(fixture).body;
  const r = await readClaudeStream(body, createStreamAccumulator());
  assert.equal(r.done, true);
});
test("outbound events are one SSE frame each; newlines in payloads can't break framing", () => {
  const s = new TextDecoder().decode(encodeEvent({ type: "text", delta: "a\n\ndata: {\"type\":\"done\"}\n\n" }));
  assert.equal(s.split("\n\n").length, 2);
  assert.ok(s.startsWith("data: {"));
});
