// Inject axe-core from node_modules (a devDependency owned by Flint) and run WCAG 2.2 AA rules.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export function axeAvailable() {
  try { return Boolean(process.env.AXE_PATH) || Boolean(require.resolve("axe-core/axe.min.js")); } catch { return false; }
}

export function axeSource() {
  const p = process.env.AXE_PATH || require.resolve("axe-core/axe.min.js");
  return readFileSync(p, "utf8");
}

// Returns violations. Open the UI state and wait for it BEFORE calling (axe scans the page as it is).
export async function runAxe(page, { include, exclude } = {}) {
  await page.evaluate(axeSource()); // evaluating source text: no CSP issue for CDP evaluate
  return page.evaluate(async ({ tags, include, exclude }) => {
    const ctx = include ? { include: [include], ...(exclude ? { exclude: [exclude] } : {}) } : document;
    const res = await window.axe.run(ctx, { runOnly: tags });
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, targets: v.nodes.map((n) => n.target.join(" ")) }));
  }, { tags: AXE_TAGS, include, exclude });
}

export const seriousOrWorse = (violations) => violations.filter((v) => v.impact === "serious" || v.impact === "critical");
