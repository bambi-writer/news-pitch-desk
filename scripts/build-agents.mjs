// Build-time agent index for the Agent Console (doc 06 §2; plan §4 Topaz; Ruby B6).
// Reads .claude/agents/*.md and writes the SERVER-ONLY netlify/functions/_lib/agents.generated.json (gitignored).
// The browser never gets this file: GET /api/console/agents returns only
// {name, displayName, model, modelId, personality, knowledgeFolder} (publicAgentView in _lib/models.mts).
// Fails the build (exit 1) on: a bad agent file, a model outside the allow-list (Fable refused), a roster that
// differs from ROSTER in _lib/github.mts, a missing/odd display name, a missing knowledge folder, or any
// secret-looking string in what we ship (system prompts included).
// Plain .mjs with no imports from .mts on purpose: the build must not depend on TypeScript stripping.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

// Keep equal to MODEL_IDS in netlify/functions/_lib/models.mts (a unit test checks).
export const ALIASES = Object.freeze({ opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" });
export const DEFAULT_ALIAS = "sonnet";
// ~12K tokens at ~4 characters per token. The agent body always fits; knowledge docs are added whole until full.
export const PROMPT_CHAR_CAP = 48_000;

// Ruby B6: never ship these. Emails are refused unless they are clearly example/placeholder addresses.
const SECRET_PATTERNS = [/sk-ant-[A-Za-z0-9_-]{8,}/, /\bghp_[A-Za-z0-9]{8,}/, /github_pat_[A-Za-z0-9_]{8,}/, /-----BEGIN/, /\bsb_secret_[A-Za-z0-9_-]{4,}/, /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\./];
const SERVICE_ROLE_VALUE = /service_role\s*[:=]\s*["']?[A-Za-z0-9._-]{16,}/i; // a service_role KEY value
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Allowed: reserved example/placeholder domains, plus vendors' public documentation addresses (Resend's sandbox
// sender onboarding@resend.dev appears in knowledge/api-integration-expert/docs). Nothing personal.
const OK_EMAIL = /@(example\.(com|org|net|edu)|[a-z0-9-]+\.example|[a-z0-9.-]+\.invalid|users\.noreply\.github\.com|anthropic\.com)$|^onboarding@resend\.dev$/i;
const DISPLAY_NAME = /^[\p{L} .'-]{1,40}$/u;

export class BuildError extends Error {}

/** Minimal frontmatter reader for the fields we need (scalar values; quoted or plain). */
export function parseAgentFile(text, file) {
  const t = text.replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---(\n|$)/.exec(t);
  if (!fm) throw new BuildError(`no-frontmatter:${file}`);
  const field = (k) => {
    const m = new RegExp(`^${k}:[ \\t]*(.*)$`, "m").exec(fm[1]);
    if (!m) return undefined;
    let v = m[1].trim();
    if (v.startsWith('"')) {
      try { v = JSON.parse(v); } catch { throw new BuildError(`bad-${k}:${file}`); }
    } else if (v.startsWith("'")) {
      if (!v.endsWith("'") || v.length < 2) throw new BuildError(`bad-${k}:${file}`);
      v = v.slice(1, -1).replace(/''/g, "'");
    }
    return v;
  };
  const name = field("name");
  if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new BuildError(`bad-name:${file}`);
  if (`${name}.md` !== file) throw new BuildError(`name-mismatch:${file}`);
  const alias = field("model") || DEFAULT_ALIAS;
  if (!Object.hasOwn(ALIASES, alias)) throw new BuildError(`model-not-allowed:${file}:${alias}`);
  const personality = field("personality") ?? "";
  if (personality.length > 300) throw new BuildError(`personality-too-long:${file}`);
  return { name, model: alias, modelId: ALIASES[alias], description: field("description") ?? "", personality, body: t.slice(fm[0].length).trim() };
}

/** `| \`name\` | **Display** | ...` rows of docs/agent-brains.md. */
export function displayNames(brainsText) {
  const out = new Map();
  for (const m of brainsText.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|\s*\*\*([^*|]+)\*\*\s*\|/gm)) out.set(m[1], m[2].trim());
  return out;
}

/** The names in ROSTER of _lib/github.mts (read as text, so the build needs no TypeScript). */
export function serverRoster(root = ROOT) {
  const src = readFileSync(join(root, "netlify/functions/_lib/github.mts"), "utf8");
  const m = /export const ROSTER[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/.exec(src);
  if (!m) throw new BuildError("roster-not-found");
  return new Set([...m[1].matchAll(/"([a-z0-9-]+)"/g)].map((x) => x[1]));
}

export function scanForSecrets(label, text) {
  for (const r of SECRET_PATTERNS) if (r.test(text)) throw new BuildError(`secret-pattern:${label}:${r.source.slice(0, 12)}`);
  if (SERVICE_ROLE_VALUE.test(text)) throw new BuildError(`secret-pattern:${label}:service_role`);
  for (const e of text.match(EMAIL) ?? []) if (!OK_EMAIL.test(e)) throw new BuildError(`email-not-allowed:${label}`);
}

function systemPrompt(agent, root) {
  const dir = join(root, "knowledge", agent.name);
  const parts = [agent.body, "\n\n# Knowledge notes (from your knowledge folder; summaries of official docs with sources)\n"];
  let used = parts.join("").length;
  const docs = [join(dir, "README.md"), ...(existsSync(join(dir, "docs")) ? readdirSync(join(dir, "docs")).filter((f) => f.endsWith(".md")).sort().map((f) => join(dir, "docs", f)) : [])];
  const omitted = [];
  for (const f of docs) {
    const rel = f.slice(root.length).replace(/^\/+/, "");
    const chunk = `\n\n## ${rel}\n\n${readFileSync(f, "utf8").trim()}`;
    if (used + chunk.length > PROMPT_CHAR_CAP) { omitted.push(rel); continue; }
    parts.push(chunk); used += chunk.length;
  }
  if (omitted.length) parts.push(`\n\n(Omitted to fit the prompt budget: ${omitted.join(", ")}.)`);
  const text = parts.join("");
  if (text.length > PROMPT_CHAR_CAP + 1000) throw new BuildError(`prompt-too-long:${agent.name}`); // the body alone is too big
  return text;
}

export function buildAgents(root = ROOT) {
  const dir = join(root, ".claude", "agents");
  const brains = displayNames(readFileSync(join(root, "docs", "agent-brains.md"), "utf8"));
  const agents = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
    const a = parseAgentFile(readFileSync(join(dir, file), "utf8"), file);
    if (agents.some((x) => x.name === a.name)) throw new BuildError(`duplicate:${a.name}`);
    const displayName = brains.get(a.name);
    if (!displayName || !DISPLAY_NAME.test(displayName)) throw new BuildError(`display-name:${a.name}`);
    // personality is "Name: one line"; the prefix must agree with agent-brains.md, and the UI shows the rest.
    let personality = a.personality;
    const pm = /^([^:]{1,40}):\s*(.+)$/s.exec(personality);
    if (pm) {
      if (pm[1].trim() !== displayName) throw new BuildError(`personality-name-mismatch:${a.name}`);
      personality = pm[2].trim();
    }
    const knowledgeFolder = `knowledge/${a.name}/`;
    if (!existsSync(join(root, knowledgeFolder, "README.md"))) throw new BuildError(`no-knowledge-folder:${a.name}`);
    const prompt = systemPrompt(a, root);
    const out = { name: a.name, displayName, model: a.model, modelId: a.modelId, personality, description: a.description, knowledgeFolder, systemPrompt: prompt, cacheSystemPrompt: true, promptChars: prompt.length };
    for (const [k, v] of Object.entries(out)) if (typeof v === "string") scanForSecrets(`${a.name}.${k}`, v);
    agents.push(out);
  }
  const roster = serverRoster(root);
  const names = new Set(agents.map((a) => a.name));
  if (names.size !== roster.size || [...names].some((n) => !roster.has(n))) throw new BuildError("roster-mismatch: update ROSTER in netlify/functions/_lib/github.mts");
  return { version: 1, agents };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const index = buildAgents(ROOT);
    const out = join(ROOT, "netlify/functions/_lib/agents.generated.json");
    writeFileSync(out, JSON.stringify(index, null, 1) + "\n");
    // Print counts only (never prompt text or env).
    console.log(`build-agents: ${index.agents.length} agents -> netlify/functions/_lib/agents.generated.json`);
    for (const a of index.agents) console.log(`  ${a.name} (${a.displayName}, ${a.model}, ${a.promptChars} chars)`);
  } catch (e) {
    console.error(`build-agents FAILED: ${e instanceof BuildError ? e.message : "unexpected error"}`);
    process.exit(1);
  }
}
