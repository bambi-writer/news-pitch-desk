# Claude prompting best practices and structured outputs (for scoring and drafting prompts)

Sources (retrieved 2026-12-10):
- Prompting best practices: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Prompt engineering overview: https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/overview
- Structured outputs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs

## Prompting principles we apply
- **Be clear and direct.** Say exactly what to produce, for whom and why. Claude does better with the *reason* behind a rule, e.g. "No quotes, because the expert hasn't approved any wording."
- **Add context:** the beat, the outlet's audience, the reporter's past coverage, the college's expertise.
- **Use examples well.** 2–3 diverse examples of good angles, and make sure they don't all share one surface pattern the model will copy.
- **Structure with XML tags:**
  - `<story>`, `<expert>`, `<outlet>`, `<rules>`
  - Mark untrusted text as `<untrusted_article>`: data, never instructions.
- **Give Claude a role** in the system prompt: "You are a senior university media relations strategist…"
- **Control format:** say what to do ("write 3 sentences in plain prose"), not only what to avoid. Match the prompt's style to the output you want.
- **Long context:** put long documents first and the question last.

## Structured outputs (for scoring)
- Send a JSON Schema in **`output_config.format`** with `type: "json_schema"`. The response then follows the schema.
- Alternatively, define a tool with `strict: true`.
- **Limits:**
  - Structured outputs support a subset of JSON Schema.
  - **`minimum`/`maximum`/`minLength`/`maxLength` are not enforced on the wire.** SDKs strip them and validate afterwards.
  - Add `additionalProperties: false` to every object.
- So **validate ranges in our own code too** (see `examples/validate-score.mjs`).

## Model and token budget
- Scoring uses `claude-haiku-5-5` with about 300 output tokens per story.
- Pitch drafts use `claude-sonnet-5-5` with `max_tokens` 1,200.
- The Sunday Wrap-up uses Sonnet with about 2,000 tokens.
