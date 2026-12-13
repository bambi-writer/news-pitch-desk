// Mirror of knowledge/security-expert/examples/allowlist.test.mjs: keeps this copy of the rules honest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAllowedPath } from "./allowlist.mjs";

test("allowed content paths", () => {
  for (const p of ["docs/01-use-case-newsjacking.md", "docs/pitch-style.md", "config/beats.json", "config/outlets.json", "src/content/about.md", "src/content/help/faq.json", "src/content/templates/pitch.txt"])
    assert.equal(isAllowedPath(p), true, p);
});
test("v1 is text only: no images, SVG or other types under src/content or public/images", () => {
  for (const p of ["public/images/hero.webp", "public/images/logo.svg", "src/content/logo.svg", "src/content/page.html", "src/content/app.js", "src/content/notes"])
    assert.equal(isAllowedPath(p), false, p);
});
test("decision docs and the docs index are off-limits", () => {
  for (const p of ["docs/README.md", "docs/05-netlify-architecture.md", "docs/06-agent-console.md", "docs/07-agent-console-security.md", "docs/10-sources-and-open-questions.md", "docs/expert-roster.md", "docs/EXPERT-ROSTER.md", "docs/readme.md", "docs/05-x/y.md"])
    assert.equal(isAllowedPath(p), false, p);
});
test("deny list wins and code/config is never editable", () => {
  for (const p of ["netlify.toml", "netlify/functions/approve.mjs", ".github/workflows/deploy.yml", ".claude/agents/orchestrator.md", "package.json", "public/sw.js", "public/manifest.webmanifest", ".env", "docs/.env.local", "config/secrets.json"])
    assert.equal(isAllowedPath(p), false, p);
});
test("traversal, encoding and absolute-path tricks are rejected", () => {
  for (const p of ["docs/../netlify.toml", "docs/%2e%2e/netlify.toml", "docs/%252e%252e/netlify.toml", "/etc/passwd", "docs\\..\\netlify.toml", "docs/a.md\0.png", "C:/x.md", "docs//x.md", "./docs/x.md", ""])
    assert.equal(isAllowedPath(p), false, JSON.stringify(p));
});
test("QA test plans are off-limits in any case (owner decision 2026-12-13)", () => {
  for (const p of ["docs/test-plans/approve-flow.md", "docs/test-plans/a/b/c.md", "docs/Test-Plans/approve-flow.md", "DOCS/TEST-PLANS/x.md", "docs/test-plans%2fx.md", "docs/x/../test-plans/x.md"])
    assert.equal(isAllowedPath(p), false, p);
  for (const p of ["docs/test-plans.md", "docs/test-plans-notes.md"]) // only the folder is denied
    assert.equal(isAllowedPath(p), true, p);
});
test("Supabase Auth files are off-limits in any case (security review R7, 2026-12-13)", () => {
  for (const p of [
    "supabase/migrations/20261213_profiles.sql", "supabase/config.toml", "Supabase/migrations/x.sql", "SUPABASE/README.md",
    "docs/11-supabase-auth.md", "DOCS/11-Supabase-Auth.md", "docs/11-anything-else.md",
    "docs/how-to-set-up-supabase-auth.md", "docs/how-to-set-anthropic-spend-cap.md", "docs/How-To-Set-Up-Supabase-Auth.md", "DOCS/HOW-TO-x.md",
    "docs/security-rules-and-env-vars.md", "docs/Security-Rules-And-Env-Vars.md", "docs/SECURITY-RULES-AND-ENV-VARS.md",
    "docs/auth-screens.md", "docs/Auth-Screens.md", "docs/AUTH-SCREENS.md",
    "docs/how-to-x%2emd", "docs/x/../11-supabase-auth.md", "docs%2fauth-screens.md",
  ])
    assert.equal(isAllowedPath(p), false, p);
  // Only those exact files/prefixes are denied; neighbours stay allowed.
  for (const p of ["docs/supabase/notes.md", "docs/howto.md", "docs/guides/how-to-pitch.md", "docs/auth-screens-notes.md", "docs/security-rules.md", "docs/110-notes.md"])
    assert.equal(isAllowedPath(p), true, p);
});
