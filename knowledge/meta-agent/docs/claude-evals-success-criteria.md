# Success criteria and evals for agents and prompts (for Opal)

Source (retrieved 2026-12-12): https://platform.claude.com/docs/en/test-and-evaluate/develop-tests

- Good success criteria are **specific, measurable, achievable, relevant**.
  - Example: "accurate sentiment classification", not "good performance".
  - Mix numbers with consistently applied qualitative scales.
- Build evals that mirror the real task distribution, including edge cases. Automate grading where you can; more cases with simple grading beat a few hand-graded ones.
- Grading methods, fastest first:
  1. **Code-based:** exact match, string match.
  2. **LLM-based:** a rubric plus a grader model.
  3. **Human.**
- Tips for LLM graders:
  - Use detailed, clear rubrics.
  - Make the output empirical (`correct` or `incorrect`, or a 1–5 scale).
  - Let the grader reason (thinking on) before it scores.

## For News Pitch Desk
- **Agent evals (Opal):** for each agent, keep 5–10 sample tasks with a pass rule. Examples:
  - Ruby must flag a missing CSRF check.
  - Charlene must refuse to newsjack a tragedy.
  - Diamond's button labels must be at most 2 words.
- **In-app scoring evals (Charlene + Topaz):** run the Haiku scorer on a fixed set of past stories. Compare it with the owner's own ratings, and track agreement before and after any prompt change.
- `knowledge/media-relations-strategist/examples/validate-score.mjs` is already a code-based grader for the score schema.
