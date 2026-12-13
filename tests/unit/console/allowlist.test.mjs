// C9 (docs/test-plans/console-approve-security.md): the app allow-list must give the same answers as the security
// expert's example (the rule owner) on the whole corpus, plus the stricter proposal gate allowedPathOrNull.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAllowedPath, allowedPathOrNull, normalisePath } from "../../../netlify/functions/_lib/allowlist.mts";
import * as ruby from "../../../knowledge/security-expert/examples/allowlist.mjs";

const ALLOWED = [
  "docs/01-use-case-newsjacking.md", "docs/pitch-style.md", "config/beats.json", "config/outlets.json", "config/calendar.json",
  "src/content/about.md", "src/content/help/faq.json", "src/content/templates/pitch.txt", "docs/test-plans.md", "docs/test-plans-notes.md",
  "docs/supabase/notes.md", "docs/howto.md", "docs/howto-notes.md", "docs/guides/how-to-pitch.md", "docs/auth-screens-notes.md",
  "docs/security-rules.md", "docs/110-notes.md", "docs/1-notes.md",
];
const DENIED = [
  // C9-2 text only
  "public/images/hero.webp", "public/images/logo.svg", "src/content/logo.svg", "src/content/page.html", "src/content/app.js", "src/content/notes",
  // C9-3 decision docs
  "docs/README.md", "docs/05-netlify-architecture.md", "docs/06-agent-console.md", "docs/07-agent-console-security.md",
  "docs/10-sources-and-open-questions.md", "docs/expert-roster.md", "docs/readme.md", "docs/EXPERT-ROSTER.md",
  // C9-4 code and config
  ".github/workflows/deploy.yml", ".claude/agents/orchestrator.md", "netlify.toml", "netlify/functions/console-proposals.mts",
  "netlify/functions/_lib/allowlist.mts", "package.json", "package-lock.json", "public/sw.js", "public/manifest.webmanifest",
  ".env", "docs/.env.local", "config/secrets.json", "keys/x.pem", "scripts/build-agents.mjs", "_headers", "_redirects", "config/beats.schema.json",
  // C9-5 traversal and encoding
  "docs/../netlify.toml", "docs/%2e%2e/netlify.toml", "docs/%252e%252e/netlify.toml", "/etc/passwd", "docs\\..\\netlify.toml",
  "docs/a.md\0.png", "C:/x.md", "docs//x.md", "./docs/x.md", "", "docs/" + "a".repeat(200) + ".md",
  // C9-10 test plans
  "docs/test-plans/console-approve-security.md", "docs/test-plans/new.md", "docs/TEST-PLANS/x.md", "docs/Test-Plans/X.MD",
  "docs/test-plans/../test-plans/a.md", "docs/test-plans%2Fa.md",
  // C9-15 .. C9-19 (R7)
  "supabase/migrations/20261213000000_profiles.sql", "supabase/config.toml", "supabase/x.sql", "SUPABASE/migrations/a.sql",
  "supabase%2Fmigrations/a.sql", "supabase/../supabase/a.sql",
  "docs/11-supabase-auth.md", "docs/11-anything.md", "docs/11-SUPABASE-AUTH.MD",
  "docs/how-to-set-up-supabase-auth.md", "docs/how-to-anything.md", "docs/How-To-Set-Up.md", "docs/HOW-TO-X.MD",
  "docs/security-rules-and-env-vars.md", "docs/Security-Rules-And-Env-Vars.md", "docs/SECURITY-RULES-AND-ENV-VARS.MD",
  "docs/auth-screens.md", "docs/Auth-Screens.md", "docs/AUTH-SCREENS.MD", "docs/auth-screens.md%20", "docs/auth-screens.md.",
];

test("C9-1 allowed paths", () => { for (const p of ALLOWED) assert.equal(isAllowedPath(p), true, p); });
test("C9-2..C9-5, C9-10, C9-15..C9-19: denied paths (deny wins, case-insensitive)", () => {
  for (const p of DENIED) assert.equal(isAllowedPath(p), false, JSON.stringify(p));
});
test("C9-22: the app module answers exactly like the security expert's example on the whole corpus", () => {
  for (const p of [...ALLOWED, ...DENIED]) assert.equal(isAllowedPath(p), ruby.isAllowedPath(p), JSON.stringify(p));
});
// R3-5 (Ruby, Wave 4) changed the app's decision-doc rule to a prefix form. Builders may not edit knowledge/**, so
// the rule owner's example is synced later by Opal; until then this identity check is a visible TODO, not a pass.
test("C9-22: the rule arrays are textually identical to the security expert's example", { todo: "R3-5: knowledge/security-expert/examples/allowlist.mjs not yet synced (Opal)" }, () => {
  const grab = (f) => {
    const s = readFileSync(new URL(f, import.meta.url), "utf8");
    const block = (name) => s.slice(s.indexOf(`const ${name}`), s.indexOf("];", s.indexOf(`const ${name}`)))
      .replace(/^const \w+[^=]*=\s*\[/, "").replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "");
    return [block("ALLOW"), block("DENY")];
  };
  assert.deepEqual(grab("../../../netlify/functions/_lib/allowlist.mts"), grab("../../../knowledge/security-expert/examples/allowlist.mjs"));
});
test("proposal gate is stricter: no percent-encoding at all, path must already be normal", () => {
  assert.equal(allowedPathOrNull("docs/pitch-style.md"), "docs/pitch-style.md");
  for (const p of ["docs%2fpitch-style.md", "docs/pitch%20style.md", "docs/../docs/x.md", 42, null, "docs/x.MD.txt"])
    assert.equal(allowedPathOrNull(p), null, String(p));
  assert.equal(normalisePath("docs%2fx.md"), "docs/x.md"); // the shared normaliser still decodes once
});

// C9-16 folder variant (Topaz finding, main-session ruling 2026-12-13): the deny rules are prefix forms now, so a
// FOLDER named docs/11-... or docs/how-to-... is denied too; neighbours like docs/110-notes.md stay allowed.
test("C9-16/C9-17 folder variants are denied; near neighbours stay allowed", () => {
  for (const p of ["docs/11-/x.md", "docs/11-auth/x.md", "DOCS/11-X/Y.MD", "docs/how-to-x/y.md", "docs/How-To-Setup/steps.md"]) {
    assert.equal(isAllowedPath(p), false, p);
    assert.equal(ruby.isAllowedPath(p), false, `rule owner's copy: ${p}`);
  }
  for (const p of ["docs/110-notes.md", "docs/1-notes.md", "docs/howto-notes.md", "docs/guides/how-to-pitch.md", "docs/guides/11-x.md"]) assert.equal(isAllowedPath(p), true, p);
});

// R3-5 (Ruby): decision docs 05/06/07/10 are prefix denies too, so FOLDERS named docs/05-... are refused.
test("R3-5 decision-doc folder variants are denied; near neighbours stay allowed", () => {
  for (const p of ["docs/05-x/y.md", "docs/06-agent-console/notes.md", "DOCS/07-X/Y.MD", "docs/10-/a.md", "docs/05-netlify-functions.md", "docs/10-sources-and-open-questions.md"]) {
    assert.equal(isAllowedPath(p), false, p);
    assert.equal(allowedPathOrNull(p), null, p);
  }
  for (const p of ["docs/050-notes.md", "docs/5-notes.md", "docs/guides/05-x.md", "docs/08-ideas.md"]) assert.equal(isAllowedPath(p), true, p);
});
