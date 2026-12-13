// Model alias -> API ID allow-list: the single source of truth for which Claude models the app may call
// (doc 06 §2, skill claude-api-usage). Prices from knowledge/agent-console-engineer/docs/claude-messages-and-models.md.
// Fable is deliberately absent (plan §4 Topaz: "Fable is refused"; doc 06 §2 still lists it as a mapping, the
// build plan wins and the allow-list enforces it). scripts/build-agents.mjs keeps its own copy of ALIASES so the
// build does not depend on TypeScript stripping; tests/unit/console/build-agents.test.mjs keeps the two equal.

export const MODEL_IDS = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
} as const;

export type ModelAlias = keyof typeof MODEL_IDS;
export type ModelId = (typeof MODEL_IDS)[ModelAlias];

export const DEFAULT_ALIAS: ModelAlias = "sonnet";
export const ALLOWED_MODEL_IDS: ReadonlySet<string> = new Set(Object.values(MODEL_IDS));

// USD per million tokens [V: knowledge docs, 2026-12-10]. Haiku is "from" $0.10/$0.50.
export const PRICES_PER_MTOK: Readonly<Record<string, { input: number; output: number }>> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

// Prompt-cache multipliers on the input price. [U] from memory, not in the knowledge folder: cache write 1.25x,
// cache read 0.1x. Verify at platform.claude.com/docs/en/build-with-claude/prompt-caching (pricing table).
export const CACHE_WRITE_MULTIPLIER = 1.25;
export const CACHE_READ_MULTIPLIER = 0.1;

// Owner question Q4 (plan §9): each agent chats on its own model ("own") or chats default to Sonnet ("sonnet").
// Plan §4 says "own"; docs/agent-brains.md cost note says the console defaults to sonnet. One-line switch.
export const CHAT_MODEL_POLICY: "own" | "sonnet" = "own";

/** Resolve a frontmatter alias. Missing -> sonnet. Anything not in the allow-list (incl. "fable") throws. */
export function resolveModel(alias: unknown): ModelId {
  if (alias === undefined || alias === null || alias === "") return MODEL_IDS[DEFAULT_ALIAS];
  if (typeof alias !== "string" || !Object.hasOwn(MODEL_IDS, alias)) throw new Error("model-not-allowed");
  return MODEL_IDS[alias as ModelAlias];
}

export function isAllowedModelId(id: unknown): id is ModelId {
  return typeof id === "string" && ALLOWED_MODEL_IDS.has(id);
}

/** Model a console chat with this agent uses, after the owner's policy and the allow-list. */
export function chatModelFor(agent: { modelId?: unknown }): ModelId {
  if (CHAT_MODEL_POLICY === "sonnet") return MODEL_IDS.sonnet;
  if (!isAllowedModelId(agent.modelId)) throw new Error("model-not-allowed");
  return agent.modelId;
}

/** The public-safe agent card served by GET /api/console/agents. Never the system prompt. */
export function publicAgentView(a: Record<string, unknown>) {
  return {
    name: String(a.name),
    displayName: String(a.displayName),
    model: String(a.model),
    modelId: String(a.modelId),
    personality: String(a.personality ?? ""),
    knowledgeFolder: String(a.knowledgeFolder),
  };
}
