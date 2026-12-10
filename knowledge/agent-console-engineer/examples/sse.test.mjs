import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createStreamAccumulator } from "./sse.mjs";

const sse = readFileSync(new URL("./fixtures/stream.sse", import.meta.url), "utf8");

test("rebuilds text and tool input even when chunks split mid-event", () => {
  const seen = [];
  const acc = createStreamAccumulator({ onText: (t) => seen.push(t) });
  for (let i = 0; i < sse.length; i += 7) acc.push(sse.slice(i, i + 7)); // nasty 7-byte chunks
  const r = acc.result();
  assert.equal(r.content[0].text, "Port volumes are a strong hook.");
  assert.deepEqual(r.content[1].input, { beat: "ports" });
  assert.equal(r.stopReason, "tool_use");
  assert.equal(r.outputTokens, 42);
  assert.equal(r.done, true);
  assert.equal(seen.length, 2);
});
test("mid-stream overloaded_error is captured, not rendered as an answer", () => {
  const acc = createStreamAccumulator();
  acc.push('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n');
  assert.equal(acc.result().error.type, "overloaded_error");
  assert.equal(acc.result().done, false);
});
