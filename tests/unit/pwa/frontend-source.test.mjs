// Source-level guards for the CSP rules and the "never delivers a pitch" rule. Reads files, runs no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../../", import.meta.url).pathname;
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const mine = walk(join(root, "src")).filter((f) => f.endsWith(".js") && !f.includes("/src/auth/"));

test("no HTML sinks, inline styles or string event handlers in our front-end source", () => {
  for (const f of mine) {
    const t = readFileSync(f, "utf8");
    for (const bad of [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write/, /\.setAttribute\(\s*["']style["']/, /\.setAttribute\(\s*["']on\w+["']/, /\beval\(/, /new Function\(/, /\.style\.cssText/]) assert.ok(!bad.test(t), `${f}: ${bad}`);
  }
});
test("the browser only talks to /api/* (no other fetch targets, no third-party hosts in code)", () => {
  for (const f of mine.filter((x) => !x.endsWith("how-it-works.js") && !x.includes("/pwa/"))) {
    const t = readFileSync(f, "utf8");
    assert.ok(!/fetch\(\s*["'`]https?:/.test(t), f);
    for (const m of t.matchAll(/\bfetch\(\s*["'`]([^"'`]+)/g)) assert.ok(m[1].startsWith("/api/") || m[1].startsWith("${"), `${f}: ${m[1]}`);
  }
});
test("pitch pages never say send/sent and have no delivery call (B8)", () => {
  for (const f of ["draft.js", "story.js", "today.js"].map((x) => join(root, "src/pages", x)).concat(join(root, "src/lib/mailto.js")).filter(existsSync)) {
    assert.ok(!/\b(send|sent|sending|resend)\b/i.test(readFileSync(f, "utf8")), f);
  }
  const draft = readFileSync(join(root, "src/pages/draft.js"), "utf8");
  assert.ok(!/\/api\/(send|email|mail)/i.test(draft));
  assert.ok(draft.includes("mailto:?subject="), "no recipient in the mailto link");
});
test("textContent only: model/news text goes through h() text nodes", () => {
  const dom = readFileSync(join(root, "src/components/dom.js"), "utf8");
  assert.match(dom, /createTextNode/); assert.match(dom, /blocked by the CSP/);
});
test("index.html: one module script, no inline script/style/handlers, PWA tags present", () => {
  const h = readFileSync(join(root, "public/index.html"), "utf8");
  assert.equal((h.match(/<script\b/g) || []).length, 1); assert.match(h, /<script type="module" src="\/app\.js"><\/script>/);
  assert.doesNotMatch(h, /<style/i); assert.doesNotMatch(h, /\sstyle=/i); assert.doesNotMatch(h, /\son\w+=/i);
  for (const re of [/rel="manifest" href="\/manifest\.webmanifest"/, /rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/, /name="theme-color" content="#f2f2f7" media="\(prefers-color-scheme: light\)"/, /name="theme-color" content="#000000" media="\(prefers-color-scheme: dark\)"/, /apple-mobile-web-app-status-bar-style" content="default"/, /viewport-fit=cover/, /name="color-scheme" content="light dark"/, /apple-mobile-web-app-capable/, /href="\/app\.css"/]) assert.match(h, re);
});
test("bundle.mjs injects only the two public Supabase values", () => {
  const b = readFileSync(join(root, "scripts/bundle.mjs"), "utf8");
  const define = /define:\s*\{([^}]*)\}/.exec(b)[1];
  assert.deepEqual([...define.matchAll(/(__\w+__):/g)].map((m) => m[1]), ["__SUPABASE_URL__", "__SUPABASE_PUBLISHABLE_KEY__"]);
  assert.ok(!/process\.env\s*[^.\[]|import\.meta\.env|JSON\.stringify\(process\.env\)/.test(b.replace(/process\.env\.\w+/g, "")));
  assert.ok(!/SERVICE_ROLE|SECRET_KEY|SUPABASE_SECRET/i.test(b.replace(/secret\|service_role/i, "")));
});
test("build-pages output is CSP-clean and escape-first", async () => {
  const { buildPages } = await import("../../../scripts/build-pages.mjs");
  const dirs = buildPages();
  assert.deepEqual(dirs.sort(), ["how-it-works", "resources"]);
  for (const d of dirs) {
    const h = readFileSync(join(root, "public", d, "index.html"), "utf8");
    assert.equal((h.match(/<script\b/g) || []).length, 1); assert.doesNotMatch(h, /<style|\sstyle=|\son\w+=|javascript:/i);
    assert.match(h, /<h1 class="page-title">/); assert.match(h, /id="static-prose"/);
  }
  const res = readFileSync(join(root, "public/resources/index.html"), "utf8");
  for (const l of ["https://docs.netlify.com", "https://supabase.com/docs", "https://docs.claude.com", "https://www.gdeltproject.org", "https://fred.stlouisfed.org/docs/api", "https://resend.com/docs", "https://github.com/bambi-writer/news-pitch-desk", "https://mcp-api.netlify.app/", "/guide/"]) assert.ok(res.includes(`href="${l}"`), l);
  assert.ok(!/docs\.anthropic\.com/.test(res), "one Anthropic docs host");
});

test("axe fixes: names come from visible text, wrong code marks the field invalid, stale file is an alert dialog, AI pause is polite and disables input", () => {
  const shell = readFileSync(join(root, "src/components/shell.js"), "utf8");
  assert.ok(!/setAttribute\("aria-label",\s*n > 0/.test(shell), "no aria-label on the Agents tab: label-in-name (N-4)");
  assert.match(shell, /visually-hidden waiting/);
  const more = readFileSync(join(root, "src/pages/more.js"), "utf8");
  assert.ok(!/Two-step login, /.test(more), "no aria-label that differs from the visible text (N-5)");
  const sheet = readFileSync(join(root, "src/components/approve-sheet.js"), "utf8");
  assert.match(sheet, /aria-invalid/); assert.match(sheet, /removeAttribute\("aria-invalid"\)/);
  assert.match(sheet, /role: "alertdialog"/); assert.match(sheet, /initialFocus: "\[data-close\]"/); assert.match(sheet, /Ask Again/);
  const agents = readFileSync(join(root, "src/pages/agents.js"), "utf8");
  assert.match(agents, /errBox = h\("div", \{ role: "status" \}\)/); assert.match(agents, /input\.disabled = true/);
});
