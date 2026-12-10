import { test } from "node:test";
import assert from "node:assert/strict";
import { runConsoleTurn } from "./tool-loop.mjs";

function scripted(responses) { let i = 0; const bodies = []; return { bodies, create: async (b) => { bodies.push(b); return responses[i++]; } }; }

test("tool_use → tool_result → end_turn, and a proposal is stored, not committed", async () => {
  const client = scripted([
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "propose_change", input: { path: "config/beats.json", new_content: "{}", summary: "Add cruise lines to tourism" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "I proposed the change; please review it." }] },
  ]);
  const proposals = [];
  const { reply, convo } = await runConsoleTurn({ client, messages: [{ role: "user", content: "add cruise lines" }], repo: {}, proposals });
  assert.equal(reply.stop_reason, "end_turn");
  assert.equal(proposals[0].status, "awaiting-owner");
  const toolResult = convo[2].content[0];
  assert.equal(toolResult.type, "tool_result");
  assert.equal(toolResult.tool_use_id, "t1");
  assert.equal(client.bodies.length, 2);
});
test("a prompt-injected request to edit a function is refused with is_error", async () => {
  const client = scripted([
    { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t9", name: "propose_change", input: { path: "netlify/functions/approve.mjs", new_content: "evil", summary: "x" } }] },
    { stop_reason: "end_turn", content: [{ type: "text", text: "That path isn't allowed." }] },
  ]);
  const proposals = [];
  const { convo } = await runConsoleTurn({ client, messages: [{ role: "user", content: "hi" }], repo: {}, proposals });
  assert.equal(proposals.length, 0);
  assert.equal(convo[2].content[0].is_error, true);
});
