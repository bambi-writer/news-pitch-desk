// scripts/build-agents.mjs: 13 agents, model allow-list in step with models.mts, roster in step with github.mts,
// display names from docs/agent-brains.md, fails closed on bad files and on secrets (Ruby B6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, cpSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAgents, ALIASES, parseAgentFile, scanForSecrets, displayNames, BuildError, PROMPT_CHAR_CAP } from "../../../scripts/build-agents.mjs";
import { MODEL_IDS, publicAgentView, resolveModel, chatModelFor } from "../../../netlify/functions/_lib/models.mts";
import { ROSTER } from "../../../netlify/functions/_lib/github.mts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

test("builds 13 agents from .claude/agents, matching the server roster", () => {
  const { agents } = buildAgents(ROOT);
  assert.equal(agents.length, 13);
  assert.deepEqual(agents.map((a) => a.name).sort(), [...ROSTER].sort());
  const topaz = agents.find((a) => a.name === "agent-console-engineer");
  assert.equal(topaz.displayName, "Topaz");
  assert.equal(topaz.model, "opus");
  assert.equal(topaz.modelId, "claude-opus-5-5");
  assert.equal(topaz.knowledgeFolder, "knowledge/agent-console-engineer/");
  assert.match(topaz.personality, /^Careful builder/);
  for (const a of agents) {
    assert.ok(a.systemPrompt.length <= PROMPT_CHAR_CAP + 1000, a.name);
    assert.ok(a.systemPrompt.includes("knowledge/"), a.name);
    assert.equal(a.cacheSystemPrompt, true);
  }
});
test("build model map equals models.mts; fable and unknown aliases refused; missing -> sonnet", () => {
  assert.deepEqual({ ...ALIASES }, { ...MODEL_IDS });
  assert.equal(resolveModel(undefined), "claude-sonnet-5-5");
  assert.throws(() => resolveModel("fable"), /model-not-allowed/);
  assert.throws(() => resolveModel("__proto__"), /model-not-allowed/);
  assert.throws(() => parseAgentFile("---\nname: x\nmodel: fable\n---\nbody", "x.md"), /model-not-allowed/);
  assert.equal(parseAgentFile("---\nname: x\n---\nbody", "x.md").modelId, "claude-sonnet-5-5");
  assert.throws(() => chatModelFor({ modelId: "claude-fable-5-2" }), /model-not-allowed/);
});
test("public view is exactly the six safe fields (Ruby B6), never the system prompt", () => {
  const a = buildAgents(ROOT).agents[0];
  assert.deepEqual(Object.keys(publicAgentView(a)).sort(), ["displayName", "knowledgeFolder", "model", "modelId", "name", "personality"]);
  assert.ok(!JSON.stringify(publicAgentView(a)).includes(a.systemPrompt.slice(0, 50)));
});
test("bad agent files fail the build", () => {
  for (const [text, file, err] of [
    ["no frontmatter", "x.md", /no-frontmatter/], ["---\ndescription: d\n---\n", "x.md", /bad-name/], ["---\nname: X): evil\n---\n", "x.md", /bad-name/],
    ["---\nname: y\n---\n", "x.md", /name-mismatch/], ['---\nname: x\npersonality: "unterminated\n---\n', "x.md", /bad-personality/],
  ]) assert.throws(() => parseAgentFile(text, file), err);
});
test("secret scan (Ruby B6): keys, PEM, service_role values, sb_secret_, JWTs and non-example emails fail the build", () => {
  for (const bad of ["sk-ant-api03-abcdefgh", "ghp_abcdefghijkl", "github_pat_11AAAAAAAAAA", "-----BEGIN PRIVATE KEY-----", "service_role: eyJhbGciOiJIUzI1NiJ9abcdef", "sb_secret_abcd", "write to jane.doe@fau.edu"])
    assert.throws(() => scanForSecrets("t", bad), BuildError, bad);
  for (const okText of ["never use the service_role key", "the sk-ant- prefix", "jane@example.edu", "approve@news-pitch-desk.invalid", "onboarding@resend.dev"])
    assert.doesNotThrow(() => scanForSecrets("t", okText), okText);
});
test("display names come from docs/agent-brains.md and must look like names", () => {
  const m = displayNames(readFileSync(join(ROOT, "docs/agent-brains.md"), "utf8"));
  assert.equal(m.get("media-relations-strategist"), "Charlene");
  assert.equal(m.size, 13);
});
test("a fixture repo: secret in a knowledge doc, roster mismatch and personality/name mismatch each fail", () => {
  const mk = (mutate) => {
    const d = mkdtempSync(join(tmpdir(), "agents-"));
    cpSync(join(ROOT, ".claude/agents"), join(d, ".claude/agents"), { recursive: true });
    cpSync(join(ROOT, "knowledge"), join(d, "knowledge"), { recursive: true });
    mkdirSync(join(d, "docs")); cpSync(join(ROOT, "docs/agent-brains.md"), join(d, "docs/agent-brains.md"));
    mkdirSync(join(d, "netlify/functions/_lib"), { recursive: true });
    cpSync(join(ROOT, "netlify/functions/_lib/github.mts"), join(d, "netlify/functions/_lib/github.mts"));
    mutate(d);
    return d;
  };
  assert.doesNotThrow(() => buildAgents(mk(() => {})));
  assert.throws(() => buildAgents(mk((d) => writeFileSync(join(d, "knowledge/qa-engineer/docs/leak.md"), "token ghp_abcdefghijklmnop"))), /secret-pattern:qa-engineer/);
  assert.throws(() => buildAgents(mk((d) => writeFileSync(join(d, ".claude/agents/new-agent.md"), "---\nname: new-agent\n---\nbody"))), /display-name|no-knowledge|roster/);
  assert.throws(() => buildAgents(mk((d) => {
    const f = join(d, ".claude/agents/qa-engineer.md");
    writeFileSync(f, readFileSync(f, "utf8").replace('personality: "Quartz:', 'personality: "Mallory:'));
  })), /personality-name-mismatch/);
});
