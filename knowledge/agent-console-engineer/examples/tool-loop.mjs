// Console tool loop. propose_change only stores a proposal; it can never commit.
// `client.create(body)` is injected (real: fetch to /v1/messages inside a Netlify Function).
import { isAllowedPath } from "./allowlist.mjs";

export const TOOLS = [
  { name: "read_file", description: "Read an allow-listed repository file.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "propose_change", description: "Propose new content for an allow-listed file. The owner must approve the diff; this does not commit.", input_schema: { type: "object", properties: { path: { type: "string" }, new_content: { type: "string" }, summary: { type: "string" } }, required: ["path", "new_content", "summary"] } },
];

export async function runConsoleTurn({ client, messages, repo, proposals, maxSteps = 4 }) {
  const convo = [...messages];
  for (let step = 0; step < maxSteps; step++) {
    const res = await client.create({ model: "claude-sonnet-5-5", max_tokens: 1500, tools: TOOLS, messages: convo });
    convo.push({ role: "assistant", content: res.content });
    if (res.stop_reason !== "tool_use") return { reply: res, convo };
    const results = [];
    for (const b of res.content.filter((c) => c.type === "tool_use")) {
      let content, is_error = false;
      if (!isAllowedPath(b.input.path)) { content = `Path not allowed: ${b.input.path}`; is_error = true; }
      else if (b.name === "read_file") content = repo[b.input.path] ?? "(file not found)";
      else if (b.name === "propose_change") {
        const id = `p_${proposals.length + 1}`;
        proposals.push({ id, path: b.input.path, summary: b.input.summary, newContent: b.input.new_content, status: "awaiting-owner" });
        content = `Proposal ${id} saved. The owner will review the diff and decide.`;
      } else { content = `Unknown tool ${b.name}`; is_error = true; }
      results.push({ type: "tool_result", tool_use_id: b.id, content, ...(is_error && { is_error }) });
    }
    convo.push({ role: "user", content: results });
  }
  return { reply: null, convo, error: "too many tool steps" };
}
