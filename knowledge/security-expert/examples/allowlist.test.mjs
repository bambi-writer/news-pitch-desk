import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedPath } from "./allowlist.mjs";

test("allowed content paths", () => {
  for (const p of ["docs/01-use-case-newsjacking.md", "config/beats.json", "config/outlets.json", "src/content/about.md", "public/images/hero.webp"])
    assert.equal(isAllowedPath(p), true, p);
});
test("deny list wins and code/config is never editable", () => {
  for (const p of ["netlify.toml", "netlify/functions/approve.mjs", ".github/workflows/deploy.yml", ".claude/agents/orchestrator.md", "package.json", "public/sw.js", "public/manifest.webmanifest", ".env", "docs/.env.local", "config/secrets.json"])
    assert.equal(isAllowedPath(p), false, p);
});
test("traversal, encoding and absolute-path tricks are rejected", () => {
  for (const p of ["docs/../netlify.toml", "docs/%2e%2e/netlify.toml", "docs/%252e%252e/netlify.toml", "/etc/passwd", "docs\\..\\netlify.toml", "docs/a.md\0.png", "C:/x.md", "docs//x.md", "./docs/x.md", ""])
    assert.equal(isAllowedPath(p), false, JSON.stringify(p));
});
